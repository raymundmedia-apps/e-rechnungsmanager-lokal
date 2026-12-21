/* Mozilla Public License 2.0. Local journal, no network. */
const DB='er-vfs-journal-v1';
let dbPromise;
function db(){return dbPromise??=new Promise((resolve,reject)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>{r.result.createObjectStore('meta');r.result.createObjectStore('events',{autoIncrement:true});};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
const wait=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
async function tx(mode,fn){const t=(await db()).transaction(['meta','events'],mode);const complete=new Promise((resolve,reject)=>{t.oncomplete=resolve;t.onabort=()=>reject(t.error||Error('Journal transaction aborted'));t.onerror=()=>reject(t.error||Error('Journal transaction failed'));});try{const result=await fn(t.objectStore('meta'),t.objectStore('events'));await complete;return result;}catch(e){try{t.abort();}catch{}await complete.catch(()=>{});throw e;}}
export async function appendLog(line,limitMiB=10){if(typeof line!=='string')throw Error('Ungültiger Journaleintrag');const n=new TextEncoder().encode(line+'\n').length;const limit=([0,5,10,20,50].includes(limitMiB)?limitMiB:10)*1048576;return tx('readwrite',async(m,e)=>{let s=await wait(m.get('state'))||{bytes:0,previousEnd:0,last:0};if(limit&&s.bytes&&s.bytes+n>limit){if(s.previousEnd)await wait(e.delete(IDBKeyRange.upperBound(s.previousEnd)));s.previousEnd=s.last;s.bytes=0;}s.last=await wait(e.add(line+'\n'));s.bytes+=n;await wait(m.put(s,'state'));});}
export async function readLog(){return tx('readonly',async(m,e)=>(await wait(e.getAll())).join(''));}
export async function clearLog(){return tx('readwrite',async(m,e)=>{await wait(e.clear());await wait(m.clear());return true;});}
