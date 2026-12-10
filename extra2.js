/* =====================================================================
   Fox PDF – Zusatzfunktionen Teil 2
   Sicherung, Sicher schwärzen, Fristen, Bezahlcode, Übersetzen,
   Meine Daten (Formulare), Druckoptionen, Live-Scanner, Text/Word,
   Steuer-Paket, Belege-Erinnerung
   ===================================================================== */

/* ---------- ZIP ohne Packen (fuer Sicherung und Word-Dateien) ---------- */
var Zip=(function(){
  var T=null;
  function table(){if(T)return T;T=new Uint32Array(256);for(var n=0;n<256;n++){var c=n;for(var k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;T[n]=c>>>0;}return T;}
  function crc(u){var t=table(),c=0xFFFFFFFF;for(var i=0;i<u.length;i++)c=t[(c^u[i])&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0;}
  function make(files){
    var enc=new TextEncoder(),parts=[],central=[],off=0;
    files.forEach(function(f){var nm=enc.encode(f.name),d=f.data,c=crc(d),h=new DataView(new ArrayBuffer(30));
      h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x0800,true);h.setUint16(12,0x21,true);h.setUint32(14,c,true);h.setUint32(18,d.length,true);h.setUint32(22,d.length,true);h.setUint16(26,nm.length,true);
      parts.push(new Uint8Array(h.buffer),nm,d);
      var ch=new DataView(new ArrayBuffer(46));ch.setUint32(0,0x02014b50,true);ch.setUint16(4,20,true);ch.setUint16(6,20,true);ch.setUint16(8,0x0800,true);ch.setUint16(14,0x21,true);
      ch.setUint32(16,c,true);ch.setUint32(20,d.length,true);ch.setUint32(24,d.length,true);ch.setUint16(28,nm.length,true);ch.setUint32(42,off,true);
      central.push(new Uint8Array(ch.buffer),nm);off+=30+nm.length+d.length;});
    var cs=central.reduce(function(s,a){return s+a.length;},0),e=new DataView(new ArrayBuffer(22));
    e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,cs,true);e.setUint32(16,off,true);
    var all=parts.concat(central,[new Uint8Array(e.buffer)]),n=all.reduce(function(s,a){return s+a.length;},0),out=new Uint8Array(n),p=0;
    all.forEach(function(a){out.set(a,p);p+=a.length;});return out;
  }
  function read(u){
    var dv=new DataView(u.buffer,u.byteOffset,u.byteLength),eo=-1;
    for(var i=u.length-22;i>=Math.max(0,u.length-65558);i--){if(dv.getUint32(i,true)===0x06054b50){eo=i;break;}}
    if(eo<0)throw new Error('Das ist keine gültige Sicherungsdatei.');
    var n=dv.getUint16(eo+10,true),co=dv.getUint32(eo+16,true),dec=new TextDecoder(),out={};
    for(var k=0;k<n;k++){
      if(dv.getUint32(co,true)!==0x02014b50)throw new Error('Die Sicherung ist beschädigt.');
      var meth=dv.getUint16(co+10,true),cs=dv.getUint32(co+20,true),nl=dv.getUint16(co+28,true),el=dv.getUint16(co+30,true),cl=dv.getUint16(co+32,true),lo=dv.getUint32(co+42,true),name=dec.decode(u.subarray(co+46,co+46+nl));
      var ds=lo+30+dv.getUint16(lo+26,true)+dv.getUint16(lo+28,true);
      if(meth!==0)throw new Error('Das ist keine Fox-PDF-Sicherung.');
      out[name]=u.subarray(ds,ds+cs);co+=46+nl+el+cl;
    }
    return out;
  }
  return {make:make,read:read};
})();
function xmlEsc(s){return String(s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];}).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'');}
async function copyText(t){var P=plug('FoxPdf');try{if(P&&P.copy)await P.copy({text:t});else await navigator.clipboard.writeText(t);toast('Kopiert.');}catch(e){toast('Kopieren ging nicht.');}}
async function shareText(t,sub){var P=plug('FoxPdf');if(P&&P.shareText){await P.shareText({text:t,subject:sub||'',title:'Teilen'});return;}
  try{await navigator.share({text:t,title:sub||''});}catch(e){copyText(t);}}
// Seite der offenen PDF als JPEG (fuer QR-Codes)
async function pageJpeg(bytes,i,maxPx){var doc=await pdfjsLib.getDocument(pdfOpts({data:bytes.slice()})).promise;
  try{var pg=await doc.getPage(i+1),v=pg.getViewport({scale:1}),s=Math.min(3,(maxPx||2400)/Math.max(v.width,v.height)),vp=pg.getViewport({scale:s}),c=document.createElement('canvas');
    c.width=Math.round(vp.width);c.height=Math.round(vp.height);var x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);await pg.render({canvasContext:x,viewport:vp}).promise;
    var bl=await new Promise(function(r){c.toBlob(r,'image/jpeg',.92);});return {bytes:new Uint8Array(await bl.arrayBuffer()),canvas:c,n:doc.numPages};}
  finally{doc.destroy();}}

/* =====================================================================
   Sicherung (alles in eine Datei) und Wiederherstellen
   ===================================================================== */
var Backup=(function(){
  var KEYS=['fp_set','fp_recent','fp_sigs','fp_snips','fp_dirs','fp_deco','fp_opts','fp_rate','fp_belege','fp_me'];
  async function make(){
    var rec=load('fp_recent',[]),bel=load('fp_belege',[]),files=[],meta={app:'Fox PDF',v:1,t:Date.now(),ls:{}};
    KEYS.forEach(function(k){var v=localStorage.getItem(k);if(v!=null)meta.ls[k]=v;});
    for(var i=0;i<rec.length;i++){busyText('Datei '+(i+1)+' von '+rec.length+' …');var b=null;try{b=await dbGet(rec[i].id);}catch(e){}if(b)files.push({name:'dateien/'+rec[i].id+'.pdf',data:b});}
    for(var j=0;j<bel.length;j++){busyText('Beleg '+(j+1)+' von '+bel.length+' …');var c=null;try{c=await dbGet('beleg:'+bel[j].id);}catch(e){}if(c)files.push({name:'belege/'+bel[j].id+'.pdf',data:c});}
    files.unshift({name:'fox-pdf.json',data:new TextEncoder().encode(JSON.stringify(meta))});
    return {bytes:Zip.make(files),n:rec.length,b:bel.length};
  }
  async function save(){
    var rec=load('fp_recent',[]),bel=load('fp_belege',[]),mbs=rec.reduce(function(s,r){return s+(r.size||0);},0)+bel.reduce(function(s,b){return s+(b.s||0);},0);
    var c=await ask('Sicherung erstellen',rec.length+' Dateien, '+bel.length+' Belege, Mappen, Unterschriften und Einstellungen – etwa '+mb(mbs)+'.<br>Gespeicherte PDF-Passwörter sind aus Sicherheitsgründen nicht dabei.',
      [{t:'In Download speichern',v:'save',cls:'pri'},{t:'Teilen (z. B. Google Drive)',v:'share'}]);if(!c)return;
    busy(true,'Sicherung wird erstellt …');var r;try{r=await make();}catch(e){busy(false);toast('Sicherung fehlgeschlagen: '+errText(e).slice(0,120),6000);return;}busy(false);
    var nm='Fox PDF Sicherung '+isoDay()+'.zip';
    try{if(c==='save'){var s=await saveDownload(r.bytes,nm,{mime:'application/zip',folder:'Sicherung'});toast('Gespeichert unter '+s.folder+'. Tipp: zusätzlich auf Google Drive oder den PC kopieren.',7000);}
      else await shareFiles([{bytes:r.bytes,name:nm}],'application/zip');
      store('fp_bak',Date.now());}
    catch(e){toast('Speichern fehlgeschlagen: '+errText(e).slice(0,120),6000);}
  }
  async function restore(){
    var P=plug('FoxPdf'),u=null;
    try{if(P){var r=await P.pick({multiple:false,mime:'*/*'});if(!r.files||!r.files.length)return;busy(true,'Sicherung wird gelesen …');try{u=await readPath(r.files[0].path);}finally{busy(false);}}
      else{var fs=await fileInput('.zip,application/zip',false);if(!fs.length)return;u=new Uint8Array(await fs[0].arrayBuffer());}}
    catch(e){busy(false);toast(errText(e),5000);return;}
    var z;try{z=Zip.read(u);}catch(e){toast(errText(e),6000);return;}
    if(!z['fox-pdf.json']){toast('Das ist keine Fox-PDF-Sicherung.',5000);return;}
    var meta=JSON.parse(new TextDecoder().decode(z['fox-pdf.json'])),rec=JSON.parse(meta.ls.fp_recent||'[]'),bel=JSON.parse(meta.ls.fp_belege||'[]');
    var c=await ask('Sicherung einspielen?','Vom '+fdate(meta.t)+': '+rec.length+' Dateien und '+bel.length+' Belege.<br>Was jetzt schon in Fox PDF ist, bleibt erhalten – Doppeltes wird übersprungen.',[{t:'Einspielen',v:'go',cls:'pri'},{t:'Abbrechen',v:null}]);
    if(c!=='go')return;
    busy(true,'Sicherung wird eingespielt …');var addR=0,addB=0;
    try{
      var cur=load('fp_recent',[]),ids={};cur.forEach(function(x){ids[x.id]=1;});
      for(var i=0;i<rec.length;i++){var x=rec[i],d=z['dateien/'+x.id+'.pdf'];if(ids[x.id]||!d)continue;await dbPut(x.id,d.slice());cur.push(x);addR++;}
      cur.sort(function(a,b){return (b.time||0)-(a.time||0);});store('fp_recent',cur);
      var cb=load('fp_belege',[]),bids={};cb.forEach(function(x){bids[x.id]=1;});
      for(var j=0;j<bel.length;j++){var y=bel[j],e=z['belege/'+y.id+'.pdf'];if(bids[y.id]||!e)continue;await dbPut('beleg:'+y.id,e.slice());cb.push(y);addB++;}
      store('fp_belege',cb);
      ['fp_dirs','fp_sigs','fp_snips'].forEach(function(k){var a=load(k,[]),seen={};a.forEach(function(v){seen[JSON.stringify(v)]=1;});
        try{JSON.parse(meta.ls[k]||'[]').forEach(function(v){if(!seen[JSON.stringify(v)])a.push(v);});}catch(err){}store(k,a);});
      ['fp_me','fp_deco','fp_opts','fp_rate'].forEach(function(k){if(localStorage.getItem(k)==null&&meta.ls[k]!=null)localStorage.setItem(k,meta.ls[k]);});
    }catch(e){busy(false);toast('Einspielen fehlgeschlagen: '+errText(e).slice(0,120),6000);return;}
    busy(false);toast(addR+' Dateien und '+addB+' Belege zurückgeholt.',4000);setTimeout(function(){location.reload();},1600);
  }
  function sheet(){
    var t=load('fp_bak',0);
    openSheet('<h3>Sicherung</h3><p class="hint">Alle PDFs, Belege, Mappen, Unterschriften und Einstellungen in einer Datei – für ein neues Handy oder falls das Handy weg ist.'+(t?'<br>Zuletzt gesichert: <b>'+fdate(t)+'</b>':'<br><b>Noch nie gesichert.</b>')+'</p>'+
      '<button class="srow act" data-bk="save">'+ic('save')+'<span class="tx"><b>Jetzt sichern</b><small>In Download oder z. B. auf Google Drive</small></span></button>'+
      '<button class="srow act" data-bk="load">'+ic('open')+'<span class="tx"><b>Sicherung einspielen</b><small>„Fox PDF Sicherung … .zip“ auswählen</small></span></button>');
    $$('#sheet [data-bk]').forEach(function(b){b.addEventListener('click',function(){closeSheet();if(b.dataset.bk==='save')save();else restore();});});
  }
  return {sheet:sheet,_make:make,_restore:restore};
})();

