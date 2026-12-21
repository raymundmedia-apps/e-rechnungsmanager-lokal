/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/. */
'use strict';
const Invoice = (()=>{
  const children=n=>Array.from(n?.children||[]);
  const child=(n,k)=>children(n).find(e=>e.localName===k);
  const path=(n,...ks)=>ks.reduce(child,n);
  const value=n=>n?.textContent?.trim()||'';
  const text=(n,...ks)=>value(path(n,...ks));
  function date(s){const m=/^(\d{4})-?(\d{2})-?(\d{2})$/.exec(s);if(!m)return '';const d=new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`);return !isNaN(d)&&d.toISOString().slice(0,10)===`${m[1]}-${m[2]}-${m[3]}`?d.toISOString().slice(0,10):'';}
  function xml(bytes){
    let enc='utf-8';if(bytes[0]===255&&bytes[1]===254||bytes[0]===60&&bytes[1]===0)enc='utf-16le';else if(bytes[0]===254&&bytes[1]===255||bytes[0]===0&&bytes[1]===60)enc='utf-16be';
    let s=new TextDecoder(enc).decode(bytes);const declared=/^\s*<\?xml[^>]*encoding=["']([^"']+)/i.exec(s);if(declared&&enc==='utf-8'&&!/^utf-8$/i.test(declared[1]))s=new TextDecoder(declared[1]).decode(bytes);
    if(/<!DOCTYPE|<!ENTITY/i.test(s))throw new Error('XML mit DTD/ENTITY aus Sicherheitsgründen nicht verarbeitet.');
    const r=new DOMParser().parseFromString(s,'application/xml').documentElement;
    if(!r||r.localName==='parsererror'||r.getElementsByTagNameNS('*','parsererror').length)throw new Error('XML nicht lesbar.');
    let supplier,id,issued,profile,kind,docType,buyer,total,currency,lines=[],due;
    if(['Invoice','CreditNote'].includes(r.localName)&&r.namespaceURI===`urn:oasis:names:specification:ubl:schema:xsd:${r.localName}-2`){
      const party=path(r,'AccountingSupplierParty','Party');supplier=text(party,'PartyLegalEntity','RegistrationName')||text(party,'PartyName','Name');id=text(r,'ID');issued=text(r,'IssueDate');profile=text(r,'CustomizationID');kind='UBL';docType=r.localName==='CreditNote'?'381':text(r,'InvoiceTypeCode')||'380';buyer=text(r,'AccountingCustomerParty','Party','PartyLegalEntity','RegistrationName');total=text(r,'LegalMonetaryTotal','PayableAmount');currency=text(r,'DocumentCurrencyCode');due=text(r,'DueDate');lines=children(r).filter(x=>['InvoiceLine','CreditNoteLine'].includes(x.localName)).map(x=>[text(x,'ID'),text(x,'Item','Name')||text(x,'Item','Description'),text(x,'InvoicedQuantity')||text(x,'CreditedQuantity'),text(x,'LineExtensionAmount')]);
    }else if(r.localName==='CrossIndustryInvoice'&&/^urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:/.test(r.namespaceURI||'')){
      const doc=child(r,'ExchangedDocument');supplier=text(r,'SupplyChainTradeTransaction','ApplicableHeaderTradeAgreement','SellerTradeParty','Name');id=text(doc,'ID');issued=text(doc,'IssueDateTime','DateTimeString');profile=text(r,'ExchangedDocumentContext','GuidelineSpecifiedDocumentContextParameter','ID');kind='CII';docType=text(doc,'TypeCode')||'380';const tx=child(r,'SupplyChainTradeTransaction'),settle=child(tx,'ApplicableHeaderTradeSettlement');buyer=text(tx,'ApplicableHeaderTradeAgreement','BuyerTradeParty','Name');total=text(settle,'SpecifiedTradeSettlementHeaderMonetarySummation','DuePayableAmount');currency=text(settle,'InvoiceCurrencyCode');due=text(settle,'SpecifiedTradePaymentTerms','DueDateDateTime','DateTimeString');lines=children(tx).filter(x=>x.localName==='IncludedSupplyChainTradeLineItem').map(x=>[text(x,'AssociatedDocumentLineDocument','LineID'),text(x,'SpecifiedTradeProduct','Name'),text(x,'SpecifiedLineTradeDelivery','BilledQuantity'),text(x,'SpecifiedLineTradeSettlement','SpecifiedTradeSettlementLineMonetarySummation','LineTotalAmount')]);
    }else return null;
    if(!supplier||!id||!date(issued))throw new Error('Rechnungs-XML ohne auslesbaren Lieferanten, Nummer oder Datum.');
    const warnings=[];if(!profile)warnings.push('Profil fehlt');else if(!/en16931|xrechnung|factur-x|zugferd|urn:ferd|peppol/i.test(profile))warnings.push('Unbekanntes Profil');if(!buyer)warnings.push('Käufername fehlt');if(!currency||! /^[A-Z]{3}$/.test(currency))warnings.push('Währung fehlt/ungültig');if(!total||! /^-?\d+(?:\.\d+)?$/.test(total))warnings.push('Zahlbetrag fehlt/ungültig');if(!lines.length)warnings.push('Keine Positionen erkannt');return {supplier,id,date:date(issued),profile,kind,type:['381','83','396'].includes(docType)?'Gutschrift':'Rechnung',docType,buyer,total,currency,due:date(due||''),lines,warnings};
  }
  function latin(b){let s='';for(let i=0;i<b.length;i+=16384)s+=String.fromCharCode(...b.subarray(i,i+16384));return s;}
  async function inflate(b){const reader=new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();let chunks=[],size=0;try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>32*1024*1024)throw new Error('PDF-Stream zu groß.');chunks.push(value);}}finally{await reader.cancel();}const out=new Uint8Array(size);let p=0;for(const c of chunks){out.set(c,p);p+=c.length;}return out;}
  async function pdf(bytes){
    const s=latin(bytes);if(!s.startsWith('%PDF-'))throw new Error('Ungültige PDF-Datei.');
    if(/\/Encrypt\s+\d+\s+\d+\s+R/.test(s))throw new Error('Verschlüsselte PDF nicht unterstützt.');
    const objects=/(?:^|[\r\n\t ])\s*(\d+)\s+(\d+)\s+obj\b/g;let m;const found=[];let candidate=false;
    while((m=objects.exec(s))){const start=objects.lastIndex;const end=s.indexOf('endobj',start);if(end<0)break;
      const stream=/\bstream(?:\r\n|\n|\r)/g;stream.lastIndex=start;const st=stream.exec(s);if(!st||st.index>end){objects.lastIndex=end+6;continue;}
      const dict=s.slice(start,st.index), from=stream.lastIndex;let length;const lm=/\/Length\s+(\d+)(?:\s+(\d+)\s+R)?\b/.exec(dict);
      if(lm){if(lm[2]!==undefined){const lr=new RegExp('(?:^|[\\r\\n])\\s*'+lm[1]+'\\s+'+lm[2]+'\\s+obj\\s+(\\d+)\\s+endobj');const l=lr.exec(s);if(l)length=Number(l[1]);}else length=Number(lm[1]);}
      const endstream=Number.isSafeInteger(length)&&length>=0&&from+length<=s.length&&/^\s*endstream\b/.test(s.slice(from+length,from+length+32))?from+length:s.indexOf('endstream',from);
      if(endstream<0)throw new Error('PDF-Stream nicht lesbar.');objects.lastIndex=Math.max(endstream+9,objects.lastIndex);
      if(!/\/Type\s*\/EmbeddedFile\b|\/Subtype\s*\/(?:text|application)(?:#2[fF])xml\b/.test(dict))continue;
      candidate=true;let data=bytes.subarray(from,endstream);
      if(endstream!==from+length){while(data.length&&[10,13].includes(data[data.length-1]))data=data.subarray(0,data.length-1);}
      const filter=/\/Filter\s*(\[[^\]]*\]|\/[^\s<>\[\]]+)/.exec(dict)?.[1];
      if(filter){for(const f of filter.match(/\/[A-Za-z0-9]+/g)||[]){if(['/FlateDecode','/Fl'].includes(f))data=await inflate(data);else if(['/ASCIIHexDecode','/AHx'].includes(f)){let h=latin(data).replace(/\s/g,'').replace(/>.*$/s,'');if(!/^[a-f0-9]*$/i.test(h))throw Error('Ungültiger ASCIIHex-Stream');if(h.length%2)h+='0';data=Uint8Array.from(h.match(/../g)||[],x=>parseInt(x,16));}else if(['/ASCII85Decode','/A85'].includes(f)){let a=latin(data).replace(/\s/g,'').replace(/^<~/,'').replace(/~>.*$/s,'');let out=[],group=[];for(const c of a){if(c==='z'&&!group.length){out.push(0,0,0,0);continue;}let v=c.charCodeAt(0)-33;if(v<0||v>84)throw Error('Ungültiger ASCII85-Stream');group.push(v);if(group.length===5){let n=group.reduce((x,y)=>x*85+y,0);out.push(n>>>24,n>>>16&255,n>>>8&255,n&255);group=[];}}if(group.length){if(group.length===1)throw Error('Ungültiger ASCII85-Rest');let k=group.length-1;while(group.length<5)group.push(84);let n=group.reduce((x,y)=>x*85+y,0);out.push(...[n>>>24,n>>>16&255,n>>>8&255,n&255].slice(0,k));}data=Uint8Array.from(out);}else throw Error('Nicht unterstützter PDF-Filter '+f);}}
      if(!/^\s*(?:<|\uFEFF)/.test(new TextDecoder().decode(data.subarray(0,128)))&&!(data[0]===255&&data[1]===254)&&!(data[0]===254&&data[1]===255))continue;
      const meta=xml(data);if(meta&&/zugferd|factur-x|en16931|xrechnung|urn:ferd/i.test(meta.profile))found.push(meta);
    }
    if(found.length>1)throw new Error('Mehrere Rechnungs-XML in PDF; manuell prüfen.');
    if(found.length)return found[0];
    if(candidate||/factur-x\.xml|zugferd-invoice\.xml|ZUGFeRD|Factur-X|\/EmbeddedFiles\b/i.test(s))throw new Error('PDF enthält mögliche eingebettete Daten, aber keine sicher erkannte ZUGFeRD-Rechnung. Manuell prüfen.');
    return null;
  }
  function safe(s,max=48){let t=String(s).normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g,'_').replace(/\s+/g,' ').replace(/^[. ]+|[. ]+$/g,'').slice(0,max).replace(/[. ]+$/g,'');if(!t)t='Unbekannt';if(/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(t))t='_'+t;return t;}
  async function sha(bytes){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');}
  function base64(bytes){let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(s);}
  return {xml,pdf,safe,sha,base64,date,latin};
})();
