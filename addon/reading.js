/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/. */
'use strict';
// Simple local PDF text rendering, no external dependencies. Original XML remains authoritative.
function readingPDF(m){
 const clean=s=>String(s??'').replace(/[\r\n\t]/g,' ').replace(/[^\x20-\x7e\xa0-\xff]/g,'?');
 const esc=s=>clean(s).replace(/[\\()]/g,'\\$&');
 const source=['LESEKOPIE - kein Originalbeleg',m.type+' '+m.id,'Datum: '+m.date,'Lieferant: '+m.supplier,'Empfaenger: '+(m.buyer||'-'),'Zahlbetrag: '+(m.total||'-')+' '+(m.currency||''),'Faellig: '+(m.due||'-'),'Profil: '+m.profile,'','Position | Beschreibung | Menge | Betrag',...m.lines.map(x=>x.join(' | ')),'', 'Basispruefung: '+(m.warnings.join('; ')||'Keine Auffaelligkeit'),'Nicht vollstaendig: massgeblich ist die Original-XML.'];
 const lines=source.flatMap(s=>clean(s).match(/.{1,95}/g)||['']);const chunks=[];for(let i=0;i<lines.length;i+=48)chunks.push(lines.slice(i,i+48));
 const objs=['<< /Type /Catalog /Pages 2 0 R >>','', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];const kids=[];
 for(const c of chunks){let page=objs.length+1,stream=page+1;kids.push(page+' 0 R');const content='BT /F1 10 Tf 45 790 Td 14 TL '+c.map((x,i)=>(i?'T* ':'')+'('+esc(x)+') Tj').join('\n')+' ET';objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${stream} 0 R >>`,`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);}
 objs[1]=`<< /Type /Pages /Count ${kids.length} /Kids [${kids.join(' ')}] >>`;let s='%PDF-1.4\n',offset=[0];objs.forEach((o,i)=>{offset.push(s.length);s+=`${i+1} 0 obj\n${o}\nendobj\n`;});let x=s.length;s+=`xref\n0 ${offset.length}\n0000000000 65535 f \n`+offset.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size ${offset.length} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;return Uint8Array.from(s,c=>c.charCodeAt(0));
}