/* =====================================================================
   Text mit Lage auf der Seite (fuer Schwaerzen, Fristen, Bezahlcode)
   ===================================================================== */
async function textMap(bytes,maxPages){
  var doc=await pdfjsLib.getDocument(pdfOpts({data:bytes.slice()})).promise,pages=[];
  try{for(var i=1;i<=Math.min(doc.numPages,maxPages||200);i++){
    var pg=await doc.getPage(i),vp=pg.getViewport({scale:1}),tc=await pg.getTextContent(),its=[];
    tc.items.forEach(function(it){if(!it.str||!it.transform)return;var t=it.transform,fs=Math.hypot(t[2],t[3])||10;its.push({s:it.str,x:t[4],y:t[5],w:it.width||fs*it.str.length*.5,fs:fs});});
    its.sort(function(a,b){return b.y-a.y||a.x-b.x;});
    var lines=[];
    its.forEach(function(it){var l=null;for(var k=lines.length-1;k>=0&&k>=lines.length-5;k--){if(Math.abs(lines[k].y-it.y)<Math.max(1.5,Math.min(lines[k].fs,it.fs)*.45)){l=lines[k];break;}}
      if(!l){l={y:it.y,fs:it.fs,its:[]};lines.push(l);}l.its.push(it);});
    lines.forEach(function(l){l.its.sort(function(a,b){return a.x-b.x;});var s='',map=[],last=null;
      l.its.forEach(function(it){if(last&&it.x-(last.x+last.w)>it.fs*.15&&!/\s$/.test(s)){s+=' ';map.push(null);}
        for(var c=0;c<it.s.length;c++){s+=it.s[c];map.push({it:it,o:c});}last=it;});
      l.s=s;l.map=map;});
    pages.push({vp:vp,lines:lines});pg.cleanup();}}
  finally{doc.destroy();}
  return pages;
}
// Rechteck (in Bildschirm-Punkten der Seite) fuer Zeichen a..b einer Zeile
function rectOf(page,line,a,b){
  var boxes=[];for(var k=a;k<b;k++){var m=line.map[k];if(!m)continue;var it=m.it,L=it.s.length||1,x1=it.x+it.w*m.o/L,x2=it.x+it.w*(m.o+1)/L;
    var r=page.vp.convertToViewportRectangle([x1,it.y-it.fs*.28,x2,it.y+it.fs*.92]);boxes.push([Math.min(r[0],r[2]),Math.min(r[1],r[3]),Math.max(r[0],r[2]),Math.max(r[1],r[3])]);}
  if(!boxes.length)return null;
  var r0=boxes.reduce(function(a,c){return [Math.min(a[0],c[0]),Math.min(a[1],c[1]),Math.max(a[2],c[2]),Math.max(a[3],c[3])];});
  return {x:r0[0]-2,y:r0[1]-1.5,w:r0[2]-r0[0]+4,h:r0[3]-r0[1]+3};
}

/* =====================================================================
   Sicher schwaerzen
   ===================================================================== */
