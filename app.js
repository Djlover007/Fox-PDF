'use strict';
/* ================= Fox PDF – Grundlagen ================= */
var REPO='__REPO__';
function $(s,r){return (r||document).querySelector(s);}
function $$(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s));}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function ic(n){return '<svg class="i"><use href="#i-'+n+'"/></svg>';}
function load(k,d){try{var v=localStorage.getItem(k);return v?JSON.parse(v):d;}catch(e){return d;}}
function store(k,v){try{localStorage.setItem(k,JSON.stringify(v));return true;}catch(e){return false;}}
var tT;function toast(m,ms){var t=$('#toast');t.textContent=m;t.classList.add('on');clearTimeout(tT);tT=setTimeout(function(){t.classList.remove('on');},ms||3800);}
function isNative(){try{return !!(window.Capacitor&&Capacitor.isNativePlatform&&Capacitor.isNativePlatform());}catch(e){return false;}}
function plug(name){if(!isNative())return null;try{return (Capacitor.Plugins&&Capacitor.Plugins[name])||Capacitor.registerPlugin(name);}catch(e){return null;}}
function errText(e){var m=e&&(e.message||e.errorMessage)||String(e||'Fehler');return String(m);}
function mb(n){n=Number(n)||0;return n>=1048576?(n/1048576).toFixed(1).replace('.',',')+' MB':Math.max(1,Math.round(n/1024))+' KB';}
function fdate(t){var d=new Date(t),n=new Date();var p=function(x){return (x<10?'0':'')+x;};
  if(d.toDateString()===n.toDateString())return 'heute '+p(d.getHours())+':'+p(d.getMinutes());
  var y=new Date(n.getTime()-864e5);if(d.toDateString()===y.toDateString())return 'gestern '+p(d.getHours())+':'+p(d.getMinutes());
  return p(d.getDate())+'.'+p(d.getMonth()+1)+'.'+d.getFullYear();}
