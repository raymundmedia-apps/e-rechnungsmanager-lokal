/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/. */
'use strict';
const Safety=(()=>{
 const appVersion=messenger.runtime.getManifest().version;
 function classify(e){let s=String(e.message||e);if(/Dateikonflikt|verändert|Prüfsumme/i.test(s))return 'Integrität';if(/Speicherplatz|disk full|no space|quota/i.test(s))return 'Speicherplatz';if(/permission|denied|berechtigung|access/i.test(s))return 'Berechtigung';if(/Archiv|laufwerk|not found|no such file|network/i.test(s))return 'Archivpfad';if(/XML|PDF|Anhang|Datei zu groß/i.test(s))return 'Format';return 'Verarbeitung';}
 function intervals(s){let a=String(s||'5,15,30,60').split(',').map(Number);if(!a.length||a.some(n=>!Number.isInteger(n)||n<1||n>1440))throw Error('Intervalle: ganze Minuten von 1 bis 1440, durch Komma getrennt');return a;}
 function next(attempt,s,now=Date.now()){let a=intervals(s);return now+a[Math.min(Math.max(0,attempt-1),a.length-1)]*60000;}
 function csv(rows){let cell=v=>'"'+String(v??'').replace(/^[\s]*[=+@-]/,"'$&").replace(/"/g,'""')+'"';return '\ufeff'+rows.map(r=>r.map(cell).join(';')).join('\r\n');}
 function exportName(name,date=new Date(),version=appVersion){const pad=n=>String(n).padStart(2,'0'),stamp=date.getFullYear()+'-'+pad(date.getMonth()+1)+'-'+pad(date.getDate())+'_'+pad(date.getHours())+'-'+pad(date.getMinutes())+'-'+pad(date.getSeconds());return String(name).replace(/(\.[^.]+)$/,'_'+version+'_'+stamp+'$1');}
 function errorCode(message){const s=String(message||'');if(/Originalnachricht nicht eindeutig/i.test(s))return 'MAIL_AMBIGUOUS';if(/Windows-Pfad zu lang/i.test(s))return 'PATH_TOO_LONG';if(/Archivmarker/i.test(s))return 'ARCHIVE_MARKER';if(/Dateikonflikt|Prüfsumme|verändert/i.test(s))return 'INTEGRITY';if(/Speicherplatz|disk full|no space|quota/i.test(s))return 'DISK_SPACE';if(/berechtigung|permission|denied/i.test(s))return 'PERMISSION';if(/Archivordner nicht erreichbar|Archiv nicht erreichbar|network|NS_ERROR_FAILURE|2152923166/i.test(s))return 'ARCHIVE_IO';if(/Gewöhnlicher PDF-Anhang/i.test(s))return 'PDF_UNVERIFIED';if(/unexpected error/i.test(s))return 'UNEXPECTED';return 'OTHER';}
 return {appVersion,classify,intervals,next,csv,exportName,errorCode};
})();