var Redact=(function(){
  var KINDS=[
    ['iban','IBAN',function(s){return rx(s,/\b(?:DE|AT|CH|LU|NL|BE|FR|IT|ES|PL)\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b/g);}],
    ['bic','BIC',function(s){return /bic|swift/i.test(s)?rx(s,/\b[A-Z]{4}(?:DE|AT|CH|LU|NL|BE|FR|IT|ES|PL)[A-Z0-9]{2}(?:[A-Z0-9]{3})?\b/g):[];}],
    ['taxid','Steuer-ID',function(s){return /steuer|ident|id-?nr|st\.?-?id|tin\b/i.test(s)?rx(s,/\b\d{2} ?\d{3} ?\d{3} ?\d{3}\b/g):[];}],
    ['taxnr','Steuernummer',function(s){return rx(s,/\b\d{2,3}\/\d{3,4}\/\d{4,5}\b/g);}],
    ['sv','Sozialversicherungsnummer',function(s){return rx(s,/\b\d{2} ?\d{6} ?[A-Z] ?\d{3}\b/g);}],
    ['birth','Geburtsdatum',function(s){return /geb|geburt/i.test(s)?rx(s,/\b\d{1,2}\.\d{1,2}\.(?:19|20)?\d{2}\b/g):[];}],
    ['pers','Personalnummer',function(s){var o=[],re=/pers(?:onal)?[.\- ]*(?:nr|nummer)\.?:?\s*(\d[\d\- ]{1,14}\d)/gi,m;while((m=re.exec(s))){var k=m.index+m[0].lastIndexOf(m[1]);o.push([k,k+m[1].length,m[1]]);}return o;}],
    ['mail','E-Mail-Adresse',function(s){return rx(s,/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g);}],
    ['phone','Telefonnummer',function(s){return /tel|fon|handy|mobil|fax/i.test(s)?rx(s,/(?:\+49|\b0)[\d \/()-]{6,}\d/g):[];}]
  ];
  function rx(s,re){var o=[],m;re.lastIndex=0;while((m=re.exec(s))){o.push([m.index,m.index+m[0].length,m[0]]);if(m[0].length===0)re.lastIndex++;}return o;}
  function words(s,list){var o=[],low=s.toLowerCase();list.forEach(function(w){w=w.trim().toLowerCase();if(w.length<2)return;var k=low.indexOf(w);while(k>=0){o.push([k,k+w.length,s.slice(k,k+w.length)]);k=low.indexOf(w,k+w.length);}});return o;}
  function mask(v){v=String(v);return v.length<=4?'••••':v.slice(0,2)+'•••'+v.slice(-2);}
  function findAll(pages,own){
    var hits=[];
    pages.forEach(function(p,pi){p.lines.forEach(function(l){
      KINDS.forEach(function(k){k[2](l.s).forEach(function(m){var r=rectOf(p,l,m[0],m[1]);if(r)hits.push({k:k[0],p:pi,r:r,v:m[2]});});});
      if(own&&own.length)words(l.s,own).forEach(function(m){var r=rectOf(p,l,m[0],m[1]);if(r)hits.push({k:'own',p:pi,r:r,v:m[2]});});
    });});
    return hits;
  }
  async function start(){
    var d=Ed.doc();if(!d||!d.open){toast('Öffne zuerst eine PDF.');return;}
    busy(true,'Persönliche Daten werden gesucht …');var bytes,pages,cov=[];
    try{bytes=await Ed.bytesNow();pages=await textMap(bytes);cov=Ed.coverPages();}catch(e){busy(false);toast('Das ging nicht: '+errText(e).slice(0,120),5000);return;}
    busy(false);
    var me=window.Me?Me.get():{},own=[];
    sheet(bytes,pages,cov,me,own);
  }
  function sheet(bytes,pages,cov,me,own){
    var hits=findAll(pages,own),by={};hits.forEach(function(h){(by[h.k]=by[h.k]||[]).push(h);});
    var on=sheet.on||{},sugg=[];
    if(me.nachname)sugg.push([((me.vorname||'')+' '+me.nachname).trim(),'Mein Name']);
    if(me.strasse)sugg.push([me.strasse,'Meine Straße']);
    var noText=!pages.some(function(p){return p.lines.length;});
    var h='<h3>Sicher schwärzen</h3><p class="hint">'+(noText?'In dieser PDF steht kein lesbarer Text (Foto/Scan). Lass vorher „Text erkennen“ laufen – oder decke Stellen mit „Abdecken“ ab, sie werden hier sicher gemacht.':'Fox PDF hat diese persönlichen Daten gefunden. Wähle, was unkenntlich werden soll:')+'</p>';
    KINDS.concat([['own','Eigene Wörter']]).forEach(function(k){var l=by[k[0]];if(!l)return;if(on[k[0]]===undefined)on[k[0]]=true;
      var ex=l.slice(0,3).map(function(x){return mask(x.v);}).filter(function(v,i,a){return a.indexOf(v)===i;}).join(', ');
      h+='<label class="srow line"><div><b>'+esc(k[1])+' <small>('+l.length+'×)</small></b><br><small>'+esc(ex)+'</small></div><input type="checkbox" class="sw" data-rk="'+k[0]+'"'+(on[k[0]]?' checked':'')+'></label>';});
    if(!hits.length&&!noText)h+='<p class="hint" style="text-align:center">Keine IBAN, Steuer-ID, SV-Nummer o. Ä. gefunden.</p>';
    h+='<label class="fl"><span>Weitere Wörter schwärzen (mit Komma trennen)</span><input type="text" id="rdW" value="'+esc(own.join(', '))+'" placeholder="z. B. Name, Adresse, Kundennummer"></label>'+
      (sugg.length?'<div class="chips">'+sugg.map(function(s){return '<button class="chip" data-rs="'+esc(s[0])+'">+ '+esc(s[1])+'</button>';}).join('')+'</div>':'')+
      '<button class="btn wide" id="rdFind">'+ic('search')+'Wörter suchen</button>'+
      (cov.length?'<p class="hint">Deine Abdeckungen auf '+cov.length+(cov.length===1?' Seite':' Seiten')+' werden mit sicher gemacht.</p>':'')+
      '<p class="hint">Seiten mit Schwärzung werden zu Bildern – der Text darunter ist danach wirklich weg und lässt sich nicht mehr herauskopieren.</p>'+
      '<button class="btn pri wide" id="rdGo">'+ic('cover')+'Schwärzen</button>';
    openSheet(h);sheet.on=on;
    $$('#sheet [data-rk]').forEach(function(c){c.addEventListener('change',function(){on[c.dataset.rk]=c.checked;});});
    function words2(){return $('#rdW').value.split(',').map(function(x){return x.trim();}).filter(Boolean);}
    $$('#sheet [data-rs]').forEach(function(b){b.addEventListener('click',function(){var l=words2();if(l.indexOf(b.dataset.rs)<0)l.push(b.dataset.rs);$('#rdW').value=l.join(', ');});});
    $('#rdFind').addEventListener('click',function(){var w=words2();sheet(bytes,pages,cov,me,w);toast(w.length?'Gesucht – siehe „Eigene Wörter“.':'Bitte Wörter eingeben.');});
    $('#rdGo').addEventListener('click',async function(){var w=words2();var all=findAll(pages,w).filter(function(x){return x.k==='own'?on.own!==false:on[x.k];});
      if(!all.length&&!cov.length){toast('Nichts ausgewählt.');return;}closeSheet();await apply(bytes,pages,all,cov);});
  }
  async function apply(bytes,pages,hits,cov){
    var d=Ed.doc(),per={};hits.forEach(function(h){(per[h.p]=per[h.p]||[]).push(h.r);});cov.forEach(function(p){per[p]=per[p]||[];});
    var L=PDFLib;busy(true,'Wird geschwärzt …');
    try{
      var src=await L.PDFDocument.load(bytes,{ignoreEncryption:true}),out=await L.PDFDocument.create(),n=src.getPageCount();
      var js=await pdfjsLib.getDocument(pdfOpts({data:bytes.slice()})).promise;
      try{for(var i=0;i<n;i++){
        if(!per[i]){var cp=await out.copyPages(src,[i]);out.addPage(cp[0]);continue;}
        busyText('Seite '+(i+1)+' von '+n+' …');
        var pg=await js.getPage(i+1),v1=pg.getViewport({scale:1}),s=Math.min(2.6,2800/Math.max(v1.width,v1.height)),vp=pg.getViewport({scale:s}),c=document.createElement('canvas');
        c.width=Math.round(vp.width);c.height=Math.round(vp.height);var x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);
        await pg.render({canvasContext:x,viewport:vp,annotationMode:pdfjsLib.AnnotationMode.ENABLE_FORMS}).promise;pg.cleanup();
        x.fillStyle='#000';per[i].forEach(function(r){x.fillRect(r.x*s,r.y*s,r.w*s,r.h*s);});
        var bl=await new Promise(function(r){c.toBlob(r,'image/jpeg',.9);}),im=await out.embedJpg(new Uint8Array(await bl.arrayBuffer())),np=out.addPage([v1.width,v1.height]);
        np.drawImage(im,{x:0,y:0,width:v1.width,height:v1.height});c.width=c.height=1;}}
      finally{js.destroy();}
      try{out.setProducer('Fox PDF');}catch(e){}
      var ob=await out.save();busy(false);
      var nm=safeFile(baseName(d.name))+' (geschwärzt).pdf',id=await remember(ob,{name:nm,uri:'',canWrite:false});
      await Ed.open({bytes:ob,name:nm,recentId:id});
      toast(hits.length+(hits.length===1?' Stelle':' Stellen')+' auf '+Object.keys(per).length+(Object.keys(per).length===1?' Seite':' Seiten')+' sicher geschwärzt. Das Original bleibt unverändert.',6500);
    }catch(e){busy(false);toast('Schwärzen fehlgeschlagen: '+errText(e).slice(0,120),6000);}
  }
  return {start:start,_find:findAll};
})();

/* =====================================================================
   Fristen und Termine erkennen
   ===================================================================== */
var Dates=(function(){
  var MON={januar:1,jan:1,februar:2,feb:2,'märz':3,maerz:3,mrz:3,april:4,apr:4,mai:5,juni:6,jun:6,juli:7,jul:7,august:8,aug:8,september:9,sep:9,sept:9,oktober:10,okt:10,november:11,nov:11,dezember:12,dez:12};
  var KW=[[/zahlbar|fällig|faellig|zu zahlen|überweis|ueberweis|zahlungsziel|zahlung bis|abbuchung|lastschrift|bezahlen bis/i,'Zahlung fällig'],
    [/kündig|kuendig/i,'Kündigungsfrist'],[/einspruch|widerspruch|klage/i,'Einspruchsfrist'],[/gültig bis|gueltig bis|läuft .*ab|ablauf|verfällt|endet am/i,'Läuft ab'],
    [/termin|vorstellen|erscheinen|uhr\b/i,'Termin'],[/abgabe|einreich|vorleg|nachreich|zurücksend|rücksend|melden bis|bis spätestens|spätestens|frist|bis zum/i,'Frist']];
  function pad(x){return (x<10?'0':'')+x;}
  function dates(s){
    var out=[],m,re=/\b(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4}|\d{2})?(?!\d)/g;
    while((m=re.exec(s))){var d=+m[1],mo=+m[2],y=m[3]?+m[3]:0;if(y&&y<100)y+=2000;out.push({d:d,m:mo,y:y,i:m.index});}
    var re2=/\b(\d{1,2})\.\s?(januar|februar|märz|maerz|april|mai|juni|juli|august|september|oktober|november|dezember|jan|feb|mrz|apr|jun|jul|aug|sept?|okt|nov|dez)\.?\s*(\d{4})?/gi;
    while((m=re2.exec(s))){out.push({d:+m[1],m:MON[m[2].toLowerCase()],y:m[3]?+m[3]:0,i:m.index});}
    return out;
  }
  function valid(o){var now=new Date(),y=o.y||now.getFullYear(),dt=new Date(y,o.m-1,o.d);if(dt.getMonth()!==o.m-1||dt.getDate()!==o.d)return null;
    if(!o.y&&dt<new Date(now.getFullYear(),now.getMonth(),now.getDate()))dt=new Date(y+1,o.m-1,o.d);return dt;}
  function find(texts){
    var today=new Date();today.setHours(0,0,0,0);var res=[],seen={};
    texts.forEach(function(t,pi){t.split(/\n/).forEach(function(line){
      var kw=null;for(var k=0;k<KW.length;k++){if(KW[k][0].test(line)){kw=KW[k][1];break;}}if(!kw)return;
      dates(line).forEach(function(o){var dt=valid(o);if(!dt)return;var days=Math.round((dt-today)/864e5);if(days<0||days>730)return;
        var iso=dt.getFullYear()+'-'+pad(dt.getMonth()+1)+'-'+pad(dt.getDate()),key=iso+kw;if(seen[key])return;seen[key]=1;
        res.push({iso:iso,dt:dt,days:days,t:kw,ctx:line.trim().slice(0,140),p:pi});});});});
    return res.sort(function(a,b){return a.dt-b.dt;});
  }
  function when(d){return d===0?'heute':d===1?'morgen':'in '+d+' Tagen';}
  var WD=['So','Mo','Di','Mi','Do','Fr','Sa'];
  async function textsOf(n,ocr){var t=[];for(var i=0;i<n;i++){try{t.push(await Ed.pageText(i,!ocr));}catch(e){t.push('');}}return t;}
  async function sheet(){
    var d=Ed.doc();if(!d||!d.open){toast('Öffne zuerst eine PDF.');return;}
    busy(true,'Fristen werden gesucht …');var l=[];try{l=find(await textsOf(Math.min(d.pages,20),true));}finally{busy(false);}
    draw(l,d);
  }
  function draw(l,d){
    openSheet('<h3>Fristen &amp; Termine</h3>'+(l.length?'<p class="hint">In „'+esc(d.name)+'“ gefunden – tippe auf „Kalender“, um eine Erinnerung einzutragen.</p><div class="list">'+
      l.map(function(x,i){return '<div class="srow line dl"><div><b>'+WD[x.dt.getDay()]+', '+deDay(x.iso)+' · '+esc(x.t)+'</b><br><small>'+when(x.days)+' · Seite '+(x.p+1)+'</small><small class="ctx">„'+esc(x.ctx)+'“</small></div><button class="btn sm" data-dl="'+i+'">'+ic('cal')+'Kalender</button></div>';}).join('')+'</div>':
      '<p class="hint">Keine Frist und kein Termin in der Zukunft gefunden.</p>')+
      '<p class="lbl">Eigenen Termin eintragen</p><div class="row" style="flex-wrap:nowrap"><input type="date" id="dlD" style="flex:1" value="'+isoDay()+'"><input type="text" id="dlT" style="flex:1.4" placeholder="z. B. Kündigung" maxlength="60"></div>'+
      '<button class="btn wide" id="dlOwn">'+ic('cal')+'In Kalender eintragen</button>');
    $$('#sheet [data-dl]').forEach(function(b){b.addEventListener('click',function(){var x=l[+b.dataset.dl];add(x.t+' – '+baseName(d.name),x.iso,'„'+x.ctx+'“\nAus: '+d.name+' (Seite '+(x.p+1)+')');});});
    $('#dlOwn').addEventListener('click',function(){var dd=$('#dlD').value;if(!dd)return;add(($('#dlT').value.trim()||'Frist')+' – '+baseName(d.name),dd,'Aus: '+d.name);});
  }
  async function add(title,iso,desc){
    var P=plug('FoxPdf');
    if(P&&P.calendarAdd){try{await P.calendarAdd({title:title,date:iso,desc:desc});}catch(e){toast(errText(e),5000);}return;}
    var d2=iso.replace(/-/g,''),n=new Date(iso+'T12:00:00');n.setDate(n.getDate()+1);var e2=n.getFullYear()+pad(n.getMonth()+1)+pad(n.getDate());
    var ics='BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Fox PDF//DE\r\nBEGIN:VEVENT\r\nUID:'+uid()+'@foxpdf\r\nDTSTAMP:'+new Date().toISOString().replace(/[-:]/g,'').slice(0,15)+'Z\r\nDTSTART;VALUE=DATE:'+d2+'\r\nDTEND;VALUE=DATE:'+e2+'\r\nSUMMARY:'+title.replace(/[,;]/g,' ')+'\r\nDESCRIPTION:'+desc.replace(/\n/g,'\\n').replace(/[,;]/g,' ')+'\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
    webDownload(new TextEncoder().encode(ics),'Termin.ics','text/calendar');
  }
  // Beim Oeffnen: kurzer Hinweis, wenn eine Frist drinsteht
  var tok=0;
  async function scan(){
    var my=++tok,d=Ed.doc();if(!d||!d.open)return;await sleep(1200);if(my!==tok)return;
    var l=[];try{l=find(await textsOf(Math.min(d.pages,5),false));}catch(e){}
    if(my!==tok||!l.length||!Ed.doc()||!Ed.doc().open)return;var x=l[0];pill(x,l);
  }
  function pill(x,l){
    var ed=$('#ed'),p=$('#dlpill');if(!p){p=document.createElement('div');p.id='dlpill';var w=$('#wrap');ed.insertBefore(p,w);}
    p.hidden=false;p.innerHTML='<button class="dlp" id="dlpGo">'+ic('cal')+'<span><b>'+esc(x.t)+': '+deDay(x.iso)+'</b> · '+when(x.days)+(l.length>1?' · +'+(l.length-1)+' weitere':'')+'</span></button><button class="ib" id="dlpX" aria-label="Ausblenden">'+ic('x')+'</button>';
    $('#dlpGo').onclick=function(){draw(l,Ed.doc());};$('#dlpX').onclick=function(){p.hidden=true;try{Ed.posFloats();}catch(e){}};
    try{Ed.posFloats();}catch(e){}
  }
  function hide(){tok++;var p=$('#dlpill');if(p){p.hidden=true;try{Ed.posFloats();}catch(e){}}}
  return {sheet:sheet,scan:scan,hide:hide,_find:find};
})();