function sleep(ms){return new Promise(function(r){setTimeout(r,ms);});}
function uid(){return Date.now().toString(36)+Math.random().toString(36).slice(2,8);}
function baseName(n){return String(n||'Dokument').replace(/\.pdf$/i,'');}
function pdfName(n){n=String(n||'').trim().replace(/[\\/:*?"<>|]+/g,'_');if(!n)n='Dokument';return /\.pdf$/i.test(n)?n:n+'.pdf';}
var SET=Object.assign({theme:'system',autoUpd:true,stylus:false,scanMode:'color',savePw:true},load('fp_set',{}));
function saveSet(){store('fp_set',SET);}
function applyTheme(){var r=document.documentElement;if(SET.theme==='system')r.removeAttribute('data-theme');else r.setAttribute('data-theme',SET.theme);}
applyTheme();

/* ================= Blatt, Warten ================= */
var sheetClose=null;
function openSheet(html,onClose){var s=$('#sheet');s.innerHTML='<div class="grip"></div>'+html;s.classList.add('open');$('#scrim').classList.add('open');s.scrollTop=0;sheetClose=onClose||null;}
function closeSheet(){var s=$('#sheet');if(!s.classList.contains('open'))return;s.classList.remove('open');$('#scrim').classList.remove('open');var f=sheetClose;sheetClose=null;if(f)try{f();}catch(e){}}
function sheetOpen(){return $('#sheet').classList.contains('open');}
$('#scrim').addEventListener('click',closeSheet);
var busyN=0;
function busy(on,txt){busyN=Math.max(0,busyN+(on?1:-1));if(txt)$('#busyT').textContent=txt;$('#busy').hidden=busyN===0;}
function busyText(t){$('#busyT').textContent=t;}
// Kleiner Dialog mit Antwort als Promise
function ask(title,text,btns){return new Promise(function(res){
  var h='<h3>'+esc(title)+'</h3>'+(text?'<p class="hint" style="font-size:15px;color:var(--fg)">'+text+'</p>':'');
  btns.forEach(function(b,i){h+='<button class="btn wide '+(b.cls||'')+'" data-ask="'+i+'">'+esc(b.t)+'</button>';});
  var done=false;openSheet(h,function(){if(!done){done=true;res(null);}});
  $$('#sheet [data-ask]').forEach(function(el){el.addEventListener('click',function(){done=true;var v=btns[+el.dataset.ask].v;closeSheet();res(v);});});
});}
function prompt2(title,label,val,okTxt){return new Promise(function(res){
  var done=false;
  openSheet('<h3>'+esc(title)+'</h3><label class="fl"><span>'+esc(label)+'</span><input type="text" id="pIn" value="'+esc(val||'')+'" autocomplete="off"></label><button class="btn pri wide" id="pOk">'+esc(okTxt||'OK')+'</button>',function(){if(!done){done=true;res(null);}});
  var i=$('#pIn');setTimeout(function(){try{i.focus();i.select();}catch(e){}},250);
  function ok(){done=true;var v=i.value;closeSheet();res(v);}
  $('#pOk').addEventListener('click',ok);i.addEventListener('keydown',function(e){if(e.key==='Enter')ok();});
});}

/* ================= Dateien lesen / schreiben ================= */
// Steckt ein Passwortschutz in der PDF? (sucht das Schluesselwort /Encrypt)
function hasEncrypt(u8){var k=[47,69,110,99,114,121,112,116],n=u8.length-8;
  for(var i=0;i<n;i++){if(u8[i]===47&&u8[i+1]===69&&u8[i+2]===110&&u8[i+3]===99&&u8[i+4]===114&&u8[i+5]===121&&u8[i+6]===112&&u8[i+7]===116){var c=u8[i+8];if(!(c>=65&&c<=90||c>=97&&c<=122))return true;}}
  return false;}
// Sichere Optionen fuer pdf.js auf Handys
function pdfOpts(o){o.isEvalSupported=false;o.isOffscreenCanvasSupported=false;o.maxImageSize=25000000;return o;}
function b64FromBytes(u8){var s='',CH=0x8000;for(var i=0;i<u8.length;i+=CH)s+=String.fromCharCode.apply(null,u8.subarray(i,i+CH));return btoa(s);}
function bytesFromB64(b){var s=atob(b),u=new Uint8Array(s.length);for(var i=0;i<s.length;i++)u[i]=s.charCodeAt(i);return u;}
async function readPath(path){
  try{var r=await fetch(Capacitor.convertFileSrc(path));if(r.ok){var ab=await r.arrayBuffer();if(ab.byteLength>0)return new Uint8Array(ab);}}catch(e){}
  var P=plug('FoxPdf'),parts=[],off=0,total=0;
  for(;;){var c=await P.readChunk({path:path,offset:off,length:1048576});var u=bytesFromB64(c.data);parts.push(u);off+=u.length;total=c.total;if(c.eof||!u.length)break;}
  var out=new Uint8Array(off),p=0;parts.forEach(function(u){out.set(u,p);p+=u.length;});return out;
}
// Bytes an Android uebergeben (stueckweise), liefert Pfad im Zwischenspeicher
async function toNative(bytes,name){
  var P=plug('FoxPdf'),CH=786432,path=null;
  if(!bytes.length){var r0=await P.tmpWrite({name:name,data:'',append:false});return r0.path;}
  for(var i=0;i<bytes.length;i+=CH){var r=await P.tmpWrite({name:name,data:b64FromBytes(bytes.subarray(i,i+CH)),append:i>0});path=r.path;}
  return path;
}
function fileInput(accept,multiple,capture){return new Promise(function(res){
  var old=$('#fileIn'),inp=old.cloneNode();old.parentNode.replaceChild(inp,old);
  inp.accept=accept;inp.multiple=!!multiple;if(capture)inp.setAttribute('capture','environment');else inp.removeAttribute('capture');
  var done=false;
  inp.addEventListener('change',function(){done=true;res(Array.prototype.slice.call(inp.files||[]));});
  window.addEventListener('focus',function f(){window.removeEventListener('focus',f);setTimeout(function(){if(!done)res([]);},1200);});
  inp.click();
});}
// PDFs auswaehlen: liefert [{bytes,name,uri,canWrite}]
async function pickPdfs(multiple){
  var P=plug('FoxPdf');
  if(P){
    var r=await P.pick({multiple:!!multiple,mime:'application/pdf'});var out=[];
    if(r.files&&r.files.length)busy(true,'Datei wird geladen …');
    try{for(var i=0;i<(r.files||[]).length;i++){var f=r.files[i];out.push({bytes:await readPath(f.path),name:f.name,uri:f.uri,canWrite:!!f.canWrite});}}
    finally{if(r.files&&r.files.length)busy(false);}
    return out;
  }
  var fs=await fileInput('application/pdf,.pdf',multiple);var o=[];
  for(var j=0;j<fs.length;j++)o.push({bytes:new Uint8Array(await fs[j].arrayBuffer()),name:fs[j].name,uri:'',canWrite:false});
  return o;
}
async function pickImages(camera){
  if(camera&&window.Live&&Live.ok()){var lr=await Live.run();if(lr!==false)return lr;}
  var fs=await fileInput('image/*',!camera,camera);var o=[];
  for(var j=0;j<fs.length;j++)o.push({bytes:new Uint8Array(await fs[j].arrayBuffer()),name:fs[j].name,type:fs[j].type});
  return o;
}
function webDownload(bytes,name,mime){var b=new Blob([bytes],{type:mime||'application/pdf'}),u=URL.createObjectURL(b),a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(u);},4000);}
async function saveDownload(bytes,name,opt){
  opt=opt||{};var P=plug('FoxPdf');
  if(!P){webDownload(bytes,name,opt.mime);return {folder:'Downloads',name:name};}
  var path=await toNative(bytes,name);
  return await P.saveDownload({path:path,name:name,mime:opt.mime||'application/pdf',dir:opt.dir||'Download',folder:opt.folder||''});
}
async function saveAsUri(bytes,name){var P=plug('FoxPdf');if(!P){webDownload(bytes,name);return {name:name,uri:''};}var path=await toNative(bytes,name);return await P.saveAs({path:path,name:name});}
async function saveOverwrite(bytes,uri,name){var P=plug('FoxPdf');var path=await toNative(bytes,name);await P.saveUri({path:path,uri:uri});}
async function printBytes(bytes,name,pages){
  var P=plug('FoxPdf');
  if(P){var path=await toNative(bytes,pdfName(name));await P.print({path:path,name:pdfName(name),pages:pages||0});return;}
  var u=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'})),f=document.createElement('iframe');
  f.style.cssText='position:fixed;width:1px;height:1px;opacity:0;border:0;right:0;bottom:0';f.src=u;document.body.appendChild(f);
  f.onload=function(){try{f.contentWindow.focus();f.contentWindow.print();}catch(e){window.open(u);}};
  setTimeout(function(){f.remove();URL.revokeObjectURL(u);},120000);
}
// Passwortschutz ueber die App (PdfBox)
async function protectBytes(bytes,pw,old){var P=plug('FoxPdf');if(!P)throw new Error('Nur in der App');var path=await toNative(bytes,'schutz-ein.pdf');var r=await P.protect({path:path,pw:pw,old:old||''});return await readPath(r.path);}
async function unprotectBytes(bytes,pw,info){var P=plug('FoxPdf');if(!P)throw new Error('Nur in der App');var path=await toNative(bytes,'schutz-aus.pdf');var r=await P.unprotect({path:path,pw:pw||'',saved:!!(info&&!info.noSaved)});if(info){info.pw=r.pw!=null?r.pw:(pw||'');info.fromSaved=!!r.fromSaved;}return await readPath(r.path);}
async function shareFiles(list,mime){ // list: [{bytes,name}]
  var P=plug('FoxPdf');
  if(P){var paths=[];for(var i=0;i<list.length;i++)paths.push(await toNative(list[i].bytes,list[i].name));await P.share({paths:paths,mime:mime||'application/pdf',subject:list.length===1?list[0].name:''});return;}
  try{var files=list.map(function(x){return new File([x.bytes],x.name,{type:mime||'application/pdf'});});
    if(navigator.canShare&&navigator.canShare({files:files})){await navigator.share({files:files});return;}}catch(e){if(e&&e.name==='AbortError')return;}
  list.forEach(function(x){webDownload(x.bytes,x.name,mime);});
}

/* ================= Zuletzt geoeffnet (IndexedDB) ================= */
var RECENT=load('fp_recent',[]);
function saveRecent(){store('fp_recent',RECENT);}
var dbP=null;
function db(){if(dbP)return dbP;dbP=new Promise(function(res,rej){try{var r=indexedDB.open('foxpdf',1);r.onupgradeneeded=function(){r.result.createObjectStore('files');};r.onsuccess=function(){res(r.result);};r.onerror=function(){rej(r.error);};}catch(e){rej(e);}});return dbP;}
async function dbPut(id,bytes){var d=await db();return new Promise(function(res,rej){var t=d.transaction('files','readwrite');t.objectStore('files').put(bytes.buffer.byteLength===bytes.length?bytes.buffer:bytes.slice().buffer,id);t.oncomplete=function(){res();};t.onerror=function(){rej(t.error);};});}
async function dbGet(id){var d=await db();return new Promise(function(res,rej){var t=d.transaction('files','readonly'),q=t.objectStore('files').get(id);q.onsuccess=function(){res(q.result?new Uint8Array(q.result):null);};q.onerror=function(){rej(q.error);};});}
async function dbDel(id){try{var d=await db();d.transaction('files','readwrite').objectStore('files').delete(id);}catch(e){}}
async function dbSet(k,v){var d=await db();return new Promise(function(res,rej){var t=d.transaction('files','readwrite');t.objectStore('files').put(v,k);t.oncomplete=function(){res();};t.onerror=function(){rej(t.error);};});}
async function dbGetRaw(k){var d=await db();return new Promise(function(res,rej){var q=d.transaction('files','readonly').objectStore('files').get(k);q.onsuccess=function(){res(q.result);};q.onerror=function(){rej(q.error);};});}
async function dbDelPrefix(pre){try{var d=await db(),t=d.transaction('files','readwrite'),st=t.objectStore('files'),q=st.openCursor();
  q.onsuccess=function(){var c=q.result;if(!c)return;if(String(c.key).indexOf(pre)===0)c.delete();c.continue();};}catch(e){}}
// Entsperrte Fassung ohne Nachfrage (nur mit gespeicherten oder mitgegebenen Passwoertern), sonst null
async function plainQuiet(bytes,pw){
  if(!hasEncrypt(bytes))return bytes;
  var P=plug('FoxPdf');if(!P||!P.unprotect)return null;
  try{return await unprotectBytes(bytes,pw||'',{});}catch(e){return null;}
}
async function thumbOf(bytes,pw){
  var lock=hasEncrypt(bytes),plain=await plainQuiet(bytes,pw);if(!plain)return {thumb:'',pages:0,lock:lock,plain:null};
  try{var doc=await pdfjsLib.getDocument(pdfOpts({data:plain.slice()})).promise;var p=await doc.getPage(1),v=p.getViewport({scale:1});
    var s=150/v.width,vp=p.getViewport({scale:s}),c=document.createElement('canvas');c.width=Math.round(vp.width);c.height=Math.round(vp.height);
    var x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);await p.render({canvasContext:x,viewport:vp}).promise;
    var n=doc.numPages;doc.destroy();return {thumb:c.toDataURL('image/jpeg',.7),pages:n,lock:lock,plain:plain};}catch(e){return {thumb:'',pages:0,lock:lock,plain:null};}
}
// Text aller Seiten fuer die Suche ueber alle Dateien merken
async function indexText(id,plain){
  if(!plain)return false;
  try{var doc=await pdfjsLib.getDocument(pdfOpts({data:plain.slice()})).promise,pages=[],tot=0;
    for(var i=1;i<=Math.min(doc.numPages,300)&&tot<500000;i++){var pg=await doc.getPage(i),tc=await pg.getTextContent(),t='',lastY=null;
      tc.items.forEach(function(it){if(!it.str)return;var y=it.transform?Math.round(it.transform[5]):0;t+=(lastY!==null&&Math.abs(y-lastY)>2?'\n':(t&&!/\s$/.test(t)?' ':''))+it.str;lastY=y;});
      t=t.replace(/[ \t]+/g,' ');pages.push(t);tot+=t.length;pg.cleanup();}
    doc.destroy();await dbSet('txt:'+id,{v:1,pages:pages});return true;}catch(e){return false;}
}
// Datei in "Zuletzt" merken; liefert die ID
async function remember(bytes,meta,id){
  var e=id?RECENT.find(function(r){return r.id===id;}):null;
  if(!e){e={id:uid()};RECENT.unshift(e);}else{RECENT=[e].concat(RECENT.filter(function(r){return r!==e;}));}
  e.name=meta.name||e.name||'Dokument.pdf';e.size=bytes.length;e.time=Date.now();
  if(meta.uri!==undefined){e.uri=meta.uri||'';e.canWrite=!!meta.canWrite;}
  // Geschuetzte PDFs: Vorschau erst spaeter im Hintergrund, damit die Datei sofort aufgeht
  var enc=hasEncrypt(bytes),t=null;
  if(enc){e.lock=true;e.tt=0;}
  else{t=await thumbOf(bytes);e.thumb=t.thumb;e.pages=t.pages;e.lock=false;e.tt=1;}
  try{await dbPut(e.id,bytes);}catch(x){}
  if(t)indexText(e.id,t.plain);else setTimeout(refreshThumbs,4000);
  // Favoriten und Dateien in Mappen bleiben, sonst die aeltesten entfernen
  while(RECENT.length>150){var k=-1;for(var j=RECENT.length-1;j>=0;j--){if(!RECENT[j].fav&&!RECENT[j].dir){k=j;break;}}if(k<0)break;var old=RECENT.splice(k,1)[0];dbDel(old.id);dbDel('txt:'+old.id);}
  saveRecent();if(view==='home'||view==='files')render();
  return e.id;
}
function forget(id){RECENT=RECENT.filter(function(r){return r.id!==id;});saveRecent();dbDel(id);dbDel('txt:'+id);render();}
// Vorschaubilder nachholen (z. B. geschuetzte PDFs, seit es gespeicherte Passwoerter gibt)
var thumbRun=false;
async function refreshThumbs(){
  if(thumbRun)return;thumbRun=true;var ch=false;
  try{for(var i=0;i<RECENT.length;i++){var r=RECENT[i];if(r.tt)continue;r.tt=1;
      var b=null;try{b=await dbGet(r.id);}catch(e){}if(!b)continue;
      var t=await thumbOf(b);r.lock=t.lock;ch=true;if(t.thumb){r.thumb=t.thumb;r.pages=t.pages;indexText(r.id,t.plain);}}}
  finally{thumbRun=false;if(ch){saveRecent();if(view==='home'||(view==='files'&&document.activeElement!==$('#fq')))render();}}
}