/* =====================================================================
   Bezahlcode (GiroCode) und Ueberweisungsdaten
   ===================================================================== */
var Pay=(function(){
  function epc(raw){
    var l=String(raw).split(/\r?\n/);
    if(l[0]==='BCD'&&l.length>=7)return {name:l[5]||'',iban:(l[6]||'').replace(/\s/g,''),bic:l[4]||'',amount:l[7]&&/^EUR/.test(l[7])?cents(l[7].slice(3)):null,ref:l[9]||'',text:l[10]||'',qr:true};
    var m=String(raw).match(/^bank:\/\/singlepayment(?:sepa)?\?(.*)$/i);
    if(m){var q={};m[1].split('&').forEach(function(kv){var p=kv.split('=');try{q[p[0].toLowerCase()]=decodeURIComponent((p[1]||'').replace(/\+/g,' '));}catch(e){}});
      return {name:q.name||'',iban:(q.iban||'').replace(/\s/g,''),bic:q.bic||'',amount:q.amount?cents(q.amount):null,ref:'',text:q.reason||'',qr:true};}
    return null;
  }
  function fromText(t){
    var s=t.replace(/[ \t]+/g,' '),o={name:'',iban:'',bic:'',amount:null,ref:'',text:'',qr:false};
    var m=s.match(/\b(DE\d{2}(?: ?\d{4}){4} ?\d{2})\b/);if(m)o.iban=m[1].replace(/\s/g,'');
    var b=s.match(/BIC:?\s*([A-Z]{4}DE[A-Z0-9]{2}(?:[A-Z0-9]{3})?)\b/);if(b)o.bic=b[1];
    var best=null;s.split('\n').forEach(function(l){if(!/(betrag|summe|gesamt|zu zahlen|rechnungsbetrag|endbetrag|total)/i.test(l)||/(netto|mwst|ust)/i.test(l))return;
      var a=l.match(/\d{1,3}(?:\.\d{3})*,\d{2}/g);if(a){var v=cents(a[a.length-1]);if(v&&(!best||v>best))best=v;}});o.amount=best;
    var r=s.match(/(?:rechnungs?-?\s?(?:nr|nummer)|rechnung\s+nr|kundennummer|kunden-?nr|verwendungszweck|aktenzeichen)\.?:?\s*([A-Za-z0-9][A-Za-z0-9\-\/]{2,24})/i);if(r)o.text=r[0].replace(/\s+/g,' ').trim();
    return o.iban?o:null;
  }
  function fmtIban(i){return i.replace(/(.{4})/g,'$1 ').trim();}
  async function start(){
    var d=Ed.doc();if(!d||!d.open){toast('Öffne zuerst eine PDF.');return;}
    busy(true,'Bezahlcode wird gesucht …');var info=null,P=plug('FoxPdf');
    try{var bytes=await Ed.bytesNow();
      for(var i=0;i<Math.min(d.pages,4)&&!info;i++){busyText('Seite '+(i+1)+' wird gelesen …');var j=await pageJpeg(bytes,i,2600),codes=[];
        if(P&&P.barcodes){try{codes=(await P.barcodes({path:await toNative(j.bytes,'qr.jpg')})).codes||[];}catch(e){}}
        else if(window.BarcodeDetector){try{codes=(await new BarcodeDetector({formats:['qr_code']}).detect(j.canvas)).map(function(c){return c.rawValue;});}catch(e){}}
        for(var k=0;k<codes.length&&!info;k++)info=epc(codes[k]);}
      if(!info){var t='';for(var q=0;q<Math.min(d.pages,4);q++)t+=(await Ed.pageText(q,true))+'\n';info=fromText(t);}
    }catch(e){busy(false);toast('Das ging nicht: '+errText(e).slice(0,120),5000);return;}
    busy(false);
    if(!info){toast('Kein Bezahlcode und keine IBAN in der PDF gefunden.',5000);return;}
    show(info);
  }
  function show(o){
    var rows=[['Empfänger',o.name],['IBAN',o.iban?fmtIban(o.iban):''],['BIC',o.bic],['Betrag',o.amount!=null?eur(o.amount):''],['Verwendungszweck',[o.ref,o.text].filter(Boolean).join(' ')]].filter(function(r){return r[1];});
    var all=rows.map(function(r){return r[0]+': '+r[1];}).join('\n');
    openSheet('<h3>Überweisung</h3><p class="hint">'+(o.qr?'Aus dem Bezahlcode (QR) der Rechnung gelesen.':'Aus dem Text der Rechnung gelesen – bitte genau prüfen.')+' Tippe auf ein Feld zum Kopieren und füge es in deiner Banking-App ein.</p><div class="list">'+
      rows.map(function(r,i){return '<button class="srow act" data-cp="'+i+'"><span class="tx"><small>'+esc(r[0])+'</small><b>'+esc(r[1])+'</b></span>'+ic('copy')+'</button>';}).join('')+'</div>'+
      '<button class="btn pri wide" id="pyAll">'+ic('copy')+'Alles kopieren</button><button class="btn wide" id="pySh">'+ic('share')+'Als Text teilen</button>'+
      '<p class="hint">Tipp: Viele Banking-Apps können den QR-Code auch direkt mit „Foto-Überweisung“ oder „Scan2Bank“ lesen.</p>');
    $$('#sheet [data-cp]').forEach(function(b){b.addEventListener('click',function(){var r=rows[+b.dataset.cp],v=r[0]==='IBAN'?o.iban:r[0]==='Betrag'?(o.amount/100).toFixed(2).replace('.',','):r[1];copyText(v);});});
    $('#pyAll').onclick=function(){copyText(all);};$('#pySh').onclick=function(){shareText(all,'Überweisung');};
  }
  return {start:start,_epc:epc,_text:fromText};
})();

/* =====================================================================
   Uebersetzen (auf dem Handy mit Google ML Kit)
   ===================================================================== */
var Trans=(function(){
  var LANGS=[['de','Deutsch'],['en','Englisch'],['tr','Türkisch'],['pl','Polnisch'],['ru','Russisch'],['uk','Ukrainisch'],['it','Italienisch'],['ro','Rumänisch'],['hr','Kroatisch'],['el','Griechisch'],['es','Spanisch'],['fr','Französisch'],['ar','Arabisch']];
  var NAME={};LANGS.forEach(function(l){NAME[l[0]]=l[1];});NAME.nl='Niederländisch';NAME.pt='Portugiesisch';NAME.cs='Tschechisch';NAME.hu='Ungarisch';NAME.bg='Bulgarisch';NAME.sr='Serbisch';NAME.sq='Albanisch';NAME.vi='Vietnamesisch';NAME.zh='Chinesisch';NAME.ja='Japanisch';
  var el=null,R=null,lis=false;
  function start(){
    var d=Ed.doc();if(!d||!d.open){toast('Öffne zuerst eine PDF.');return;}
    var P=plug('FoxPdf');if(!P||!P.translate){toast('Übersetzen geht nur in der App auf dem Handy.');return;}
    var to=load('fp_trto','de'),pg='cur';
    function draw(){openSheet('<h3>Übersetzen</h3><p class="hint">Läuft auf dem Handy. Beim ersten Mal wird das Sprachpaket geladen (einmalig ca. 30 MB, dafür WLAN nutzen).</p>'+
      '<div class="fl"><span>Übersetzen nach</span><div class="chips">'+LANGS.map(function(l){return '<button class="chip" data-tl="'+l[0]+'" aria-pressed="'+(to===l[0])+'">'+l[1]+'</button>';}).join('')+'</div></div>'+
      '<div class="fl"><span>Welche Seiten?</span><div class="chips"><button class="chip" data-tp="cur" aria-pressed="'+(pg==='cur')+'">Diese Seite ('+(Ed.curPage()+1)+')</button><button class="chip" data-tp="all" aria-pressed="'+(pg==='all')+'">Alle '+(d.pages>20?'(erste 20)':d.pages)+'</button></div></div>'+
      '<button class="btn pri wide" id="trGo">'+ic('trans')+'Übersetzen</button>');
      $$('#sheet [data-tl]').forEach(function(b){b.onclick=function(){to=b.dataset.tl;store('fp_trto',to);draw();};});
      $$('#sheet [data-tp]').forEach(function(b){b.onclick=function(){pg=b.dataset.tp;draw();};});
      $('#trGo').onclick=function(){closeSheet();run(to,pg==='cur'?[Ed.curPage()]:Array.apply(null,Array(Math.min(d.pages,20))).map(function(_,i){return i;}));};}
    draw();
  }
  async function run(to,pages){
    var P=plug('FoxPdf'),d=Ed.doc(),paras=[],idx=[];
    if(!lis){lis=true;try{P.addListener('tr',function(e){if(!e)return;if(e.stage==='download')busyText('Sprachpaket wird geladen (einmalig) …');else if(e.n)busyText('Übersetze … '+Math.round(100*e.i/e.n)+' %');});}catch(x){}}
    busy(true,'Text wird gelesen …');
    try{for(var k=0;k<pages.length;k++){var t=await Ed.pageText(pages[k]);t.split(/\n+/).forEach(function(p){p=p.trim();if(p){paras.push(p);idx.push(pages[k]);}});}
      if(!paras.length){busy(false);toast('Auf diesen Seiten steht kein lesbarer Text.');return;}
      busyText('Übersetze …');var r=await P.translate({texts:paras,to:to});
      busy(false);
      if(r.same){toast(r.from===to?'Die PDF ist schon auf '+(NAME[to]||to)+'.':'Die Sprache konnte nicht erkannt werden.',5000);return;}
      R={from:r.from,to:to,name:d.name,orig:paras,tr:r.texts||[],pg:idx,showOrig:false};show();
    }catch(e){busy(false);toast(errText(e).slice(0,160),7000);}
  }
  function ui(){if(el)return el;el=document.createElement('div');el.id='trv';el.className='ovl';el.hidden=true;document.body.appendChild(el);
    el.addEventListener('click',function(e){var b=e.target.closest('[data-tv]');if(!b)return;var a=b.dataset.tv;
      if(a==='x')close();else if(a==='orig'){R.showOrig=!R.showOrig;show();}else if(a==='copy')copyText(plain());else if(a==='share')shareText(plain(),baseName(R.name)+' ('+(NAME[R.to]||R.to)+')');else if(a==='pdf')asPdf();});return el;}
  function plain(){var s='',last=-1;R.tr.forEach(function(t,i){if(R.pg[i]!==last){s+=(s?'\n\n':'')+'— Seite '+(R.pg[i]+1)+' —\n';last=R.pg[i];}s+=t+'\n';});return s;}
  function show(){
    var h='<div class="cmphead"><button class="ib" data-tv="x" aria-label="Zurück">'+ic('back')+'</button><div class="nm"><b>Übersetzung</b><small>'+esc(NAME[R.from]||R.from)+' → '+esc(NAME[R.to]||R.to)+' · '+esc(R.name)+'</small></div></div>'+
      '<div class="trbar"><button class="chip" data-tv="orig" aria-pressed="'+R.showOrig+'">Original zeigen</button><button class="chip" data-tv="copy">'+ic('copy')+'Kopieren</button><button class="chip" data-tv="share">'+ic('share')+'Teilen</button>'+
      (/^(de|en|tr|pl|it|ro|hr|es|fr)$/.test(R.to)?'<button class="chip" data-tv="pdf">'+ic('save')+'Als PDF</button>':'')+'</div><div class="cmpbody trtxt" dir="'+(R.to==='ar'?'rtl':'ltr')+'">';
    var last=-1;R.tr.forEach(function(t,i){if(R.pg[i]!==last){h+='<p class="lbl">Seite '+(R.pg[i]+1)+'</p>';last=R.pg[i];}h+='<p>'+esc(t)+(R.showOrig?'<small>'+esc(R.orig[i])+'</small>':'')+'</p>';});
    h+='<p class="hint">Maschinell übersetzt – bei wichtigen Schreiben (Behörde, Vertrag) im Zweifel nachfragen.</p></div>';
    ui().innerHTML=h;el.hidden=false;
  }
  function close(){if(el){el.hidden=true;el.innerHTML='';}R=null;}
  async function asPdf(){
    busy(true,'PDF wird erstellt …');
    try{var by=await textPdf(baseName(R.name)+' – Übersetzung ('+(NAME[R.to]||R.to)+')',R.tr.map(function(t,i){return {t:t,p:R.pg[i]};}));busy(false);
      await deliverFiles([{bytes:by,name:safeFile(baseName(R.name))+' ('+(NAME[R.to]||R.to)+').pdf'}],'');}
    catch(e){busy(false);toast(errText(e).slice(0,120),5000);}
  }
  return {start:start,isOpen:function(){return !!(el&&!el.hidden);},close:close};
})();
// Einfache Text-PDF (A4, Absaetze, Seitenwechsel je Quellseite)
async function textPdf(title,paras){
  var L=PDFLib,d=await L.PDFDocument.create(),f=await d.embedFont(L.StandardFonts.Helvetica),fb=await d.embedFont(L.StandardFonts.HelveticaBold);
  var W=595,H=842,M=56,sz=11,lh=15.5,pg=null,y=0,last=-1;
  function np(){pg=d.addPage([W,H]);y=H-M;}
  function wrap(s,font,size,maxW){var out=[],cur='';winSafe(s).split(' ').forEach(function(w){var t=cur?cur+' '+w:w;if(font.widthOfTextAtSize(t,size)>maxW&&cur){out.push(cur);cur=w;}else cur=t;});if(cur)out.push(cur);return out;}
  np();wrap(title,fb,15,W-2*M).forEach(function(l){pg.drawText(l,{x:M,y:y-15,size:15,font:fb});y-=20;});y-=8;
  paras.forEach(function(p){
    if(p.p!==last){if(last>=0){y-=6;}if(y<M+40)np();pg.drawText(winSafe('Seite '+(p.p+1)),{x:M,y:y-10,size:9,font:fb,color:L.rgb(.5,.5,.5)});y-=20;last=p.p;}
    wrap(p.t,f,sz,W-2*M).forEach(function(l){if(y<M+lh)np();pg.drawText(l,{x:M,y:y-sz,size:sz,font:f});y-=lh;});y-=6;});
  try{d.setTitle(title);d.setProducer('Fox PDF');}catch(e){}
  return await d.save();
}

/* =====================================================================
   Meine Daten (fuer Formulare)
   ===================================================================== */