/* ================= Ansichten ================= */
var view='home',fileQ='',fileDir='';
function go(v){view=v;$$('#bnav button').forEach(function(b){b.setAttribute('aria-current',b.dataset.tab===v?'page':'false');});render();$('#main').scrollTop=0;}
function fileRow(r){
  return '<button class="frow" data-act="rec-open" data-id="'+r.id+'"><span class="th">'+(r.thumb?'<img src="'+r.thumb+'" alt="">':ic(r.lock?'lock':'doc'))+(r.lock&&r.thumb?'<i class="lk">'+ic('lock')+'</i>':'')+'</span>'+
    '<span class="tx"><b>'+(r.fav?'<span class="star">★</span> ':'')+esc(r.name)+'</b><small>'+(r.dir?esc(r.dir)+' · ':'')+(r.pages?r.pages+(r.pages===1?' Seite':' Seiten')+' · ':'')+mb(r.size)+' · '+fdate(r.time)+'</small></span>'+
    '<span class="ib" data-act="rec-menu" data-id="'+r.id+'" role="button" aria-label="Mehr">'+ic('more')+'</span></button>';
}
function tile(act,icon,t,s){return '<button class="tile" data-act="'+act+'"><span class="tic">'+ic(icon)+'</span><b>'+t+'</b><small>'+s+'</small></button>';}
function trow(act,icon,t,s){return '<button class="trow" data-act="'+act+'"><span class="tic">'+ic(icon)+'</span><span class="tx"><b>'+t+'</b><small>'+s+'</small></span></button>';}
function render(){
  var m=$('#main'),h='';
  if(view==='home'){
    h='<div class="view"><div class="hero"><svg class="deco" viewBox="0 0 112 108"><use href="#fox"/></svg><b>PDF bearbeiten,<br>unterschreiben &amp; drucken</b>'+
      '<button class="btn pri big wide" data-act="open">'+ic('open')+'PDF öffnen</button>'+
      '<small>Tipp: In jeder App (Mail, WhatsApp, Dateien) bei einer PDF auf „Öffnen mit“ oder „Teilen“ › Fox PDF tippen.</small></div>'+
      '<div class="tiles">'+tile('t-sign','sign','Unterschreiben','PDF öffnen und unterschreiben')+tile('t-img','cam','Scannen','Foto zuschneiden und als PDF')+
      tile('t-merge','merge','Zusammenfügen','Mehrere PDFs zu einer')+tile('t-print','print','Nur drucken','PDF wählen und drucken')+'</div>';
    var favs=RECENT.filter(function(r){return r.fav;}).slice(0,4);
    if(favs.length)h+='<p class="lbl">Favoriten</p><div class="list">'+favs.map(fileRow).join('')+'</div>';
    var rec=RECENT.slice(0,5);
    if(rec.length)h+='<p class="lbl">Zuletzt geöffnet</p><div class="list">'+rec.map(fileRow).join('')+'</div>'+(RECENT.length>5?'<button class="lnk" data-tab-go="files">Alle '+RECENT.length+' Dateien anzeigen</button>':'');
    h+='</div>';
  }else if(view==='files'){
    var q=fileQ.toLowerCase(),dirs=load('fp_dirs',[]);if(fileDir&&fileDir!=='*'&&dirs.indexOf(fileDir)<0)fileDir='';
    var list=RECENT.filter(function(r){return (!fileDir||(fileDir==='*'?r.fav:r.dir===fileDir))&&(!q||r.name.toLowerCase().indexOf(q)>=0);});
    var chip=function(v,t){return '<button class="chip" data-act="fdir" data-v="'+esc(v)+'" aria-pressed="'+(fileDir===v)+'">'+t+'</button>';};
    h='<div class="view"><h2>Dateien</h2>'+(RECENT.length?'<div class="srch">'+ic('search')+'<input type="search" id="fq" placeholder="Name oder Text in der PDF suchen" value="'+esc(fileQ)+'"></div>':'')+
      (RECENT.length?'<div class="chips scroll">'+chip('','Alle')+chip('*','★ Favoriten')+dirs.map(function(d){return chip(d,ic('folder')+esc(d));}).join('')+'<button class="chip" data-act="dir-new">'+ic('plus')+'Mappe</button></div>':'')+
      (list.length?'<div class="list">'+list.map(fileRow).join('')+'</div>':RECENT.length?'<p class="hint" style="text-align:center;padding:10px">'+(q?'Kein Dateiname passt.':fileDir==='*'?'Noch keine Favoriten. Tippe bei einer Datei auf ⋮ › „Favorit“.':'Diese Mappe ist leer. Tippe bei einer Datei auf ⋮ › „In Mappe legen“.')+'</p>':
      '<div class="empty">'+ic('folder')+'<b>Noch keine Dateien</b><span>Geöffnete und gespeicherte PDFs erscheinen hier.</span><button class="btn pri" data-act="open">'+ic('open')+'PDF öffnen</button></div>')+
      (q.length>=3?'<div id="fHits"></div>':'')+
      (fileDir&&fileDir!=='*'?'<button class="lnk" data-act="dir-edit" data-v="'+esc(fileDir)+'">Mappe „'+esc(fileDir)+'“ umbenennen oder löschen</button>':'')+
      '<p class="hint">Gespeicherte PDFs findest du auch auf dem Handy unter <b>Download › Fox PDF</b>.</p></div>';
  }else if(view==='belege'){
    h=window.Bel?Bel.html():'';
  }else{
    h='<div class="view"><h2>Werkzeuge</h2><div class="list">'+
      trow('t-merge','merge','PDFs zusammenfügen','Mehrere Dateien zu einer PDF, Reihenfolge frei wählbar')+
      trow('t-img','cam','Scannen: Foto zu PDF','Ränder zuschneiden, gerade ziehen, Schwarz-Weiß – mehrere Seiten')+
      trow('t-pages','pages','Seiten ordnen','Drehen, löschen, verschieben, einzelne Seiten herauslösen')+
      trow('t-split','scissors','PDF aufteilen','Jede Seite oder Bereiche als eigene Datei')+
      trow('t-deco','hash','Seitenzahlen & Wasserzeichen','„Seite 1 von 5“, KOPIE, ENTWURF … auf alle Seiten')+
      trow('t-cmp','compare','Zwei PDFs vergleichen','Unterschiede markieren, z. B. zwei Abrechnungen')+
      trow('t-read','speak','Vorlesen','Die PDF laut vorlesen lassen – auch Scans')+
      trow('t-bel','receipt','Belege-Mappe','Quittungen fürs Jahr sammeln – eine PDF für den Steuerberater')+
      trow('t-redact','cover','Sicher schwärzen','IBAN, Steuer-ID, Geburtsdatum … vor dem Weitergeben entfernen')+
      trow('t-trans','trans','Übersetzen','Fremdsprachige PDFs auf dem Handy übersetzen')+
      trow('t-sign','sign','Unterschreiben','Unterschrift einmal zeichnen, immer wieder einsetzen')+
      trow('t-form','form','Formular ausfüllen','Ausfüllbare PDF-Formulare bequem befüllen')+
      trow('t-ocr','ocr','Text erkennen (Scan)','Fotos und Scans durchsuchbar machen, Text ändern')+
      trow('t-lock','lock','Mit Passwort schützen','PDF nur mit Passwort öffnen lassen')+
      trow('t-unlock','key','Passwort entfernen','Geschützte PDF ohne Passwort speichern')+
      trow('t-shrink','shrink','PDF verkleinern','Für E-Mail und WhatsApp – kleinere Datei')+
      trow('t-toimg','image','PDF zu Bildern','Jede Seite als JPG in deine Bilder')+
      trow('t-print','print','PDF drucken','Datei wählen und direkt an den Drucker')+
      trow('t-blank','blank','Leeres PDF','Neues Blatt zum Schreiben oder Zeichnen')+
      '</div></div>';
  }
  m.innerHTML=h;
  var fq=$('#fq');if(fq)fq.addEventListener('input',function(){fileQ=fq.value;var p=fq.selectionStart;render();var n=$('#fq');n.focus();try{n.setSelectionRange(p,p);}catch(e){}});
  if(view==='files'&&fileQ.trim().length>=3&&window.Find)Find.run(fileQ.trim());
  if(view==='belege'&&window.Bel)Bel.after();
  if((view==='home'||view==='files')&&RECENT.some(function(r){return !r.tt;}))setTimeout(refreshThumbs,1500);
}