var Me=(function(){
  var F=[['vorname','Vorname'],['nachname','Nachname'],['geburt','Geburtsdatum','TT.MM.JJJJ'],['strasse','Straße und Hausnummer'],['plz','PLZ'],['ort','Ort'],['tel','Telefon'],['mail','E-Mail'],['iban','IBAN'],['firma','Arbeitgeber / Firma']];
  function get(){return load('fp_me',{});}
  function has(){var d=get();return F.some(function(f){return d[f[0]];});}
  function sheet(){
    var d=get();
    openSheet('<h3>Meine Daten</h3><p class="hint">Fox PDF trägt sie in Formulare ein („Ausfüllen“ › „Meine Daten einsetzen“). Sie bleiben nur auf diesem Handy.</p>'+
      F.map(function(f){return '<label class="fl"><span>'+f[1]+'</span><input type="'+(f[0]==='mail'?'email':f[0]==='tel'?'tel':'text')+'" data-me="'+f[0]+'" value="'+esc(d[f[0]]||'')+'"'+(f[2]?' placeholder="'+f[2]+'"':'')+(f[0]==='plz'?' inputmode="numeric" maxlength="5"':'')+'></label>';}).join('')+
      '<button class="btn pri wide" id="meOk">'+ic('check')+'Speichern</button>');
    $('#meOk').onclick=function(){var o={};$$('#sheet [data-me]').forEach(function(i){var v=i.value.trim();if(v)o[i.dataset.me]=v;});store('fp_me',o);closeSheet();toast('Gespeichert.');};
  }
  function valueFor(label){
    var d=get(),l=String(label||'').toLowerCase().replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').replace(/ß/g,'ss').replace(/[^a-z0-9]+/g,' ').trim(),full=((d.vorname||'')+' '+(d.nachname||'')).trim();
    var today=deDay(isoDay());
    if(/\bort\b.*\bdatum\b|ort und datum/.test(l))return d.ort?d.ort+', '+today:'';
    if(/^datum$|^date$|^heute$/.test(l))return today;
    if(/vorname|first ?name|given ?name|rufname/.test(l)&&!/nachname|familienname/.test(l))return d.vorname||'';
    if(/nachname|familienname|surname|last ?name|zuname/.test(l)&&!/vorname/.test(l))return d.nachname||'';
    if(/geburtsdatum|geb ?datum|geboren am|birth|^geb$|^dob$/.test(l))return d.geburt||'';
    if(/iban/.test(l))return d.iban||'';
    if(/e ?mail/.test(l))return d.mail||'';
    if(/telefon|^tel\b|phone|handy|mobil/.test(l))return d.tel||'';
    if(/plz|postleitzahl|zip|postcode/.test(l))return /\bort\b|wohnort|stadt/.test(l)?((d.plz||'')+' '+(d.ort||'')).trim():(d.plz||'');
    if(/strasse|street|hausnummer|anschrift|adresse/.test(l))return /plz|ort\b/.test(l)?[d.strasse,((d.plz||'')+' '+(d.ort||'')).trim()].filter(Boolean).join(', '):(d.strasse||'');
    if(/^ort$|wohnort|^stadt$|city|ortsname|^ort /.test(l))return d.ort||'';
    if(/arbeitgeber|firma|company|unternehmen/.test(l))return d.firma||'';
    if(/^name$|vollstaendiger name|name vorname|vor und nachname|vor und zuname|^ihr name|antragsteller|kontoinhaber|versicherte person|unterzeichner|^name des/.test(l))return full;
    if(/\bname\b/.test(l)&&!/firma|bank|kind|ehe|partner|vater|mutter|arzt|vermieter|empfaenger/.test(l))return full;
    return '';
  }
  function fillSheet(list){
    var n=0;$$('#sheet [data-f]').forEach(function(el){var f=list[+el.dataset.f];if(!f||f.type!=='text')return;if(el.value.trim())return;var v=valueFor(f.label)||valueFor(f.name.split('.').pop());if(v){el.value=v;el.classList.add('auto');n++;}});
    toast(n?n+(n===1?' Feld':' Felder')+' mit deinen Daten ausgefüllt – bitte prüfen und „Übernehmen“ tippen.':'Kein passendes leeres Feld gefunden.',5000);
  }
  return {get:get,has:has,sheet:sheet,fillSheet:fillSheet,_value:valueFor};
})();

/* =====================================================================
   Druckoptionen: Seitenauswahl, 2 oder 4 Seiten pro Blatt, Heft
   ===================================================================== */
var PrintX=(function(){
  var A4=[595.28,841.89];
  function sheet(n,cur){return new Promise(function(res){
    var O=load('fp_print',{pps:1,bk:false}),o={pg:'all',rng:'',pps:O.pps||1,bk:!!O.bk},done=false;
    function chip(attr,v,t,on){return '<button class="chip" '+attr+'="'+v+'" aria-pressed="'+on+'">'+t+'</button>';}
    function draw(){
      openSheet('<h3>Drucken</h3>'+
        '<div class="fl"><span>Welche Seiten?</span><div class="chips">'+chip('data-pp','all','Alle ('+n+')',o.pg==='all')+(cur>=0&&n>1?chip('data-pp','cur','Nur Seite '+(cur+1),o.pg==='cur'):'')+(n>1?chip('data-pp','rng','Auswahl',o.pg==='rng'):'')+'</div>'+
          (o.pg==='rng'?'<input type="text" id="prR" value="'+esc(o.rng)+'" placeholder="z. B. 1-3, 5">':'')+'</div>'+
        '<div class="fl"><span>Seiten pro Blatt</span><div class="chips">'+chip('data-ps','1','1',!o.bk&&o.pps===1)+chip('data-ps','2','2',!o.bk&&o.pps===2)+chip('data-ps','4','4',!o.bk&&o.pps===4)+chip('data-ps','bk','Als Heft',o.bk)+'</div></div>'+
        (o.bk?'<p class="hint">Heft: im Druckmenü <b>beidseitig</b> und <b>„an kurzer Kante wenden“</b> wählen, danach die Blätter in der Mitte falten.</p>':o.pps>1?'<p class="hint">Spart Papier – die Seiten werden entsprechend kleiner.</p>':'')+
        '<p class="hint">Anzahl, Farbe und Drucker wählst du gleich im Druckmenü von Android.</p>'+
        '<button class="btn pri wide" id="prGo">'+ic('print')+'Weiter zum Drucken</button>',function(){if(!done){done=true;res(null);}});
      $$('#sheet [data-pp]').forEach(function(b){b.onclick=function(){keep();o.pg=b.dataset.pp;draw();};});
      $$('#sheet [data-ps]').forEach(function(b){b.onclick=function(){keep();if(b.dataset.ps==='bk')o.bk=!o.bk;else{o.bk=false;o.pps=+b.dataset.ps;}draw();};});
      $('#prGo').onclick=function(){keep();var idx=[],i;
        if(o.pg==='cur')idx=[cur];else if(o.pg==='rng'){var r=Tools2._ranges(o.rng,n);if(!r){toast('Bitte Seiten wie „1-3, 5“ eingeben (1 bis '+n+').');return;}r.forEach(function(x){for(i=x[0];i<=x[1];i++)idx.push(i-1);});}
        else for(i=0;i<n;i++)idx.push(i);
        store('fp_print',{pps:o.pps,bk:o.bk});done=true;closeSheet();res({idx:idx,pps:o.pps,bk:o.bk,all:o.pg==='all'});};
    }
    function keep(){var r=$('#prR');if(r)o.rng=r.value;}
    draw();
  });}
  function box(p){var b=null;try{b=p.getCropBox();}catch(e){}return b&&b.width?b:p.getMediaBox();}
  function rot(p){return ((p.getRotation().angle%360)+360)%360;}
  async function build(bytes,idx,pps,bk){
    var L=PDFLib,src=await L.PDFDocument.load(bytes,{ignoreEncryption:true});try{src.getForm().flatten();}catch(e){}
    if(pps===1&&!bk){var o1=await L.PDFDocument.create(),cp=await o1.copyPages(src,idx);cp.forEach(function(p){o1.addPage(p);});return await o1.save();}
    var out=await L.PDFDocument.create(),pages=src.getPages(),emb={};
    async function place(pg,i,cell){
      if(i<0)return;var p=pages[i],b=box(p),r=rot(p);
      if(!emb[i])emb[i]=await out.embedPage(p,{left:b.x,bottom:b.y,right:b.x+b.width,top:b.y+b.height});
      var bw=b.width,bh=b.height,vw=r%180?bh:bw,vh=r%180?bw:bh,k=Math.min(cell.w/vw,cell.h/vh),dw=vw*k,dh=vh*k,ox=cell.x+(cell.w-dw)/2,oy=cell.y+(cell.h-dh)/2,x=ox,y=oy;
      if(r===90)y=oy+dh;else if(r===180){x=ox+dw;y=oy+dh;}else if(r===270)x=ox+dw;
      pg.drawPage(emb[i],{x:x,y:y,width:bw*k,height:bh*k,rotate:L.degrees(-r)});
    }
    var m=16,g=12,s,j;
    if(bk){var seq=idx.slice();while(seq.length%4)seq.push(-1);var N=seq.length;
      for(s=0;s<N/4;s++){var sides=[[seq[N-1-2*s],seq[2*s]],[seq[2*s+1],seq[N-2-2*s]]];
        for(j=0;j<2;j++){var W=A4[1],H=A4[0],pg=out.addPage([W,H]),cw=(W-2*m-g)/2;await place(pg,sides[j][0],{x:m,y:m,w:cw,h:H-2*m});await place(pg,sides[j][1],{x:m+cw+g,y:m,w:cw,h:H-2*m});}}
    }else if(pps===2){for(s=0;s<idx.length;s+=2){var W2=A4[1],H2=A4[0],p2=out.addPage([W2,H2]),c2=(W2-2*m-g)/2;await place(p2,idx[s],{x:m,y:m,w:c2,h:H2-2*m});await place(p2,s+1<idx.length?idx[s+1]:-1,{x:m+c2+g,y:m,w:c2,h:H2-2*m});}}
    else{for(s=0;s<idx.length;s+=4){var W4=A4[0],H4=A4[1],p4=out.addPage([W4,H4]),cw4=(W4-2*m-g)/2,ch4=(H4-2*m-g)/2;
        var cells=[{x:m,y:m+ch4+g},{x:m+cw4+g,y:m+ch4+g},{x:m,y:m},{x:m+cw4+g,y:m}];
        for(j=0;j<4;j++)await place(p4,s+j<idx.length?idx[s+j]:-1,{x:cells[j].x,y:cells[j].y,w:cw4,h:ch4});}}
    try{out.setProducer('Fox PDF');}catch(e){}
    return await out.save();
  }
  async function go(bytes,name,n,cur){
    var o=await sheet(n,cur);if(!o)return;
    if(o.all&&o.pps===1&&!o.bk){await printBytes(bytes,name,n);return;}
    busy(true,'Druck wird vorbereitet …');var b;try{b=await build(bytes,o.idx,o.pps,o.bk);}finally{busy(false);}
    var cnt=0;try{cnt=(await PDFLib.PDFDocument.load(b)).getPageCount();}catch(e){}
    await printBytes(b,name,cnt);
  }
  return {go:go,_build:build};
})();

/* =====================================================================
   Live-Kamera-Scanner: erkennt das Blatt und loest selbst aus
   ===================================================================== */
var Live=(function(){
  var el=null,cancelFn=null;
  function ok(){return !!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia)&&SET.liveCam!==false&&isNative();}
  function run(){return new Promise(async function(resolve){
    var stream=null;
    try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:3840},height:{ideal:2160}},audio:false});}
    catch(e){resolve(false);return;}
    var imgs=[],auto=SET.liveAuto!==false,hist=[],armed=true,lastShot=0,lost=0,shotQ=null,timer=null,finished=false,torch=false,track=stream.getVideoTracks()[0];
    el=document.createElement('div');el.id='live';
    el.innerHTML='<video playsinline muted autoplay></video><svg class="lvq"><polygon id="lvP" points=""/></svg><div class="lvflash" id="lvF"></div>'+
      '<div class="lvtop"><button class="ib" data-lv="x" aria-label="Abbrechen">'+ic('x')+'</button><span class="lvh" id="lvH">Halte das Handy über das Blatt</span>'+
      '<button class="chip" data-lv="auto" aria-pressed="'+auto+'">Auto</button><button class="ib" data-lv="torch" id="lvT" hidden aria-label="Licht">'+ic('light')+'</button></div>'+
      '<div class="lvbot"><button class="lvth" data-lv="done" aria-label="Fertig"><img id="lvI" alt=""><b id="lvN">0</b></button><button class="lvshot" data-lv="shot" aria-label="Aufnehmen"></button>'+
      '<button class="btn sm pri" data-lv="done" id="lvD">Fertig</button></div><button class="lvsys" data-lv="sys">Kamera-App benutzen</button>';
    document.body.appendChild(el);
    var v=el.querySelector('video');v.srcObject=stream;try{await v.play();}catch(e){}
    try{var caps=track.getCapabilities?track.getCapabilities():{};if(caps.torch)$('#lvT').hidden=false;}catch(e){}
    function finish(r){if(finished)return;finished=true;clearInterval(timer);try{stream.getTracks().forEach(function(t){t.stop();});}catch(e){}el.remove();el=null;cancelFn=null;resolve(r);}
    cancelFn=async function(){if(imgs.length){var c=await ask(imgs.length+(imgs.length===1?' Seite':' Seiten')+' aufgenommen','Was soll damit passieren?',[{t:'Weiter mit den Seiten',v:'ok',cls:'pri'},{t:'Verwerfen',v:'drop',cls:'bad'}]);if(c==='ok'){finish(imgs);return;}if(c!=='drop')return;}finish([]);};
    function hint(t){var h=$('#lvH');if(h)h.textContent=t;}
    function layout(){var W=el.clientWidth,H=el.clientHeight,vw=v.videoWidth||1,vh=v.videoHeight||1,k=Math.min(W/vw,H/vh);return {k:k,ox:(W-vw*k)/2,oy:(H-vh*k)/2,vw:vw,vh:vh};}
    function drawQ(q){var p=$('#lvP');if(!p)return;if(!q){p.setAttribute('points','');return;}var L=layout();p.setAttribute('points',q.map(function(c){return (L.ox+c[0]*L.vw*L.k)+','+(L.oy+c[1]*L.vh*L.k);}).join(' '));}
    function diffQ(a,b){var s=0;for(var i=0;i<4;i++)s+=Math.hypot(a[i][0]-b[i][0],a[i][1]-b[i][1]);return s/4;}
    async function shot(){
      if(!v.videoWidth)return;var c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0);
      var bl=await new Promise(function(r){c.toBlob(r,'image/jpeg',.92);});imgs.push({bytes:new Uint8Array(await bl.arrayBuffer()),type:'image/jpeg',name:'Scan '+(imgs.length+1)+'.jpg'});
      var t=document.createElement('canvas');t.width=96;t.height=Math.round(96*c.height/c.width);t.getContext('2d').drawImage(c,0,0,t.width,t.height);$('#lvI').src=t.toDataURL('image/jpeg',.6);
      $('#lvN').textContent=imgs.length;var f=$('#lvF');f.classList.remove('on');void f.offsetWidth;f.classList.add('on');try{navigator.vibrate&&navigator.vibrate(35);}catch(e){}
      lastShot=Date.now();armed=false;shotQ=hist.length?hist[hist.length-1]:null;hint('Aufgenommen ✓ – nächstes Blatt hinlegen oder „Fertig“');
    }
    var small=document.createElement('canvas');
    timer=setInterval(function(){
      if(!v.videoWidth||finished)return;var k=360/Math.max(v.videoWidth,v.videoHeight);small.width=Math.round(v.videoWidth*k);small.height=Math.round(v.videoHeight*k);
      small.getContext('2d').drawImage(v,0,0,small.width,small.height);var q=null;try{q=Scan._detect(small);}catch(e){}
      if(q&&Scan._isFull&&Scan._isFull(q))q=null;
      drawQ(q);
      if(!q){lost++;hist=[];if(lost>=2)armed=true;if(Date.now()-lastShot>2500)hint('Kein Blatt erkannt – dunkler Untergrund hilft');return;}
      lost=0;hist.push(q);if(hist.length>5)hist.shift();
      if(!armed&&shotQ&&diffQ(q,shotQ)>.09)armed=true;
      var stable=hist.length>=4&&hist.slice(-4).every(function(x){return diffQ(x,q)<.018;});
      if(Date.now()-lastShot>2500)hint(stable?'Blatt erkannt – ruhig halten':'Blatt erkannt');
      if(auto&&armed&&stable&&Date.now()-lastShot>2200)shot();
    },260);
    el.addEventListener('click',async function(e){var b=e.target.closest('[data-lv]');if(!b)return;var a=b.dataset.lv;
      if(a==='x')cancelFn();
      else if(a==='shot')shot();
      else if(a==='done'){if(!imgs.length){toast('Noch keine Seite aufgenommen.');return;}finish(imgs);}
      else if(a==='auto'){auto=!auto;SET.liveAuto=auto;saveSet();b.setAttribute('aria-pressed',auto);toast(auto?'Löst automatisch aus, sobald das Blatt ruhig liegt.':'Auslösen per Knopf.');}
      else if(a==='torch'){torch=!torch;try{await track.applyConstraints({advanced:[{torch:torch}]});b.classList.toggle('on',torch);}catch(x){}}
      else if(a==='sys'){finish(false);}
    });
  });}
  return {ok:ok,run:run,isOpen:function(){return !!el;},cancel:function(){if(cancelFn)cancelFn();}};
})();

/* =====================================================================
   Als Text oder Word-Datei speichern
   ===================================================================== */