/* ================= Oeffnen ================= */
async function openPicked(after){
  try{var fs=await pickPdfs(false);if(!fs.length)return false;var f=fs[0];
    var id=await remember(f.bytes,{name:f.name,uri:f.uri,canWrite:f.canWrite});
    await Ed.open({bytes:f.bytes,name:f.name,uri:f.uri,canWrite:f.canWrite,recentId:id},after);return true;
  }catch(e){busy(false);toast('Öffnen fehlgeschlagen: '+errText(e).slice(0,120),5000);return false;}
}
async function openRecent(id){
  var r=RECENT.find(function(x){return x.id===id;});if(!r)return;
  busy(true,'Datei wird geladen …');var b=null;try{b=await dbGet(id);}catch(e){}busy(false);
  if(!b){toast('Datei nicht mehr vorhanden.');forget(id);return;}
  r.time=Date.now();saveRecent();
  await Ed.open({bytes:b,name:r.name,uri:r.uri,canWrite:r.canWrite,recentId:id});
}
function recMenu(id){
  var r=RECENT.find(function(x){return x.id===id;});if(!r)return;
  openSheet('<h3>'+esc(r.name)+'</h3>'+
    sAct('rec-open','open','Öffnen','Bearbeiten, unterschreiben, Seiten ordnen',id)+
    sAct('rec-print','print','Drucken','Direkt an den Drucker',id)+
    sAct('rec-share','share','Teilen','Per Mail, WhatsApp …',id)+
    sAct('rec-save','save','In Download speichern','Download › Fox PDF',id)+
    sAct('rec-fav','star',r.fav?'Aus Favoriten nehmen':'Favorit','Oben auf der Startseite',id)+
    sAct('rec-dir','folder',r.dir?'Mappe: '+esc(r.dir):'In Mappe legen',r.dir?'Andere Mappe wählen oder herausnehmen':'z. B. Arbeit, Auto, Versicherung',id)+
    sAct('rec-del','trash','Aus der Liste entfernen','Die Datei auf dem Handy bleibt erhalten',id));
}
function sAct(act,icon,t,s,id){return '<button class="srow act" data-act="'+act+'"'+(id?' data-id="'+id+'"':'')+'>'+ic(icon)+'<span class="tx"><b>'+t+'</b>'+(s?'<small>'+s+'</small>':'')+'</span></button>';}
async function recBytes(id){var b=await dbGet(id);if(!b)throw new Error('Datei nicht mehr vorhanden');return b;}

/* ================= Werkzeuge ================= */
async function toolMerge(){
  try{var fs=await pickPdfs(true);if(!fs.length)return;
    if(fs.length===1){toast('Wähle mindestens 2 PDFs (lange tippen für Mehrfachauswahl). Weitere kannst du auch in der Seitenansicht über + anhängen.',7000);}
    if(await Ed.openMany(fs,'Zusammengefügt.pdf'))Ed.showPages();
  }catch(e){busy(false);toast('Zusammenfügen fehlgeschlagen: '+errText(e).slice(0,120),5000);}
}
async function toolImages(){
  var c=await ask('Scannen','Danach kannst du die Ränder zuschneiden, das Blatt gerade ziehen und einen Filter wählen.',[{t:'Foto aufnehmen',v:'cam',cls:'pri'},{t:'Bilder aus der Galerie',v:'gal'}]);if(!c)return;
  var imgs=await pickImages(c==='cam');if(!imgs.length)return;
  var sc=await Scan.run(imgs,{camera:c==='cam'});if(!sc||!sc.length)return;
  try{busy(true,'PDF wird erstellt …');await Ed.openImages(sc);}catch(e){toast('Bilder konnten nicht gelesen werden: '+errText(e).slice(0,100),5000);}finally{busy(false);}
}
async function toolPrint(){
  try{var fs=await pickPdfs(false);if(!fs.length)return;var f=fs[0];remember(f.bytes,{name:f.name,uri:f.uri,canWrite:f.canWrite});
    var n=0;if(!hasEncrypt(f.bytes)){try{var d=await pdfjsLib.getDocument(pdfOpts({data:f.bytes.slice()})).promise;n=d.numPages;d.destroy();}catch(e){}}
    if(window.PrintX){var pb=f.bytes;if(hasEncrypt(pb)){busy(true,'Datei wird entsperrt …');try{pb=(await Ed.unlock(pb,f.name,'')).bytes;}finally{busy(false);}try{n=(await PDFLib.PDFDocument.load(pb,{ignoreEncryption:true})).getPageCount();}catch(e){}}
      if(n){await PrintX.go(pb,f.name,n,-1);return;}}
    await printBytes(f.bytes,f.name,n);}catch(e){busy(false);if(errText(e)!=='abgebrochen')toast('Drucken fehlgeschlagen: '+errText(e).slice(0,120),5000);}
}
// Seiten als Bilder rendern (fuer Verkleinern und PDF zu Bildern)
async function renderPagesJpeg(bytes,dpi,q,onP){
  var doc=await pdfjsLib.getDocument(pdfOpts({data:bytes.slice()})).promise,out=[];
  for(var i=1;i<=doc.numPages;i++){
    if(onP)onP(i,doc.numPages);
    var p=await doc.getPage(i),v1=p.getViewport({scale:1}),s=dpi/72;
    var px=v1.width*v1.height*s*s;if(px>14e6)s=Math.sqrt(14e6/(v1.width*v1.height));
    var vp=p.getViewport({scale:s}),c=document.createElement('canvas');c.width=Math.max(1,Math.round(vp.width));c.height=Math.max(1,Math.round(vp.height));
    var x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);
    await p.render({canvasContext:x,viewport:vp,annotationMode:pdfjsLib.AnnotationMode.ENABLE_STORAGE}).promise;
    var blob=await new Promise(function(r){c.toBlob(r,'image/jpeg',q);});
    out.push({bytes:new Uint8Array(await blob.arrayBuffer()),w:v1.width,h:v1.height});
    c.width=c.height=0;p.cleanup();
  }
  doc.destroy();return out;
}
async function toolShrink(){
  try{var fs=await pickPdfs(false);if(!fs.length)return;var f=fs[0];
    var lv=await ask('Wie stark verkleinern?','Die Seiten werden dabei als Bilder neu gespeichert. Text lässt sich danach nicht mehr markieren oder kopieren.',
      [{t:'Stark (kleinste Datei)',v:[72,.5],cls:'pri'},{t:'Mittel',v:[100,.62]},{t:'Leicht (beste Qualität)',v:[144,.75]}]);if(!lv)return;
    busy(true,'Seiten werden verkleinert …');
    var pics=await renderPagesJpeg(f.bytes,lv[0],lv[1],function(i,n){busyText('Seite '+i+' von '+n+' …');});
    var L=PDFLib,out=await L.PDFDocument.create();
    for(var i=0;i<pics.length;i++){var im=await out.embedJpg(pics[i].bytes),pg=out.addPage([pics[i].w,pics[i].h]);pg.drawImage(im,{x:0,y:0,width:pics[i].w,height:pics[i].h});}
    var res=await out.save();busy(false);
    var name=baseName(f.name)+' klein.pdf',pct=Math.round(100-res.length*100/f.bytes.length);
    if(res.length>=f.bytes.length){toast('Die Datei ist schon sehr klein ('+mb(f.bytes.length)+'). Verkleinern bringt hier nichts.',6000);return;}
    var c=await ask('Fertig: '+mb(res.length),'Vorher '+mb(f.bytes.length)+' – jetzt '+pct+' % kleiner.',[{t:'In Download speichern',v:'save',cls:'pri'},{t:'Teilen',v:'share'},{t:'Öffnen',v:'open'}]);
    if(c==='save'){var r=await saveDownload(res,name);toast('Gespeichert unter '+r.folder,5000);remember(res,{name:r.name||name,uri:r.uri||'',canWrite:false});}
    else if(c==='share')await shareFiles([{bytes:res,name:name}]);
    else if(c==='open'){var id=await remember(res,{name:name,uri:'',canWrite:false});await Ed.open({bytes:res,name:name,recentId:id});}
  }catch(e){busy(false);toast('Verkleinern fehlgeschlagen: '+errText(e).slice(0,120),5000);}
}
async function toolToImages(){
  try{var fs=await pickPdfs(false);if(!fs.length)return;var f=fs[0];
    busy(true,'Seiten werden umgewandelt …');
    var pics=await renderPagesJpeg(f.bytes,150,.88,function(i,n){busyText('Seite '+i+' von '+n+' …');});busy(false);
    var bn=baseName(f.name).replace(/[\\/:*?"<>|]+/g,'_'),list=pics.map(function(p,i){return {bytes:p.bytes,name:bn+' - Seite '+(i+1)+'.jpg'};});
    var c=await ask(pics.length+(pics.length===1?' Bild fertig':' Bilder fertig'),'',[{t:'In Bilder speichern',v:'save',cls:'pri'},{t:'Teilen',v:'share'}]);
    if(c==='save'){busy(true,'Speichern …');var r=null;for(var i=0;i<list.length;i++)r=await saveDownload(list[i].bytes,list[i].name,{mime:'image/jpeg',dir:'Pictures',folder:bn});busy(false);toast('Gespeichert unter '+(r?r.folder:'Bilder'),5000);}
    else if(c==='share')await shareFiles(list,'image/jpeg');
  }catch(e){busy(false);toast('Umwandeln fehlgeschlagen: '+errText(e).slice(0,120),5000);}
}


/* ================= Mappen ================= */
function dirSheet(id){
  var r=RECENT.find(function(x){return x.id===id;});if(!r)return;var dl=load('fp_dirs',[]);
  openSheet('<h3>In Mappe legen</h3><p class="hint">'+esc(r.name)+'</p><div class="list">'+
    dl.map(function(d){return '<button class="srow act" data-dset="'+esc(d)+'">'+ic('folder')+'<span class="tx"><b>'+esc(d)+'</b></span>'+(r.dir===d?ic('check'):'')+'</button>';}).join('')+
    (r.dir?'<button class="srow act" data-dset="">'+ic('x')+'<span class="tx"><b>Aus der Mappe nehmen</b></span></button>':'')+'</div>'+
    '<label class="fl"><span>Neue Mappe</span><input type="text" id="dNew" placeholder="z. B. Arbeit, Auto, Versicherung" maxlength="40"></label><button class="btn pri wide" id="dAdd">'+ic('plus')+'Anlegen und hineinlegen</button>');
  function set(d){r.dir=d;saveRecent();closeSheet();render();toast(d?'In „'+d+'“ gelegt.':'Aus der Mappe genommen.');}
  $$('#sheet [data-dset]').forEach(function(b){b.addEventListener('click',function(){set(b.dataset.dset);});});
  $('#dAdd').addEventListener('click',function(){var v=$('#dNew').value.trim();if(!v)return;var l=load('fp_dirs',[]);if(l.indexOf(v)<0){l.push(v);store('fp_dirs',l);}set(v);});
}
async function dirEdit(d){
  var c=await ask('Mappe „'+d+'“','Die Dateien selbst bleiben erhalten.',[{t:'Umbenennen',v:'ren',cls:'pri'},{t:'Mappe löschen',v:'del',cls:'bad'}]);
  var l=load('fp_dirs',[]);
  if(c==='ren'){var n=await prompt2('Mappe umbenennen','Neuer Name',d,'Speichern');n=(n||'').trim().slice(0,40);if(!n||n===d)return;
    l=l.map(function(x){return x===d?n:x;}).filter(function(x,i,a){return a.indexOf(x)===i;});store('fp_dirs',l);RECENT.forEach(function(r){if(r.dir===d)r.dir=n;});saveRecent();fileDir=n;render();}
  else if(c==='del'){store('fp_dirs',l.filter(function(x){return x!==d;}));RECENT.forEach(function(r){if(r.dir===d)delete r.dir;});saveRecent();fileDir='';render();toast('Mappe gelöscht – die Dateien sind noch unter „Alle“.');}
}

/* ================= Einstellungen und Update ================= */
var appVer=null,upd=null,UPL=false;
async function loadVer(){var P=plug('Updater');if(!P||appVer)return;try{var i=await P.info();appVer={code:Number(i.versionCode),name:String(i.versionName||'')};}catch(e){}}
async function settingsSheet(){
  await loadVer();var sigs=load('fp_sigs',[]),pwn=await pwItems();
  openSheet('<h3>Einstellungen</h3>'+
    '<div class="srow"><b>Design</b><div class="chips">'+[['system','Wie Handy'],['light','Hell'],['dark','Dunkel']].map(function(t){return '<button class="chip" data-act="theme" data-v="'+t[0]+'" aria-pressed="'+(SET.theme===t[0])+'">'+t[1]+'</button>';}).join('')+'</div></div>'+
    sAct('sigs','sign','Meine Unterschriften',sigs.length?sigs.length+' gespeichert':'Noch keine gespeichert')+
    sAct('snips','text','Meine Textbausteine',(load('fp_snips',[]).length||'Noch keine')+(load('fp_snips',[]).length?' gespeichert':'')+' – Name, Adresse, Grußformel …')+
    (isNative()?sAct('pws','key','Gespeicherte PDF-Passwörter',(pwn.length?pwn.length+' gespeichert':'Noch keine')+' – geschützte PDFs öffnen automatisch'):'')+
    (window.Lock?Lock.row():'')+
    sAct('me','user','Meine Daten','Name, Adresse … – Fox PDF füllt Formulare damit aus')+
    sAct('backup','save','Sicherung','Alles in eine Datei sichern oder zurückholen'+(load('fp_bak',0)?' · zuletzt '+fdate(load('fp_bak',0)):' · noch nie gesichert'))+
    (isNative()?'<label class="srow line"><div><b>Live-Kamera beim Scannen</b><br><small>Erkennt das Blatt und löst selbst aus</small></div><input type="checkbox" class="sw" id="swLive"'+(SET.liveCam!==false?' checked':'')+'></label>':'')+
    '<div class="srow line"><div><b>Nur mit Stift zeichnen</b><br><small>Für Tablets mit Stift: der Finger scrollt, nur der Stift malt</small></div><input type="checkbox" class="sw" id="swPen"'+(SET.stylus?' checked':'')+' aria-label="Nur mit Stift zeichnen"></div>'+
    (isNative()?sAct('upd','save','App-Update',(appVer?'Version '+appVer.code+' · ':'')+'Tippen zum Prüfen'+(upd?' · Neu: '+upd.ver:''))+
    '<div class="srow line"><div><b>Updates automatisch suchen</b><br><small>Die Installation bestätigst du selbst</small></div><input type="checkbox" class="sw" id="swUpd"'+(SET.autoUpd?' checked':'')+' aria-label="Updates automatisch suchen"></div>':'')+
    '<div class="srow"><b>Gut zu wissen</b><small>Deine PDFs bleiben auf dem Handy, nichts wird hochgeladen. Gespeichert wird unter <b>Download › Fox PDF</b> oder direkt in die Originaldatei. Zum Drucken nutzt Fox PDF den Android-Druckdienst – dein Drucker muss dort eingerichtet sein (z. B. HP Smart, Canon Print, Mopria).</small></div>'+
    '<p class="hint" style="text-align:center">Fox PDF · Design by <b style="color:var(--accent)">Mr.Fox</b></p>');
  var sw=$('#swUpd');if(sw)sw.addEventListener('change',function(){SET.autoUpd=sw.checked;saveSet();});
  var sp=$('#swPen');if(sp)sp.addEventListener('change',function(){SET.stylus=sp.checked;saveSet();});
  if(window.Lock)Lock.bind();
  var sl=$('#swLive');if(sl)sl.addEventListener('change',function(){SET.liveCam=sl.checked;saveSet();});
}
async function pwItems(){var P=plug('FoxPdf');if(!P||!P.pwList)return [];try{return (await P.pwList()).items||[];}catch(e){return [];}}
async function pwSheet2(){
  var P=plug('FoxPdf'),l=await pwItems();
  openSheet('<h3>Gespeicherte PDF-Passwörter</h3><p class="hint">Geschützte PDFs probiert Fox PDF zuerst mit diesen Passwörtern – passt eins, geht die Datei ohne Nachfrage auf. Die Passwörter liegen verschlüsselt nur auf diesem Handy.</p>'+
    (l.length?'<div class="list">'+l.map(function(t,i){return '<div class="srow line"><span style="flex:1;letter-spacing:.08em">'+esc(t)+'</span><button class="ib" data-pwd="'+i+'" aria-label="Löschen">'+ic('trash')+'</button></div>';}).join('')+'</div>':'')+
    '<div class="srow line"><div><b>Neue Passwörter merken</b><br><small>Fragt Fox PDF nach einem Passwort, wird es gleich mit gespeichert</small></div><input type="checkbox" class="sw" id="swPw"'+(SET.savePw?' checked':'')+' aria-label="Neue Passwörter merken"></div>'+
    '<label class="fl"><span>Passwort hinzufügen</span><input type="password" id="pwNew" autocomplete="off" placeholder="z. B. das Passwort deiner Abrechnungen"></label><button class="btn pri wide" id="pwAdd">'+ic('plus')+'Speichern</button>');
  $$('#sheet [data-pwd]').forEach(function(b){b.addEventListener('click',async function(){try{await P.pwDel({i:+b.dataset.pwd});}catch(e){toast(errText(e));}pwSheet2();});});
  $('#swPw').addEventListener('change',function(){SET.savePw=$('#swPw').checked;saveSet();});
  async function add(){var v=$('#pwNew').value;if(!v)return;try{await P.pwSave({pw:v});toast('Passwort gespeichert');}catch(e){toast(errText(e));}pwSheet2();}
  $('#pwAdd').addEventListener('click',add);$('#pwNew').addEventListener('keydown',function(e){if(e.key==='Enter')add();});
}
function snipSheet(){
  var l=load('fp_snips',[]);
  openSheet('<h3>Meine Textbausteine</h3><p class="hint">Fügst du beim Text-Einfügen mit einem Tipp ein – z. B. Name, Adresse, Steuernummer oder Grußformel.</p>'+
    (l.length?'<div class="list">'+l.map(function(t,i){return '<div class="srow line"><small style="color:var(--fg);white-space:pre-wrap;flex:1">'+esc(t)+'</small><button class="ib" data-snd="'+i+'" aria-label="Löschen">'+ic('trash')+'</button></div>';}).join('')+'</div>':'')+
    '<label class="fl"><span>Neuer Baustein</span><textarea id="snIn" placeholder="z. B.\nMax Mustermann\nHauptstraße 1\n12345 Musterstadt"></textarea></label><button class="btn pri wide" id="snAdd">'+ic('plus')+'Hinzufügen</button>');
  $$('#sheet [data-snd]').forEach(function(b){b.addEventListener('click',function(){var x=load('fp_snips',[]);x.splice(+b.dataset.snd,1);store('fp_snips',x);snipSheet();});});
  $('#snAdd').addEventListener('click',function(){var v=$('#snIn').value.trim();if(!v)return;var x=load('fp_snips',[]);if(x.indexOf(v)<0){x.unshift(v);if(x.length>30)x.length=30;store('fp_snips',x);}snipSheet();});
}
async function checkUpdate(manual){
  var P=plug('Updater');if(!P)return;await loadVer();
  if(REPO.indexOf('__')===0){if(manual)toast('Diese Version kennt ihr GitHub-Repository nicht.');return;}
  if(manual)toast('Suche nach Updates …');
  try{
    var ctl=new AbortController(),tm=setTimeout(function(){ctl.abort();},12000);
    var r=await fetch('https://api.github.com/repos/'+REPO+'/releases/latest',{headers:{'Accept':'application/vnd.github+json'},signal:ctl.signal});clearTimeout(tm);
    if(!r.ok)throw new Error('GitHub '+r.status);
    var j=await r.json(),m=String(j.tag_name||'').match(/(\d+)\s*$/),ver=m?parseInt(m[1],10):0;
    var asset=(j.assets||[]).filter(function(a){return /\.apk$/i.test(a.name);})[0];
    if(!asset)throw new Error('keine APK im Release');
    if(appVer&&ver>appVer.code){
      upd={ver:ver,url:asset.browser_download_url,size:asset.size,done:false,notes:String(j.body||'').split(/\r?\n/).map(function(l){return l.replace(/^[\s*•-]+/,'').trim();}).filter(function(l){return l&&!/^(co-authored-by|claude-session)/i.test(l)&&!/^https?:/.test(l);})};
      if(!$('#ed').hidden&&!manual)return; // nicht mitten im Bearbeiten stoeren
      updateSheet();
    }else if(manual)toast('Du hast die neueste Version ('+(appVer?appVer.code:'?')+').');
  }catch(e){if(manual)toast('Update-Prüfung fehlgeschlagen: '+errText(e).slice(0,100));}
}
function updateSheet(){
  var s=upd.size?' · '+mb(upd.size):'';
  openSheet('<h3>Neues Update bereit</h3><div class="srow"><b>Version '+upd.ver+'</b><small>Installiert: '+(appVer?appVer.code:'?')+s+'</small></div>'+
    '<div class="srow"><b>Was ist neu</b>'+(upd.notes.length?'<ul style="margin:0;padding-left:20px">'+upd.notes.slice(0,12).map(function(l){return '<li>'+esc(l)+'</li>';}).join('')+'</ul>':'<small>Kleine Verbesserungen und Fehlerbehebungen</small>')+'</div>'+
    '<button class="btn pri wide" data-act="updgo">Jetzt aktualisieren</button><button class="btn wide" data-act="close">Später</button>');
}
async function doUpdate(){
  var P=plug('Updater');if(!P||!upd)return;
  if(!UPL){UPL=true;
    try{P.addListener('progress',function(e){var a=$('#updP'),b=$('#updB'),p=(e&&e.percent)||0;if(a)a.textContent='Lade … '+p+' %';if(b)b.style.width=p+'%';});}catch(x){}
    try{P.addListener('installResult',function(e){var st=e&&e.status,m=String((e&&e.message)||'');if(st===0)return;if(st===3){toast('Installation abgebrochen.');return;}
      var t=(st===7||st===5||/INCOMPATIBLE|signature|CONFLICT/i.test(m))?'Die Signatur passt nicht zur installierten App. Deinstalliere Fox PDF einmal und installiere die neueste Version von GitHub von Hand.':st===6?'Auf dem Handy ist zu wenig Speicher frei.':'Android hat die Installation abgelehnt.';
      openSheet('<h3>Installation fehlgeschlagen</h3><div class="srow"><small style="color:var(--fg)">'+esc(t)+'</small><small>Technisch: '+esc(m.slice(0,160)||('Code '+st))+'</small></div><button class="btn wide" data-act="close">OK</button>');});}catch(x){}
  }
  try{
    if(!upd.done){openSheet('<h3>Update wird geladen</h3><div class="srow"><b id="updP">Lade … 0 %</b><div class="prog"><i id="updB" style="width:0"></i></div></div>');await P.download({url:upd.url});upd.done=true;}
    closeSheet();await P.install();
  }catch(e){var m=errText(e);closeSheet();
    if(/permission/i.test(m))toast('Erlaube Fox PDF in den Einstellungen „Apps installieren“ und tippe danach nochmal auf App-Update.',6000);
    else toast('Update fehlgeschlagen: '+m.slice(0,200),6000);}
}

/* ================= Klicks ================= */
$('#bnav').addEventListener('click',function(e){var b=e.target.closest('button[data-tab]');if(b){closeSheet();go(b.dataset.tab);}});
document.addEventListener('click',async function(e){
  var tg=e.target.closest('[data-tab-go]');if(tg){go(tg.dataset.tabGo);return;}
  var b=e.target.closest('[data-act]');if(!b)return;
  var a=b.dataset.act,id=b.dataset.id;
  if(a.indexOf('ed-')===0||Ed.acts[a]){e.stopPropagation();return Ed.act(a,b,e);}
  switch(a){
    case 'close':closeSheet();break;
    case 'settings':settingsSheet();break;
    case 'theme':SET.theme=b.dataset.v;saveSet();applyTheme();$$('#sheet [data-act="theme"]').forEach(function(c){c.setAttribute('aria-pressed',c===b);});break;
    case 'upd':closeSheet();checkUpdate(true);break;
    case 'updgo':doUpdate();break;
    case 'sigs':Ed.sigManage();break;
    case 'snips':snipSheet();break;
    case 'pws':pwSheet2();break;
    case 't-ocr':openPicked('ocr');break;
    case 't-lock':Ed.lockTool();break;
    case 't-unlock':Ed.unlockTool();break;
    case 'open':openPicked();break;
    case 'rec-menu':e.stopPropagation();recMenu(id);break;
    case 'rec-open':closeSheet();openRecent(id);break;
    case 'rec-print':closeSheet();try{var r=RECENT.find(function(x){return x.id===id;});await printBytes(await recBytes(id),r.name,r.pages);}catch(x){toast(errText(x));}break;
    case 'rec-share':closeSheet();try{var r2=RECENT.find(function(x){return x.id===id;});await shareFiles([{bytes:await recBytes(id),name:pdfName(r2.name)}]);}catch(x){toast(errText(x));}break;
    case 'rec-save':closeSheet();try{var r3=RECENT.find(function(x){return x.id===id;});var s=await saveDownload(await recBytes(id),pdfName(r3.name));toast('Gespeichert unter '+s.folder,5000);}catch(x){toast('Speichern fehlgeschlagen: '+errText(x));}break;
    case 'rec-del':closeSheet();forget(id);toast('Aus der Liste entfernt.');break;
    case 't-sign':openPicked('sign');break;
    case 't-form':openPicked('form');break;
    case 't-pages':openPicked('pages');break;
    case 't-img':toolImages();break;
    case 't-merge':toolMerge();break;
    case 't-print':toolPrint();break;
    case 't-shrink':toolShrink();break;
    case 't-toimg':toolToImages();break;
    case 't-blank':Ed.openBlank();break;
    case 'fdir':fileDir=b.dataset.v;render();break;
    case 'rec-fav':{var rf=RECENT.find(function(x){return x.id===id;});if(rf){rf.fav=!rf.fav;saveRecent();closeSheet();render();toast(rf.fav?'Als Favorit markiert.':'Aus den Favoriten genommen.');}}break;
    case 'rec-dir':dirSheet(id);break;
    case 'dir-new':{var nd=await prompt2('Neue Mappe','Name der Mappe','','Anlegen');nd=(nd||'').trim().slice(0,40);if(nd){var dl=load('fp_dirs',[]);if(dl.indexOf(nd)<0){dl.push(nd);store('fp_dirs',dl);}fileDir=nd;render();}}break;
    case 'dir-edit':dirEdit(b.dataset.v);break;
  }
});
// Zurueck-Taste (Android)
window.foxBack=function(){
  if(!$('#busy').hidden)return true;
  if(sheetOpen()){closeSheet();return true;}
  if(Ed.back())return true;
  if(view!=='home'){go('home');return true;}
  return false;
};

/* ================= Geteilte / geoeffnete Dateien ================= */
async function takeShared(){
  var P=plug('FoxPdf');if(!P)return;
  try{
    var r=await P.getShared();var fs=r.files||[];
    if(r.shortcut){if(window.Lock)Lock.when(function(){shortcut(r.shortcut);});else shortcut(r.shortcut);return true;}
    if(!fs.length)return !!r.busy; // wird noch eingelesen: Ereignis kommt gleich
    busy(true,'Datei wird geladen …');
    var pdfs=[],imgs=[];
    for(var i=0;i<fs.length;i++){var f=fs[i],bytes=await readPath(f.path);
      if(/pdf/i.test(f.type)||/\.pdf$/i.test(f.name))pdfs.push({bytes:bytes,name:f.name,uri:f.uri,canWrite:!!f.canWrite,pw:f.pw||'',mode:f.mode||'',from:f.from||'',ret:f.ret||'',year:f.year||''});else imgs.push({bytes:bytes,name:f.name,type:f.type});}
    busy(false);
    if(pdfs.length&&pdfs[0].mode==='steuer'&&window.Tax){await Tax.importFrom(pdfs,pdfs[0].year);return true;}
    if(pdfs.length>1&&pdfs[0].mode==='compare'&&window.Cmp){await Cmp.run(pdfs[0],pdfs[1]);return true;}
    if(pdfs.length>1){
      var c=await ask(pdfs.length+' PDFs empfangen','',(pdfs.length===2&&window.Cmp?[{t:'Vergleichen (Unterschiede zeigen)',v:'cmp'}]:[]).concat([{t:'Zu einer PDF zusammenfügen',v:'merge',cls:'pri'},{t:'Nur die erste öffnen',v:'one'}]));
      if(c==='cmp'){await Cmp.run(pdfs[0],pdfs[1]);return true;}
      if(c==='merge'){if(await Ed.openMany(pdfs,'Zusammengefügt.pdf'))Ed.showPages();return true;}
      if(!c)return true;
    }
    if(pdfs.length){var p=pdfs[0],id=await remember(p.bytes,{name:p.name,uri:p.uri,canWrite:p.canWrite,pw:p.pw});await Ed.open({bytes:p.bytes,name:p.name,uri:p.uri,canWrite:p.canWrite,recentId:id,pw:p.pw,from:p.from,ret:p.ret});return true;}
    if(imgs.length){var how=await ask(imgs.length+(imgs.length===1?' Bild empfangen':' Bilder empfangen'),'',[{t:'Als Scan bearbeiten (zuschneiden, Filter)',v:'scan',cls:'pri'},{t:'Direkt als PDF übernehmen',v:'direct'}]);if(!how)return;
      if(how==='scan'){var sc=await Scan.run(imgs);if(!sc||!sc.length)return;imgs=sc;}
      busy(true,'Bilder werden eingelesen …');try{await Ed.openImages(imgs);}finally{busy(false);}}
    return true;
  }catch(e){busy(false);toast('Datei konnte nicht geöffnet werden: '+errText(e).slice(0,120),5000);return true;}
}

// Schnellstart vom App-Symbol (lange druecken)
async function shortcut(k){
  closeSheet();
  if(k==='scan'){var imgs=await pickImages(true);if(!imgs.length)return;var sc=await Scan.run(imgs,{camera:true});if(!sc||!sc.length)return;
    try{busy(true,'PDF wird erstellt …');await Ed.openImages(sc);}finally{busy(false);}return;}
  if(k==='last'){if(RECENT.length)openRecent(RECENT[0].id);else{toast('Noch keine Datei geöffnet.');openPicked();}return;}
  if(k==='beleg'){go('belege');if(window.Bel)Bel.add();return;}
  openPicked();
}

/* ================= Start ================= */
try{pdfjsLib.GlobalWorkerOptions.workerSrc='pdfjs.worker.js';}catch(e){}
go('home');
setTimeout(function(){$('#splash').classList.add('hide');},900);
(function(){
  var P=plug('FoxPdf');
  if(P){try{P.addListener('shared',function(){takeShared();});}catch(e){}}
  setTimeout(async function(){var got=false;try{got=P?await takeShared():false;}catch(e){}if(!got)Ed.restoreDraft();},400);
  if(SET.autoUpd&&isNative())setTimeout(function(){checkUpdate(false);},4000);
})();