var Export=(function(){
  var DOCX='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  async function texts(n){var out=[];for(var i=0;i<n;i++){busyText('Seite '+(i+1)+' von '+n+' …');out.push(await Ed.pageText(i));}return out;}
  function docx(pages){
    var run=function(t){return '<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr><w:t xml:space="preserve">'+xmlEsc(t)+'</w:t></w:r>';};
    var body=pages.map(function(t,i){return (i?'<w:p><w:r><w:br w:type="page"/></w:r></w:p>':'')+t.split('\n').map(function(l){return '<w:p>'+(l.trim()?run(l):'')+'</w:p>';}).join('');}).join('');
    var enc=new TextEncoder();
    return Zip.make([
      {name:'[Content_Types].xml',data:enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')},
      {name:'_rels/.rels',data:enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')},
      {name:'word/document.xml',data:enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+body+
        '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>')}]);
  }
  async function run(){
    var d=Ed.doc();if(!d||!d.open){toast('Öffne zuerst eine PDF.');return;}
    var c=await ask('Als Text speichern','Der Text aller '+d.pages+' Seiten – bei Scans wird er vorher erkannt. Bilder und genaues Layout kommen nicht mit.',[{t:'Word-Datei (.docx)',v:'docx',cls:'pri'},{t:'Textdatei (.txt)',v:'txt'},{t:'Text kopieren',v:'copy'}]);if(!c)return;
    busy(true,'Text wird gelesen …');var t;try{t=await texts(d.pages);}catch(e){busy(false);toast(errText(e).slice(0,120),5000);return;}busy(false);
    if(!t.some(function(x){return x.trim();})){toast('In der PDF steht kein lesbarer Text.');return;}
    var bn=safeFile(baseName(d.name));
    if(c==='copy'){copyText(t.join('\n\n'));return;}
    if(c==='txt'){await deliverFiles([{bytes:new TextEncoder().encode(t.map(function(x,i){return (t.length>1?'--- Seite '+(i+1)+' ---\n':'')+x;}).join('\n\n')+'\n'),name:bn+'.txt',mime:'text/plain'}],'');return;}
    await deliverFiles([{bytes:docx(t),name:bn+'.docx',mime:DOCX}],'');
  }
  return {run:run,_docx:docx};
})();

/* =====================================================================
   Steuer-Paket: Unterlagen aus Fox Lohn + Mappe „Steuer JAHR“ + Belege
   ===================================================================== */
var Tax=(function(){
  function dirOf(y){return 'Steuer '+y;}
  function kind(n){n=String(n).toLowerCase();return /lohnsteuerbesch/.test(n)?'lstb':/übersicht|uebersicht/.test(n)?'sum':/^\d{4}-\d{2}|abrechnung|entgelt/.test(n)?'slip':'doc';}
  async function importFrom(pdfs,year){
    var y=+year||new Date().getFullYear()-1,dir=dirOf(y),dl=load('fp_dirs',[]);if(dl.indexOf(dir)<0){dl.push(dir);store('fp_dirs',dl);}
    var P=plug('FoxPdf'),pw=(pdfs.filter(function(p){return p.pw;})[0]||{}).pw;
    if(pw&&SET.savePw&&P&&P.pwSave){try{await P.pwSave({pw:pw});}catch(e){}}
    busy(true,'Unterlagen werden abgelegt …');
    try{for(var i=0;i<pdfs.length;i++){var p=pdfs[i];
        RECENT.filter(function(r){return r.dir===dir&&r.name===p.name;}).forEach(function(r){dbDel(r.id);dbDel('txt:'+r.id);});
        RECENT=RECENT.filter(function(r){return !(r.dir===dir&&r.name===p.name);});
        var id=await remember(p.bytes,{name:p.name,uri:'',canWrite:false,pw:p.pw}),r=RECENT.filter(function(x){return x.id===id;})[0];if(r){r.dir=dir;r.tk=kind(p.name);}}
      saveRecent();}finally{busy(false);}
    Bel.setYear(y);go('belege');
    var c=await ask('Steuer-Unterlagen '+y+' sind da',pdfs.length+(pdfs.length===1?' Datei':' Dateien')+' aus Fox Lohn liegen jetzt in der Mappe „'+esc(dir)+'“. Zusammen mit deinen Belegen wird daraus ein Steuer-Paket für den Steuerberater.',[{t:'Steuer-Paket erstellen',v:'go',cls:'pri'},{t:'Später',v:null}]);
    if(c==='go')paket(y);
  }
  async function paket(y){
    y=+y;var dir=dirOf(y),docs=RECENT.filter(function(r){return r.dir===dir;}),bel=Bel._list().filter(function(b){return +String(b.d).slice(0,4)===y;}),sumB=bel.reduce(function(s,b){return s+(b.a||0);},0);
    var g={lstb:[],sum:[],slip:[],doc:[]};docs.forEach(function(r){g[r.tk||kind(r.name)].push(r);});g.slip.sort(function(a,b){return a.name<b.name?-1:1;});
    var o={lstb:true,sum:true,slip:false,doc:true,bel:true},done=false;
    var parts=[['lstb','Lohnsteuerbescheinigung',g.lstb.length],['sum','Jahresübersicht aus Fox Lohn',g.sum.length],['doc','Weitere Unterlagen aus „'+dir+'“',g.doc.length],['slip','Alle Lohnabrechnungen',g.slip.length],['bel','Belege'+(bel.length?' ('+bel.length+' · '+eur(sumB)+')':''),bel.length]];
    return new Promise(function(res){
      openSheet('<h3>Steuer-Paket '+y+'</h3><p class="hint">Eine PDF mit Inhaltsverzeichnis für den Steuerberater.</p>'+
        parts.filter(function(p){return p[2];}).map(function(p){return '<label class="srow line"><div><b>'+esc(p[1])+'</b><br><small>'+(p[0]==='bel'?'Mit Übersicht nach Kategorie':p[2]+(p[2]===1?' Datei':' Dateien'))+'</small></div><input type="checkbox" class="sw" data-tx="'+p[0]+'"'+(o[p[0]]?' checked':'')+'></label>';}).join('')+
        (!g.lstb.length?'<p class="hint">Die Lohnsteuerbescheinigung fehlt noch – in <b>Fox Lohn</b>: Steuerberater-Paket für '+y+' › <b>„An Fox PDF“</b>.</p>':'')+
        '<p class="hint">Weitere Unterlagen (Versicherungen, Nebenkosten, Spenden …) einfach unter Dateien in die Mappe „'+esc(dir)+'“ legen – sie kommen automatisch mit.</p>'+
        '<button class="btn pri wide" id="txGo">'+ic('save')+'Paket erstellen</button>',function(){if(!done){done=true;res();}});
      $$('#sheet [data-tx]').forEach(function(c){c.onchange=function(){o[c.dataset.tx]=c.checked;};});
      $('#txGo').onclick=async function(){done=true;closeSheet();await build(y,g,bel,o);res();};
    });
  }
  async function build(y,g,bel,o){
    var L=PDFLib,out=await L.PDFDocument.create(),toc=[],skipped=[];
    busy(true,'Steuer-Paket wird erstellt …');
    try{
      async function addDoc(title,bytes){var src=await L.PDFDocument.load(bytes,{ignoreEncryption:true});var start=out.getPageCount(),cp=await out.copyPages(src,src.getPageIndices());cp.forEach(function(p){out.addPage(p);});toc.push({t:title,p:start,n:cp.length});}
      var order=[['lstb',g.lstb],['sum',g.sum],['doc',g.doc],['slip',g.slip]];
      for(var k=0;k<order.length;k++){if(!o[order[k][0]])continue;var l=order[k][1];
        for(var i=0;i<l.length;i++){busyText('„'+l[i].name+'“ …');var b=null;try{b=await dbGet(l[i].id);}catch(e){}var plain=b?await plainQuiet(b):null;
          if(!plain){skipped.push(l[i].name);continue;}try{await addDoc(baseName(l[i].name),plain);}catch(e){skipped.push(l[i].name);}}}
      if(o.bel&&bel.length){busyText('Belege …');await addDoc('Belege '+y+' ('+bel.length+' · '+eur(bel.reduce(function(s,b){return s+(b.a||0);},0))+')',await Bel._build(y));}
      if(!toc.length){busy(false);toast('Nichts zum Einpacken ausgewählt.');return;}
      // Deckblatt mit Inhalt
      var f=await out.embedFont(L.StandardFonts.Helvetica),fb=await out.embedFont(L.StandardFonts.HelveticaBold),W=595,H=842,M=50,pg=out.insertPage(0,[W,H]),yy=H-M,acc=L.rgb(.91,.39,.05),gray=L.rgb(.42,.42,.42);
      pg.drawRectangle({x:M,y:yy-4,width:40,height:4,color:acc});yy-=40;
      pg.drawText(winSafe('Steuer-Paket '+y),{x:M,y:yy,size:26,font:fb});yy-=22;
      var me=window.Me?Me.get():{},who=((me.vorname||'')+' '+(me.nachname||'')).trim();
      pg.drawText(winSafe((who?who+' · ':'')+'erstellt am '+deDay(isoDay())+' mit Fox PDF'),{x:M,y:yy,size:10.5,font:f,color:gray});yy-=40;
      pg.drawText('Inhalt',{x:M,y:yy,size:14,font:fb});yy-=10;
      toc.forEach(function(t){yy-=20;if(yy<M+40)return;pg.drawText(fitText(f,t.t,11,W-2*M-90),{x:M,y:yy,size:11,font:f});var s=winSafe('Seite '+(t.p+2));pg.drawText(s,{x:W-M-f.widthOfTextAtSize(s,11),y:yy,size:11,font:f,color:gray});
        pg.drawLine({start:{x:M,y:yy-6},end:{x:W-M,y:yy-6},thickness:.5,color:L.rgb(.88,.88,.88)});});
      if(skipped.length){yy-=30;pg.drawText(fitText(f,'Nicht enthalten (Passwort fehlt oder Datei defekt): '+skipped.join(', '),9.5,W-2*M),{x:M,y:yy,size:9.5,font:f,color:L.rgb(.75,.2,.15)});}
      try{out.setTitle('Steuer-Paket '+y);out.setProducer('Fox PDF');}catch(e){}
      var bytes=await out.save();busy(false);
      if(skipped.length)toast(skipped.length+' Datei(en) konnten nicht eingepackt werden – siehe Deckblatt.',6000);
      await deliverFiles([{bytes:bytes,name:'Steuer-Paket '+y+'.pdf'}],'Steuer '+y);
    }catch(e){busy(false);toast('Steuer-Paket fehlgeschlagen: '+errText(e).slice(0,120),6000);}
  }
  return {importFrom:importFrom,paket:paket,_kind:kind};
})();

/* =====================================================================
   Belege-Erinnerung (einmal im Monat)
   ===================================================================== */
var Remind=(function(){
  function P(){var p=plug('FoxPdf');return p&&p.remind?p:null;}
  function row(){if(!P())return '';var r=SET.remind||{};
    return '<label class="srow line"><div><b>Monatliche Erinnerung</b><br><small>Am 1. jedes Monats um 18 Uhr: „Neue Quittungen?“</small></div><input type="checkbox" class="sw" id="swRem"'+(r.on?' checked':'')+'></label>';}
  function bind(){var s=$('#swRem');if(!s)return;s.onchange=async function(){SET.remind={on:s.checked,day:1};saveSet();
    try{var r=await P().remind({on:s.checked,day:1});toast(s.checked?(r.perm?'Erinnerung ist an – jeden Monat am 1.':'Bitte erlaube Fox PDF gleich die Benachrichtigungen, sonst kommt die Erinnerung nicht.'):'Erinnerung aus.',5000);}catch(e){toast(errText(e));}};}
  setTimeout(function(){var r=SET.remind;if(P()&&r&&r.on)P().remind({on:true,day:r.day||1,quiet:true}).catch(function(){});},4000);
  return {row:row,bind:bind};
})();

/* ---------- Verknuepfungen ---------- */
(function(){
  // Fristen-Hinweis nach dem Oeffnen
  var _open=Ed.open;
  Ed.open=async function(){Dates.hide();var r=await _open.apply(Ed,arguments);Dates.scan();return r;};
  var ob=window.foxBack;
  window.foxBack=function(){
    if(window.Lock&&Lock.isLocked())return false;
    if(Live.isOpen()){Live.cancel();return true;}
    if(!$('#busy').hidden)return true;
    if(sheetOpen()){closeSheet();return true;}
    if(Trans.isOpen()){Trans.close();return true;}
    return ob?ob():false;
  };
})();
document.addEventListener('click',async function(e){
  var b=e.target.closest('[data-act]');if(!b)return;
  switch(b.dataset.act){
    case 'backup':closeSheet();Backup.sheet();break;
    case 'me':closeSheet();Me.sheet();break;
    case 'tax-pack':Tax.paket(+b.dataset.y);break;
    case 't-redact':if(await openPicked())setTimeout(Redact.start,400);break;
    case 't-trans':if(await openPicked())setTimeout(Trans.start,400);break;
  }
});
