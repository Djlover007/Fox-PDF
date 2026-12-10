/* =====================================================================
   Fox PDF – Zusatzfunktionen
   Aufteilen, Seitenzahlen/Wasserzeichen, Suche in allen PDFs, Vergleich,
   Vorlesen, Belege-Mappe, Fingerabdruck-Sperre
   ===================================================================== */

/* ---------- kleine Hilfen ---------- */
var WIN_EXTRA='€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
// Nur Zeichen, die die Standardschrift im PDF kennt
function winSafe(s){return String(s==null?'':s).replace(/[\u2028\u2029\t\r\n]+/g,' ').split('').map(function(c){var k=c.charCodeAt(0);
  return (k>=32&&k<127)||(k>=160&&k<=255)||WIN_EXTRA.indexOf(c)>=0?c:(/[\u2000-\u200b\u202f]/.test(c)?' ':'?');}).join('');}
function eur(c){return c==null?'':(c/100).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2})+' €';}
function cents(s){s=String(s==null?'':s).replace(/[^\d,.\-]/g,'');if(!s)return null;
  if(s.indexOf(',')>=0)s=s.replace(/\./g,'').replace(',','.');else if((s.match(/\./g)||[]).length>1)s=s.replace(/\./g,'');
  var v=parseFloat(s);return isNaN(v)?null:Math.round(v*100);}
function isoDay(d){d=d||new Date();var p=function(x){return (x<10?'0':'')+x;};return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());}
function deDay(iso){var m=String(iso||'').match(/^(\d{4})-(\d{2})-(\d{2})/);return m?m[3]+'.'+m[2]+'.'+m[1]:'';}
function safeFile(n){return String(n||'Datei').replace(/[\\/:*?"<>|]+/g,'_').trim()||'Datei';}
// Sichtbarer Seitenrahmen einer pdf-lib-Seite (beruecksichtigt Drehung und CropBox)
function pageFrame(pg){var b=null;try{b=pg.getCropBox();}catch(e){}if(!b||!b.width)b=pg.getMediaBox();
  var r=((pg.getRotation().angle%360)+360)%360,x0=b.x,y0=b.y,w=b.width,h=b.height;
  if(r===90)return {W:h,H:w,M:[0,1,-1,0,w+x0,y0]};
  if(r===180)return {W:w,H:h,M:[-1,0,0,-1,w+x0,h+y0]};
  if(r===270)return {W:h,H:w,M:[0,-1,1,0,x0,h+y0]};
  return {W:w,H:h,M:[1,0,0,1,x0,y0]};}
function onFrame(pg,draw){var L=PDFLib,f=pageFrame(pg);pg.pushOperators(L.pushGraphicsState(),L.concatTransformationMatrix(f.M[0],f.M[1],f.M[2],f.M[3],f.M[4],f.M[5]));try{draw(f.W,f.H);}finally{pg.pushOperators(L.popGraphicsState());}}
function fitText(font,s,size,maxW){s=winSafe(s);if(font.widthOfTextAtSize(s,size)<=maxW)return s;while(s.length>1&&font.widthOfTextAtSize(s+'…',size)>maxW)s=s.slice(0,-1);return s+'…';}
async function unlockOrNull(f){try{busy(true,'Datei wird geprüft …');var u=await Ed.unlock(f.bytes,f.name,f.pw);return u.bytes;}catch(e){if(errText(e)!=='abgebrochen')toast('Datei kann nicht geöffnet werden: '+errText(e).slice(0,100),5000);return null;}finally{busy(false);}}
// Fertige Dateien: speichern, teilen oder oeffnen
async function deliverFiles(list,folder){
  var c=await ask(list.length+(list.length===1?' Datei fertig':' Dateien fertig'),list.slice(0,6).map(function(x){return esc(x.name);}).join('<br>')+(list.length>6?'<br>…':''),
    [{t:'In Download speichern',v:'save',cls:'pri'},{t:'Teilen',v:'share'}].concat(list.length===1&&!list[0].mime?[{t:'Öffnen',v:'open'}]:[]));
  try{
    if(c==='save'){busy(true,'Speichern …');var r=null;
      try{for(var i=0;i<list.length;i++){r=await saveDownload(list[i].bytes,list[i].name,{folder:list.length>1?folder:'',mime:list[i].mime||'application/pdf'});if(list.length<=3&&!list[i].mime)remember(list[i].bytes,{name:r.name||list[i].name,uri:r.uri||'',canWrite:false});}}finally{busy(false);}
      toast('Gespeichert unter '+(r&&r.folder?r.folder:'Download'),5000);}
    else if(c==='share')await shareFiles(list,list[0].mime);
    else if(c==='open'){var id=await remember(list[0].bytes,{name:list[0].name,uri:'',canWrite:false});await Ed.open({bytes:list[0].bytes,name:list[0].name,recentId:id});}
  }catch(e){busy(false);toast('Fehlgeschlagen: '+errText(e).slice(0,120),5000);}
}

/* =====================================================================
   Aufteilen, Seitenzahlen und Wasserzeichen
   ===================================================================== */
var Tools2=(function(){
  async function pickOne(){var fs=await pickPdfs(false);return fs[0]||null;}

  function parseRanges(s,n){
    var out=[],ok=true;String(s||'').replace(/\s*[-–]\s*/g,'-').split(/[,;\s]+/).forEach(function(p){if(!p)return;
      var m=p.match(/^(\d+)(?:-(\d+))?$/);if(!m){ok=false;return;}var a=+m[1],b=m[2]?+m[2]:a;if(a>b){var t=a;a=b;b=t;}
      if(a<1||b>n){ok=false;return;}out.push([a,b]);});
    return ok&&out.length?out:null;
  }
  function splitSheet(name,n){return new Promise(function(res){
    var done=false,h=Math.ceil(n/2);
    openSheet('<h3>PDF aufteilen</h3><p class="hint">„'+esc(name)+'“ hat '+n+' Seiten.</p>'+
      '<button class="srow act" data-sp="each">'+ic('pages')+'<span class="tx"><b>Jede Seite einzeln</b><small>'+n+' Dateien mit je einer Seite</small></span></button>'+
      (n>=4?'<button class="srow act" data-sp="half">'+ic('scissors')+'<span class="tx"><b>In zwei Hälften</b><small>Seiten 1–'+h+' und '+(h+1)+'–'+n+'</small></span></button>':'')+
      '<div class="srow"><b>Eigene Bereiche</b><small>Jeder Bereich wird eine eigene Datei, z. B. „1-3, 4, 5-'+n+'“</small>'+
      '<input type="text" id="spR" inputmode="text" autocomplete="off" placeholder="1-3, 4, 5-'+n+'"><button class="btn pri wide" id="spGo">'+ic('scissors')+'Aufteilen</button></div>',
      function(){if(!done){done=true;res(null);}});
    function fin(v){done=true;closeSheet();res(v);}
    $$('#sheet [data-sp]').forEach(function(b){b.addEventListener('click',function(){
      if(b.dataset.sp==='each'){var a=[];for(var i=1;i<=n;i++)a.push([i,i]);fin(a);}else fin([[1,h],[h+1,n]]);});});
    $('#spGo').addEventListener('click',function(){var r=parseRanges($('#spR').value,n);if(!r){toast('Bitte Seiten wie „1-3, 5“ eingeben (1 bis '+n+').');return;}fin(r);});
  });}
  async function split(f){
    if(!f)return;var plain=await unlockOrNull(f);if(!plain)return;
    try{var L=PDFLib,src=await L.PDFDocument.load(plain,{ignoreEncryption:true}),n=src.getPageCount();
      if(n<2){toast('Die PDF hat nur eine Seite – da gibt es nichts aufzuteilen.');return;}
      var how=await splitSheet(f.name,n);if(!how)return;
      busy(true,'Dateien werden erstellt …');var out=[],bn=safeFile(baseName(f.name));
      try{for(var k=0;k<how.length;k++){var r=how[k],idx=[];busyText('Datei '+(k+1)+' von '+how.length+' …');
          for(var i=r[0];i<=r[1];i++)idx.push(i-1);
          var d=await L.PDFDocument.create(),cp=await d.copyPages(src,idx);cp.forEach(function(p){d.addPage(p);});
          try{d.setTitle(bn);d.setProducer('Fox PDF');}catch(e){}
          out.push({bytes:await d.save(),name:bn+(r[0]===r[1]?' - Seite '+r[0]:' - Seiten '+r[0]+'-'+r[1])+'.pdf'});}}
      finally{busy(false);}
      await deliverFiles(out,bn);
    }catch(e){busy(false);toast('Aufteilen fehlgeschlagen: '+errText(e).slice(0,120),5000);}
  }

  var DECO=load('fp_deco',{num:true,pos:'bc',fmt:'von',skip:false,wm:false,wmt:'KOPIE',col:'grau'});
  function decoSheet(n){return new Promise(function(res){
    var o=Object.assign({},DECO),done=false;
    function chips(k,list){return '<div class="chips">'+list.map(function(c){return '<button class="chip" data-dk="'+k+'" data-dv="'+esc(c[0])+'" aria-pressed="'+(o[k]===c[0])+'">'+esc(c[1])+'</button>';}).join('')+'</div>';}
    function draw(){
      openSheet('<h3>Seitenzahlen &amp; Wasserzeichen</h3>'+
        '<label class="srow line"><div><b>Seitenzahlen</b><br><small>Auf allen '+n+' Seiten</small></div><input type="checkbox" class="sw" id="dNum"'+(o.num?' checked':'')+'></label>'+
        (o.num?'<div class="srow"><small>Wo?</small>'+chips('pos',[['bc','Unten Mitte'],['br','Unten rechts'],['tr','Oben rechts']])+'<small>Wie?</small>'+chips('fmt',[['von','Seite 1 von '+n],['n','1'],['dash','– 1 –']])+
          '<label class="row" style="justify-content:space-between"><small>Deckblatt ohne Zahl (Zählung ab Seite 2)</small><input type="checkbox" class="sw" id="dSkip"'+(o.skip?' checked':'')+'></label></div>':'')+
        '<label class="srow line"><div><b>Wasserzeichen</b><br><small>Großer Schriftzug quer über jede Seite</small></div><input type="checkbox" class="sw" id="dWm"'+(o.wm?' checked':'')+'></label>'+
        (o.wm?'<div class="srow">'+chips('wmt',[['KOPIE','KOPIE'],['ENTWURF','ENTWURF'],['VERTRAULICH','VERTRAULICH'],['MUSTER','MUSTER'],['ORIGINAL','ORIGINAL']])+
          '<input type="text" id="dWmT" maxlength="40" value="'+esc(o.wmt)+'" placeholder="Eigener Text"><small>Farbe</small>'+chips('col',[['grau','Grau'],['rot','Rot'],['blau','Blau']])+'</div>':'')+
        '<button class="btn pri wide" id="dGo">'+ic('check')+'Übernehmen</button>',function(){if(!done){done=true;res(null);}});
      $$('#sheet [data-dk]').forEach(function(b){b.addEventListener('click',function(){keep();o[b.dataset.dk]=b.dataset.dv;draw();});});
      ['dNum','dWm','dSkip'].forEach(function(id){var c=$('#'+id);if(c)c.addEventListener('change',function(){o[{dNum:'num',dWm:'wm',dSkip:'skip'}[id]]=c.checked;keep();draw();});});
      $('#dGo').addEventListener('click',function(){keep();if(!o.num&&!o.wm){toast('Bitte Seitenzahlen oder Wasserzeichen einschalten.');return;}if(o.wm&&!o.wmt.trim()){toast('Bitte einen Text für das Wasserzeichen eingeben.');return;}
        DECO=o;store('fp_deco',o);done=true;closeSheet();res(o);});
    }
    function keep(){var t=$('#dWmT');if(t)o.wmt=t.value;}
    draw();
  });}
  async function deco(plain,o){
    var L=PDFLib,doc=await L.PDFDocument.load(plain,{ignoreEncryption:true}),font=await doc.embedFont(L.StandardFonts.Helvetica),fb=await doc.embedFont(L.StandardFonts.HelveticaBold);
    var pages=doc.getPages(),n=pages.length,col={grau:L.rgb(.45,.45,.45),rot:L.rgb(.82,.12,.1),blau:L.rgb(.1,.3,.75)}[o.col]||L.rgb(.45,.45,.45);
    pages.forEach(function(pg,i){onFrame(pg,function(W,H){
      if(o.wm){var t=winSafe(o.wmt.trim().toUpperCase()),diag=Math.sqrt(W*W+H*H),ang=Math.atan2(H,W),size=Math.min(diag*.72/Math.max(1,fb.widthOfTextAtSize(t,1)),H*.22),
          tw=fb.widthOfTextAtSize(t,size),th=size*.72,cs=Math.cos(ang),sn=Math.sin(ang);
        pg.drawText(t,{x:W/2-(tw/2)*cs+(th/2)*sn,y:H/2-(tw/2)*sn-(th/2)*cs,size:size,font:fb,color:col,opacity:.17,rotate:L.degrees(ang*180/Math.PI)});}
      if(o.num&&!(o.skip&&i===0)){var k=o.skip?i:i+1,tot=o.skip?n-1:n,s=o.fmt==='von'?'Seite '+k+' von '+tot:o.fmt==='dash'?'– '+k+' –':String(k);
        var sz=Math.max(8,Math.min(11,W/55)),w=font.widthOfTextAtSize(s,sz),m=Math.max(18,Math.min(W,H)*.045);
        pg.drawText(s,{x:o.pos==='bc'?(W-w)/2:W-m-w,y:o.pos==='tr'?H-m-sz*.75:m,size:sz,font:font,color:L.rgb(.25,.25,.25)});}
    });});
    return await doc.save();
  }
  async function decoFile(f){
    if(!f)return;var plain=await unlockOrNull(f);if(!plain)return;
    try{var n=(await PDFLib.PDFDocument.load(plain,{ignoreEncryption:true})).getPageCount();
      var o=await decoSheet(n);if(!o)return;
      busy(true,'Seiten werden beschriftet …');var out;try{out=await deco(plain,o);}finally{busy(false);}
      var bits=[];if(o.num)bits.push('mit Seitenzahlen');if(o.wm)bits.push(o.wmt.trim().toUpperCase());
      await deliverFiles([{bytes:out,name:safeFile(baseName(f.name))+' ('+bits.join(', ')+').pdf'}],'');
    }catch(e){busy(false);toast('Das hat nicht geklappt: '+errText(e).slice(0,120),5000);}
  }
  async function current(){var d=Ed.doc();if(!d)return null;busy(true,'PDF wird erstellt …');try{return {bytes:await Ed.bytesNow(),name:d.name};}finally{busy(false);}}
  return {
    split:async function(){split(await pickOne());},
    splitCurrent:async function(){try{split(await current());}catch(e){toast(errText(e));}},
    deco:async function(){decoFile(await pickOne());},
    decoCurrent:async function(){try{decoFile(await current());}catch(e){toast(errText(e));}},
    _deco:deco,_ranges:parseRanges
  };
})();

/* =====================================================================
   Suche in allen PDFs (Dateiname und Text)
   ===================================================================== */
var Find=(function(){
  var tok=0,cache={};
  async function txt(r){
    var ck=r.id+'|'+r.size;if(cache[ck])return cache[ck];
    var t=null;try{t=await dbGetRaw('txt:'+r.id);}catch(e){}
    if(!t){var b=null;try{b=await dbGet(r.id);}catch(e){}
      if(b){var plain=await plainQuiet(b);if(plain&&await indexText(r.id,plain)){try{t=await dbGetRaw('txt:'+r.id);}catch(e){}}}}
    if(t)cache[ck]=t;return t;
  }
  function snip(s,k,n){s=s.replace(/\s+/g,' ');var a=Math.max(0,k-35),b=Math.min(s.length,k+n+55);
    return (a>0?'…':'')+esc(s.slice(a,k))+'<b class="hit">'+esc(s.slice(k,k+n))+'</b>'+esc(s.slice(k+n,b))+(b<s.length?'…':'');}
  async function run(q){
    var my=++tok;await sleep(350);if(my!==tok)return;var box=$('#fHits');if(!box)return;
    box.innerHTML='<p class="lbl">Im Text gefunden</p><p class="hint"><span class="spin"></span> Durchsuche '+RECENT.length+(RECENT.length===1?' Datei':' Dateien')+' …</p>';
    var nq=q.toLowerCase(),hits=[],locked=0,list=RECENT.slice();
    for(var i=0;i<list.length;i++){var r=list[i],t=await txt(r);if(my!==tok)return;if(!t){if(r.lock)locked++;continue;}
      var first=null,cnt=0;
      for(var p=0;p<t.pages.length;p++){var s=t.pages[p].replace(/\s+/g,' '),low=s.toLowerCase(),k=low.indexOf(nq);
        while(k>=0&&cnt<999){if(!first)first={p:p,k:k,s:s};cnt++;k=low.indexOf(nq,k+nq.length);}}
      if(first)hits.push({r:r,f:first,n:cnt});}
    box=$('#fHits');if(!box||my!==tok)return;
    box.innerHTML='<p class="lbl">Im Text gefunden</p>'+(hits.length?'<div class="list">'+hits.slice(0,50).map(function(h){
      return '<button class="frow" data-act="hit-open" data-id="'+h.r.id+'" data-q="'+esc(q)+'"><span class="th">'+(h.r.thumb?'<img src="'+h.r.thumb+'" alt="">':ic('doc'))+'</span>'+
        '<span class="tx"><b>'+esc(h.r.name)+'</b><small>Seite '+(h.f.p+1)+' · '+h.n+(h.n===1?' Treffer':' Treffer')+'</small><small class="snip">'+snip(h.f.s,h.f.k,nq.length)+'</small></span></button>';}).join('')+'</div>':
      '<p class="hint">In keiner PDF steht „'+esc(q)+'“ als Text.</p>')+
      (locked?'<p class="hint">'+locked+(locked===1?' geschützte Datei konnte':' geschützte Dateien konnten')+' nicht durchsucht werden – speichere ihr Passwort unter Einstellungen › Gespeicherte PDF-Passwörter.</p>':'');
  }
  return {run:run};
})();

/* =====================================================================
   Zwei PDFs vergleichen
   ===================================================================== */
var Cmp=(function(){
  var C=null,el=null;
  async function linesOf(bytes){
    var doc=await pdfjsLib.getDocument(pdfOpts({data:bytes.slice()})).promise,pages=[];
    for(var i=1;i<=Math.min(doc.numPages,60);i++){
      var pg=await doc.getPage(i),v=pg.getViewport({scale:1}),tc=await pg.getTextContent(),its=[];
      tc.items.forEach(function(it){if(!it.str||!it.str.trim()||!it.transform)return;var t=pdfjsLib.Util.transform(v.transform,it.transform),fs=Math.abs(t[3])||Math.hypot(t[2],t[3])||10;
        its.push({x:t[4],y:t[5],fs:fs,w:it.width||fs*it.str.length*.5,s:it.str});});
      its.sort(function(a,b){return a.y-b.y||a.x-b.x;});
      var lines=[];
      its.forEach(function(it){var l=null;for(var k=lines.length-1;k>=0&&k>=lines.length-5;k--){if(Math.abs(lines[k].y-it.y)<Math.max(2,Math.min(lines[k].fs,it.fs)*.45)){l=lines[k];break;}}
        if(!l){l={y:it.y,fs:it.fs,its:[]};lines.push(l);}l.its.push(it);});
      lines.forEach(function(l){l.its.sort(function(a,b){return a.x-b.x;});var s='',x1=1e9,x2=-1e9,top=1e9,bot=-1e9,last=null;
        l.its.forEach(function(it){if(last)s+=(it.x-(last.x+last.w)>it.fs*.2)?'  ':'';s+=it.s;last=it;x1=Math.min(x1,it.x);x2=Math.max(x2,it.x+it.w);top=Math.min(top,it.y-it.fs*.9);bot=Math.max(bot,it.y+it.fs*.3);});
        l.t=s.replace(/\s+/g,' ').trim();l.box={x:x1,y:top,w:x2-x1,h:bot-top};l.p=i-1;});
      pages.push({w:v.width,h:v.height,lines:lines.filter(function(l){return l.t;})});pg.cleanup();
    }
    var n=doc.numPages;doc.destroy();return {pages:pages,n:n};
  }
  function diff(A,B){
    var n=A.length,m=B.length,pre=0,suf=0,ops=[],i,j;
    while(pre<n&&pre<m&&A[pre]===B[pre])pre++;
    while(suf<n-pre&&suf<m-pre&&A[n-1-suf]===B[m-1-suf])suf++;
    var a=A.slice(pre,n-suf),b=B.slice(pre,m-suf),N=a.length,M=b.length;
    for(i=0;i<pre;i++)ops.push({t:'=',a:i,b:i});
    if(N*M>9e6){for(i=0;i<N;i++)ops.push({t:'-',a:pre+i});for(i=0;i<M;i++)ops.push({t:'+',b:pre+i});}
    else{var W=M+1,T=new Uint16Array((N+1)*W);
      for(i=N-1;i>=0;i--)for(j=M-1;j>=0;j--)T[i*W+j]=a[i]===b[j]?T[(i+1)*W+j+1]+1:Math.max(T[(i+1)*W+j],T[i*W+j+1]);
      i=0;j=0;while(i<N&&j<M){if(a[i]===b[j]){ops.push({t:'=',a:pre+i,b:pre+j});i++;j++;}else if(T[(i+1)*W+j]>=T[i*W+j+1]){ops.push({t:'-',a:pre+i});i++;}else{ops.push({t:'+',b:pre+j});j++;}}
      while(i<N){ops.push({t:'-',a:pre+i});i++;}while(j<M){ops.push({t:'+',b:pre+j});j++;}}
    for(i=0;i<suf;i++)ops.push({t:'=',a:n-suf+i,b:m-suf+i});
    return ops;
  }
  function key(s){return s.replace(/[-+]?\d[\d.,:\/]*-?/g,' ').replace(/[€%*]/g,' ').toLowerCase().replace(/\s+/g,' ').trim();}
  // Tausenderpunkte weglassen, damit „3120,00“ und „3.120,00“ als gleich gelten
  function norm(s){return s.replace(/(\d)\.(?=\d{3}(?!\d))/g,'$1').replace(/\s+/g,' ').trim();}
  function amounts(s){return (norm(s).match(/(?<![\d.,])-?\d+,\d{2}(?!\d)-?/g)||[]).map(function(x){var neg=/^-|-$/.test(x);return (neg?-1:1)*Math.round(parseFloat(x.replace(/^-|-$/g,'').replace(/\./g,'').replace(',','.'))*100);});}
  function rowsOf(ops,A,B){
    var out=[],i=0;
    while(i<ops.length){if(ops[i].t==='='){i++;continue;}
      var dels=[],adds=[];while(i<ops.length&&ops[i].t!=='='){(ops[i].t==='-'?dels:adds).push(ops[i]);i++;}
      var used={};
      dels.forEach(function(d,di){var la=A[d.a],ka=key(la.t),hit=-1;
        if(ka)for(var k=0;k<adds.length;k++){if(!used[k]&&key(B[adds[k].b].t)===ka){hit=k;break;}}
        if(hit<0&&dels.length===adds.length&&!used[di])hit=di;
        if(hit>=0){used[hit]=1;out.push({k:'chg',a:la,b:B[adds[hit].b]});}else out.push({k:'del',a:la});});
      adds.forEach(function(x,k){if(!used[k])out.push({k:'add',b:B[x.b]});});
    }
    return out;
  }
  function delta(r){var a=amounts(r.a.t),b=amounts(r.b.t);if(!a.length||a.length!==b.length)return null;
    for(var i=0;i<a.length;i++)if(a[i]!==b[i])return b[i]-a[i];return null;}
  function mark(s,other){ // Zahlen hervorheben, die sich unterscheiden
    var o=(other.match(/-?\d[\d.,]*-?/g)||[]).map(norm);var k=0;
    return esc(s).replace(/-?\d[\d.,]*-?/g,function(x){var same=o[k]===norm(x);k++;return same?x:'<b>'+x+'</b>';});
  }
  async function run(fa,fb){
    var pa=await unlockOrNull(fa);if(!pa)return;var pb=await unlockOrNull(fb);if(!pb)return;
    busy(true,'PDFs werden verglichen …');
    try{var A=await linesOf(pa),B=await linesOf(pb);
      var la=[],lb=[];A.pages.forEach(function(p){la=la.concat(p.lines);});B.pages.forEach(function(p){lb=lb.concat(p.lines);});
      if(!la.length&&!lb.length){busy(false);toast('Beide PDFs haben keinen lesbaren Text (Fotos/Scans). Lass vorher „Text erkennen“ laufen und speichere sie.',7000);return;}
      var ops=diff(la.map(function(l){return norm(l.t);}),lb.map(function(l){return norm(l.t);})),rows=rowsOf(ops,la,lb);
      C={a:{name:fa.name,bytes:pa,info:A},b:{name:fb.name,bytes:pb,info:B},rows:rows,view:'list',same:la.length===lb.length&&!rows.length};
    }catch(e){busy(false);toast('Vergleich fehlgeschlagen: '+errText(e).slice(0,120),5000);return;}
    busy(false);show();
  }
  function ui(){
    if(el)return el;el=document.createElement('div');el.id='cmp';el.hidden=true;document.body.appendChild(el);
    el.addEventListener('click',function(e){var b=e.target.closest('[data-cv],[data-cr],[data-cx]');if(!b)return;
      if(b.dataset.cx!=null){close();return;}
      if(b.dataset.cv){C.view=b.dataset.cv;draw();return;}
      if(b.dataset.cr!=null){var r=C.rows[+b.dataset.cr],side=r.b?'b':'a';C.view=side;C.focus=r[side];draw();}});
    return el;
  }
  function show(){ui().hidden=false;C.focus=null;draw();}
  function close(){if(el){el.hidden=true;el.innerHTML='';}C=null;}
  function head(){
    var n=C.rows.length;
    return '<div class="cmphead"><button class="ib" data-cx="1" aria-label="Zurück">'+ic('back')+'</button><div class="nm"><b>Vergleich</b><small><span class="ca">A</span> '+esc(C.a.name)+'<br><span class="cb">B</span> '+esc(C.b.name)+'</small></div></div>'+
      '<div class="seg"><button data-cv="list" aria-pressed="'+(C.view==='list')+'">Unterschiede'+(n?' ('+n+')':'')+'</button><button data-cv="a" aria-pressed="'+(C.view==='a')+'">Datei A</button><button data-cv="b" aria-pressed="'+(C.view==='b')+'">Datei B</button></div>';
  }
  function draw(){
    var h=head();
    if(C.view==='list'){
      h+='<div class="cmpbody">';
      if(!C.rows.length)h+='<div class="empty">'+ic('check')+'<b>Kein Unterschied im Text</b><span>Beide PDFs enthalten denselben Text. Bilder, Farben und Unterschriften werden nicht verglichen.</span></div>';
      else{
        var chg=C.rows.filter(function(r){return r.k==='chg';}).length,del=C.rows.filter(function(r){return r.k==='del';}).length,add=C.rows.filter(function(r){return r.k==='add';}).length;
        h+='<p class="hint">'+[chg?chg+' geändert':'',del?del+' nur in A':'',add?add+' nur in B':''].filter(Boolean).join(' · ')+' – tippe auf eine Zeile, um sie in der PDF zu sehen.</p><div class="list">';
        h+=C.rows.map(function(r,i){
          if(r.k==='chg'){var d=delta(r);return '<button class="crow chg" data-cr="'+i+'"><span class="ca">A</span><span class="t">'+mark(r.a.t,r.b.t)+'</span><span class="cb">B</span><span class="t">'+mark(r.b.t,r.a.t)+'</span>'+
            (d!=null?'<span class="dl '+(d>0?'up':'down')+'">'+(d>0?'+':'−')+eur(Math.abs(d))+'</span>':'')+'<small>Seite '+(r.b.p+1)+'</small></button>';}
          if(r.k==='del')return '<button class="crow del" data-cr="'+i+'"><span class="ca">A</span><span class="t">'+esc(r.a.t)+'</span><small>Nur in A · Seite '+(r.a.p+1)+'</small></button>';
          return '<button class="crow add" data-cr="'+i+'"><span class="cb">B</span><span class="t">'+esc(r.b.t)+'</span><small>Nur in B · Seite '+(r.b.p+1)+'</small></button>';
        }).join('')+'</div>';
      }
      h+='</div>';el.innerHTML=h;return;
    }
    var side=C.view,F=C[side];
    h+='<div class="cmpbody pages" id="cmpP"><p class="hint" style="color:#ddd">'+(side==='a'?'Rot markiert: in B anders oder weggefallen':'Grün markiert: anders als in A oder neu')+'</p></div>';el.innerHTML=h;
    renderPages(side,F);
  }
  async function renderPages(side,F){
    var box=$('#cmpP');if(!box)return;var my=C,focusEl=null;
    var marks={};C.rows.forEach(function(r){var l=r[side];if(l){(marks[l.p]=marks[l.p]||[]).push({l:l,k:r.k});}});
    var doc=await pdfjsLib.getDocument(pdfOpts({data:F.bytes.slice()})).promise;
    try{for(var i=0;i<F.info.pages.length;i++){if(C!==my||C.view!==side)return;
      var pg=await doc.getPage(i+1),v1=pg.getViewport({scale:1}),cw=Math.min(box.clientWidth-16,900),s=cw/v1.width,dpr=Math.min(2,window.devicePixelRatio||1),vp=pg.getViewport({scale:s*dpr});
      var wrap=document.createElement('div');wrap.className='cpg';wrap.style.width=cw+'px';wrap.style.height=Math.round(v1.height*s)+'px';
      var c=document.createElement('canvas');c.width=Math.round(vp.width);c.height=Math.round(vp.height);c.style.width='100%';c.style.height='100%';wrap.appendChild(c);
      (marks[i]||[]).forEach(function(m){var d=document.createElement('i');d.className='hl '+(side==='a'?'ha':'hb');var b=m.l.box;
        d.style.left=(b.x*s-3)+'px';d.style.top=(b.y*s-2)+'px';d.style.width=(b.w*s+6)+'px';d.style.height=(b.h*s+4)+'px';wrap.appendChild(d);if(C.focus===m.l){d.classList.add('fx');focusEl=d;}});
      box.appendChild(wrap);
      var x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);await pg.render({canvasContext:x,viewport:vp}).promise;pg.cleanup();
      if(focusEl){focusEl.scrollIntoView({block:'center'});focusEl=null;}
    }}finally{doc.destroy();}
  }
  async function pickTwo(){
    var fs=await pickPdfs(true);if(!fs.length)return;
    if(fs.length===1){toast('Jetzt die zweite PDF wählen.');var f2=await pickPdfs(false);if(!f2.length)return;fs.push(f2[0]);}
    await run(fs[0],fs[1]);
  }
  async function withCurrent(){
    var d=Ed.doc();if(!d)return;busy(true,'PDF wird vorbereitet …');var a;try{a={bytes:await Ed.bytesNow(),name:d.name};}finally{busy(false);}
    toast('Wähle die PDF, mit der verglichen werden soll.');var fs=await pickPdfs(false);if(!fs.length)return;await run(a,fs[0]);
  }
  return {run:run,pick:pickTwo,withCurrent:withCurrent,isOpen:function(){return !!(el&&!el.hidden);},close:close,_diff:diff,_rows:rowsOf};
})();

/* =====================================================================
   Vorlesen
   ===================================================================== */
var Reader=(function(){
  var R={on:false,paused:false,wait:false,page:0,ch:[],ci:0,tok:0,cur:'',rate:load('fp_rate',1)},bar=null,lis=false,RATES=[.8,1,1.2,1.5];
  function P(){var p=plug('FoxPdf');return p&&p.ttsSpeak?p:null;}
  function el(){if(bar)return bar;bar=document.createElement('div');bar.id='rd';bar.className='rdbar';bar.hidden=true;
    var ed=$('#ed'),bot=ed.querySelector('.edbot');ed.insertBefore(bar,bot);
    bar.addEventListener('click',function(e){var b=e.target.closest('[data-rd]');if(!b)return;var a=b.dataset.rd;
      if(a==='pp'){if(R.paused){R.paused=false;draw();say();}else{R.paused=true;hush();draw();}}
      else if(a==='x')stop();
      else if(a==='rate'){var k=RATES.indexOf(R.rate);R.rate=RATES[(k+1)%RATES.length];store('fp_rate',R.rate);draw();if(!R.paused&&!R.wait){hush();say();}}
      else if(a==='prev'||a==='next'){var n=pages(),np=R.page+(a==='next'?1:-1);if(np<0||np>=n)return;hush();R.page=np;R.paused=false;load2();}});
    try{new MutationObserver(function(){if(ed.hidden&&R.on)stop();}).observe(ed,{attributes:true,attributeFilter:['hidden']});}catch(e){}
    return bar;}
  function pages(){var d=Ed.doc();return d?d.pages:0;}
  function draw(){var b=el();b.hidden=!R.on;if(!R.on){try{Ed.posFloats();}catch(e){}return;}
    b.innerHTML='<button class="ib pp" data-rd="pp" aria-label="'+(R.paused?'Weiter':'Pause')+'">'+ic(R.paused?'play':'pause')+'</button>'+
      '<span class="rdt"><b>'+(R.paused?'Pausiert':'Vorlesen')+'</b><small>Seite '+(R.page+1)+' von '+pages()+(R.wait?' · Text wird gelesen …':'')+'</small></span>'+
      '<button class="ib" data-rd="prev" aria-label="Seite zurück"'+(R.page<=0?' disabled':'')+'>'+ic('left')+'</button>'+
      '<button class="ib" data-rd="next" aria-label="Nächste Seite"'+(R.page>=pages()-1?' disabled':'')+'>'+ic('right')+'</button>'+
      '<button class="chip" data-rd="rate" aria-label="Tempo">'+String(R.rate).replace('.',',')+'×</button>'+
      '<button class="ib" data-rd="x" aria-label="Vorlesen beenden">'+ic('x')+'</button>';try{Ed.posFloats();}catch(e){}}
  function chunks(t){
    var parts=t.replace(/[ \t]+/g,' ').split(/(?<=[.!?:;])\s+|\n+/),out=[],cur='';
    parts.forEach(function(p){p=p.trim();if(!p)return;if(cur&&(cur+' '+p).length>380){out.push(cur);cur=p;}else cur=cur?cur+' '+p:p;while(cur.length>900){out.push(cur.slice(0,900));cur=cur.slice(900);}});
    if(cur)out.push(cur);return out;
  }
  function hush(){var p=P();if(p){try{p.ttsStop();}catch(e){}}else if(window.speechSynthesis){try{speechSynthesis.cancel();}catch(e){}}}
  function speak(text,id){
    var p=P();
    if(p){if(!lis){lis=true;try{p.addListener('tts',function(e){if(!e)return;if(e.ev==='done')done(e.id);else if(e.ev==='error'){if(!e.id){toast(e.msg||'Sprachausgabe nicht verfügbar',5000);stop();}else done(e.id);}});}catch(x){}}
      p.ttsSpeak({text:text,id:id,rate:R.rate,flush:true}).catch(function(e){toast('Vorlesen geht nicht: '+errText(e),5000);stop();});return;}
    if(!window.speechSynthesis){toast('Vorlesen geht hier nicht.');stop();return;}
    try{speechSynthesis.cancel();var u=new SpeechSynthesisUtterance(text);u.lang='de-DE';u.rate=R.rate;u.onend=function(){done(id);};u.onerror=function(){done(id);};speechSynthesis.speak(u);}catch(e){stop();}
  }
  function say(){if(!R.on||R.paused||R.wait||!R.ch.length)return;R.cur='r'+R.tok+'_'+R.ci;speak(R.ch[R.ci],R.cur);}
  function done(id){if(!R.on||id!==R.cur||R.paused)return;R.ci++;if(R.ci<R.ch.length)say();else next();}
  function next(){if(R.page+1>=pages()){stop();toast('Fertig vorgelesen.');return;}R.page++;load2();}
  async function load2(){
    var my=++R.tok;R.wait=true;R.ch=[];R.ci=0;draw();try{Ed.goPage(R.page);}catch(e){}
    var t='';try{t=await Ed.pageText(R.page);}catch(e){}
    if(my!==R.tok||!R.on)return;R.wait=false;R.ch=chunks(t);draw();
    if(!R.ch.length){toast('Seite '+(R.page+1)+' hat keinen lesbaren Text.');next();return;}
    say();
  }
  function start(p){var d=Ed.doc();if(!d||!d.open){toast('Öffne zuerst eine PDF.');return;}R.on=true;R.paused=false;R.page=Math.max(0,Math.min(p||0,d.pages-1));load2();}
  function stop(){R.on=false;R.tok++;R.wait=false;hush();if(bar)draw();}
  return {start:start,stop:stop,_chunks:chunks,state:function(){return R;}};
})();

/* =====================================================================
   Belege-Mappe (fuer die Steuererklaerung)
   ===================================================================== */
var Bel=(function(){
  var KAT=[['beruf','Beruf & Arbeit'],['fahrt','Fahrten'],['handwerk','Handwerker'],['haushalt','Haushaltsnahe Dienste'],['gesund','Gesundheit'],['spende','Spenden'],['vers','Versicherungen'],['firma','Kleinunternehmen'],['sonst','Sonstiges']];
  var list=load('fp_belege',[]),Y=new Date().getFullYear();
  function save(){store('fp_belege',list);}
  function kat(k){for(var i=0;i<KAT.length;i++)if(KAT[i][0]===k)return KAT[i][1];return 'Sonstiges';}
  function ofYear(y){return list.filter(function(b){return +String(b.d).slice(0,4)===y;}).sort(function(a,b){return a.d<b.d?1:a.d>b.d?-1:0;});}
  function sum(l){return l.reduce(function(s,b){return s+(b.a||0);},0);}
  function foot(){var n=RECENT.filter(function(r){return r.dir==='Steuer '+Y;}).length;
    return '<button class="btn wide" data-act="tax-pack" data-y="'+Y+'">'+ic('receipt')+'Steuer-Paket '+Y+'</button><p class="hint">'+(n?n+(n===1?' Unterlage':' Unterlagen')+' in der Mappe „Steuer '+Y+'“ – kommen mit ins Paket.':'Lohnsteuerbescheinigung aus Fox Lohn: dort Steuerberater-Paket › „An Fox PDF“.')+'</p>'+(window.Remind?Remind.row():'');}
  function html(){
    var years=list.map(function(b){return +String(b.d).slice(0,4);}).concat([new Date().getFullYear(),Y]).filter(function(x,i,a){return x&&a.indexOf(x)===i;}).sort(function(a,b){return b-a;});
    var items=ofYear(Y),tot=sum(items),h='<div class="view"><h2>Belege</h2><p class="hint">Quittungen und Rechnungen fürs Jahr sammeln – am Ende eine PDF für den Steuerberater.</p>'+
      '<button class="btn pri big wide" data-act="bel-add">'+ic('cam')+'Beleg hinzufügen</button>'+
      (years.length>1?'<div class="chips">'+years.map(function(y){return '<button class="chip" data-act="bel-y" data-v="'+y+'" aria-pressed="'+(y===Y)+'">'+y+'</button>';}).join('')+'</div>':'');
    if(!items.length)return h+'<div class="empty">'+ic('receipt')+'<b>Noch keine Belege für '+Y+'</b><span>Fotografiere Kassenzettel, Handwerkerrechnungen, Spendenquittungen oder Arztrechnungen – Fox PDF schneidet sie zu und liest Datum und Betrag mit.</span></div>'+foot()+'</div>';
    var byK={};items.forEach(function(b){var k=b.k||'sonst';byK[k]=byK[k]||{n:0,a:0};byK[k].n++;byK[k].a+=b.a||0;});
    var max=Math.max.apply(null,Object.keys(byK).map(function(k){return byK[k].a;}).concat([1]));
    h+='<div class="box"><div class="row" style="justify-content:space-between"><span><small class="hint">'+items.length+(items.length===1?' Beleg':' Belege')+' '+Y+'</small><br><b class="big">'+eur(tot)+'</b></span>'+
      '<button class="btn sm" data-act="bel-export">'+ic('share')+'Belege-PDF</button></div>'+
      KAT.filter(function(k){return byK[k[0]];}).map(function(k){var v=byK[k[0]];return '<div class="kbar"><span>'+esc(k[1])+' <small>('+v.n+')</small></span><b>'+eur(v.a)+'</b><i style="width:'+Math.max(3,Math.round(v.a*100/max))+'%"></i></div>';}).join('')+'</div>';
    h+='<div class="list">'+items.map(function(b){return '<button class="frow" data-act="bel-open" data-id="'+b.id+'"><span class="th">'+(b.th?'<img src="'+b.th+'" alt="">':ic('receipt'))+'</span>'+
      '<span class="tx"><b>'+esc(b.t||'Beleg')+'</b><small>'+deDay(b.d)+' · '+esc(kat(b.k))+'</small></span><span class="amt">'+(b.a!=null?eur(b.a):'–')+'</span></button>';}).join('')+'</div>'+foot()+'</div>';
    return h;
  }
  // Datum, Betrag und Namen aus erkanntem Text raten
  function guess(lines){
    var g={d:'',a:null,t:''},now=new Date();
    for(var i=0;i<lines.length&&!g.d;i++){var m=lines[i].match(/(\d{1,2})[.\/](\d{1,2})[.\/](\d{2,4})/);if(m){var y=+m[3];if(y<100)y+=2000;var d=new Date(y,+m[2]-1,+m[1]);
      if(d.getDate()===+m[1]&&y>2000&&d<=new Date(now.getTime()+864e5))g.d=isoDay(d);}}
    var best=null;
    lines.forEach(function(l){var am=l.match(/\d{1,3}(?:\.\d{3})*,\d{2}|\d+\.\d{2}(?!\d)/g);if(!am)return;var v=cents(am[am.length-1].indexOf(',')<0?am[am.length-1].replace('.',','):am[am.length-1]);if(v==null||v<=0||v>10000000)return;
      var sc=/(summe|gesamt|total|zu zahlen|endbetrag|betrag|bar|ec[- ]?karte|kartenzahlung|rechnungsbetrag|brutto)/i.test(l)?2:0;if(/(mwst|ust|netto|steuer|rückgeld|gegeben)/i.test(l))sc-=2;
      if(!best||sc>best.s||(sc===best.s&&v>best.v))best={s:sc,v:v};});
    if(best)g.a=best.v;
    for(var k=0;k<Math.min(lines.length,6);k++){var t=lines[k].trim();if(t.length>=3&&/[a-zäöüß]{3}/i.test(t)&&(t.match(/\d/g)||[]).length<t.length/3&&!/(rechnung|quittung|beleg|kassenbon|bon|datum|uhr)/i.test(t)){g.t=t.slice(0,60);break;}}
    return g;
  }
  async function linesFromImage(bytes){var P=plug('FoxPdf');if(!P||!P.ocr)return [];try{var r=await P.ocr({path:await toNative(bytes,'beleg.jpg')});return (r.lines||[]).sort(function(a,b){return a.y-b.y||a.x-b.x;}).map(function(l){return l.t;});}catch(e){return [];}}
  async function linesFromPdf(bytes){try{var doc=await pdfjsLib.getDocument(pdfOpts({data:bytes.slice()})).promise,pg=await doc.getPage(1),tc=await pg.getTextContent(),out=[],cur='',lastY=null;
      tc.items.forEach(function(it){if(!it.str)return;var y=it.transform?Math.round(it.transform[5]):0;if(lastY!==null&&Math.abs(y-lastY)>2){out.push(cur);cur='';}cur+=(cur?' ':'')+it.str;lastY=y;});if(cur)out.push(cur);doc.destroy();return out;}catch(e){return [];}}
  async function imagesToPdf(imgs){var L=PDFLib,d=await L.PDFDocument.create();
    for(var i=0;i<imgs.length;i++){var im=await d.embedJpg(imgs[i].bytes),w=595,h=Math.round(595*im.height/im.width),pg=d.addPage([w,h]);pg.drawImage(im,{x:0,y:0,width:w,height:h});}
    try{d.setProducer('Fox PDF');}catch(e){}return await d.save();}
  function form(b,isNew){return new Promise(function(res){
    var done=false,k=b.k||'sonst';
    openSheet('<h3>'+(isNew?'Beleg speichern':'Beleg ändern')+'</h3>'+(isNew&&(b.a!=null||b.d)?'<p class="hint">Datum und Betrag wurden aus dem Beleg gelesen – bitte kurz prüfen.</p>':'')+
      '<label class="fl"><span>Was ist es?</span><input type="text" id="bT" maxlength="80" value="'+esc(b.t||'')+'" placeholder="z. B. Arbeitsschuhe, Malerrechnung, Spende"></label>'+
      '<div class="row" style="flex-wrap:nowrap"><label class="fl" style="flex:1"><span>Datum</span><input type="date" id="bD" value="'+esc(b.d||isoDay())+'"></label>'+
      '<label class="fl" style="flex:1"><span>Betrag in €</span><input type="text" id="bA" inputmode="decimal" value="'+(b.a!=null?(b.a/100).toFixed(2).replace('.',','):'')+'" placeholder="0,00"></label></div>'+
      '<div class="fl"><span>Kategorie</span><div class="chips">'+KAT.map(function(x){return '<button class="chip" data-bk="'+x[0]+'" aria-pressed="'+(k===x[0])+'">'+esc(x[1])+'</button>';}).join('')+'</div></div>'+
      '<label class="fl"><span>Notiz (optional)</span><input type="text" id="bN" maxlength="120" value="'+esc(b.n||'')+'"></label>'+
      '<button class="btn pri wide" id="bOk">'+ic('check')+'Speichern</button>',function(){if(!done){done=true;res(null);}});
    $$('#sheet [data-bk]').forEach(function(c){c.addEventListener('click',function(){k=c.dataset.bk;$$('#sheet [data-bk]').forEach(function(x){x.setAttribute('aria-pressed',x===c);});});});
    $('#bOk').addEventListener('click',function(){var d=$('#bD').value;if(!/^\d{4}-\d{2}-\d{2}$/.test(d)){toast('Bitte ein Datum wählen.');return;}
      var a=$('#bA').value.trim(),ac=a?cents(a):null;if(a&&ac==null){toast('Betrag bitte wie 12,50 eingeben.');return;}
      done=true;closeSheet();res(Object.assign({},b,{t:$('#bT').value.trim()||'Beleg',d:d,a:ac,k:k,n:$('#bN').value.trim()}));});
  });}
  async function add(){
    var c=await ask('Beleg hinzufügen','Quittung, Rechnung oder Spendenbescheinigung.',[{t:'Foto aufnehmen',v:'cam',cls:'pri'},{t:'Bild aus der Galerie',v:'gal'},{t:'PDF-Datei wählen',v:'pdf'}]);if(!c)return;
    var pdf=null,lines=[];
    try{
      if(c==='pdf'){var fs=await pickPdfs(false);if(!fs.length)return;pdf=await unlockOrNull(fs[0]);if(!pdf)return;busy(true,'Beleg wird gelesen …');try{lines=await linesFromPdf(pdf);}finally{busy(false);}}
      else{var imgs=await pickImages(c==='cam');if(!imgs.length)return;var sc=await Scan.run(imgs,{camera:c==='cam'});if(!sc||!sc.length)return;
        busy(true,'Beleg wird gelesen …');try{pdf=await imagesToPdf(sc);lines=await linesFromImage(sc[0].bytes);}finally{busy(false);}}
    }catch(e){busy(false);toast('Beleg konnte nicht gelesen werden: '+errText(e).slice(0,100),5000);return;}
    var g=guess(lines),b=await form({t:g.t,d:g.d||isoDay(),a:g.a,k:'sonst'},true);if(!b)return;
    busy(true,'Beleg wird gespeichert …');
    try{b.id=uid();var t=await thumbOf(pdf);b.th=t.thumb;b.p=t.pages;b.s=pdf.length;await dbPut('beleg:'+b.id,pdf);list.push(b);save();}
    catch(e){toast('Speichern fehlgeschlagen: '+errText(e).slice(0,100),5000);return;}finally{busy(false);}
    Y=+b.d.slice(0,4);if(view==='belege')render();else go('belege');toast('Beleg gespeichert.');
  }
  async function bytesOf(b){var x=await dbGet('beleg:'+b.id);if(!x)throw new Error('Datei fehlt');return x;}
  function nameOf(b){return safeFile(deDay(b.d)+' '+(b.t||'Beleg'))+'.pdf';}
  function open(id){
    var b=list.find(function(x){return x.id===id;});if(!b)return;
    openSheet('<h3>'+esc(b.t||'Beleg')+'</h3><p class="hint">'+deDay(b.d)+' · '+esc(kat(b.k))+(b.a!=null?' · <b>'+eur(b.a)+'</b>':'')+(b.n?'<br>'+esc(b.n):'')+'</p>'+
      '<button class="srow act" data-bo="view">'+ic('open')+'<span class="tx"><b>Ansehen</b></span></button>'+
      '<button class="srow act" data-bo="edit">'+ic('edit')+'<span class="tx"><b>Ändern</b><small>Datum, Betrag, Kategorie</small></span></button>'+
      '<button class="srow act" data-bo="share">'+ic('share')+'<span class="tx"><b>Teilen</b></span></button>'+
      (isNative()?'<button class="srow act" data-bo="rech">'+ic('doc')+'<span class="tx"><b>An Fox Rechnung</b><small>Als Ausgabe fürs Kleinunternehmen</small></span></button>':'')+
      '<button class="srow act" data-bo="del">'+ic('trash')+'<span class="tx"><b>Löschen</b></span></button>');
    $$('#sheet [data-bo]').forEach(function(x){x.addEventListener('click',async function(){var a=x.dataset.bo;closeSheet();
      try{
        if(a==='view'){var by=await bytesOf(b);await Ed.open({bytes:by,name:nameOf(b)});}
        else if(a==='edit'){var nb=await form(b,false);if(nb){Object.assign(b,nb);save();Y=+b.d.slice(0,4);render();}}
        else if(a==='share')await shareFiles([{bytes:await bytesOf(b),name:nameOf(b)}]);
        else if(a==='rech'){var p=await toNative(await bytesOf(b),nameOf(b));await plug('FoxPdf').share({path:p,mime:'application/pdf',pkg:'de.foxrechnung.app'});}
        else if(a==='del'){var c=await ask('Beleg löschen?',esc(b.t||'Beleg')+' vom '+deDay(b.d),[{t:'Löschen',v:'del',cls:'bad'},{t:'Abbrechen',v:null}]);
          if(c==='del'){list=list.filter(function(x){return x!==b;});save();dbDel('beleg:'+b.id);render();toast('Beleg gelöscht.');}}
      }catch(e){toast(/nicht installiert/i.test(errText(e))?'Fox Rechnung ist nicht installiert.':errText(e).slice(0,120),5000);}});});
  }
  // Eine PDF fuer den Steuerberater: Uebersicht + alle Belege
  async function buildYear(y){
    var items=ofYear(y).slice().reverse(),L=PDFLib,out=await L.PDFDocument.create(),f=await out.embedFont(L.StandardFonts.Helvetica),fb=await out.embedFont(L.StandardFonts.HelveticaBold);
    var W=595,H=842,M=44,page=null,yy=0,gray=L.rgb(.42,.42,.42),line=L.rgb(.85,.85,.85),acc=L.rgb(.91,.39,.05);
    function np(){page=out.addPage([W,H]);yy=H-M;}
    function tx(s,x,y,sz,fo,c){page.drawText(winSafe(s),{x:x,y:y,size:sz,font:fo||f,color:c||L.rgb(.1,.1,.1)});}
    function right(s,x,y,sz,fo,c){s=winSafe(s);tx(s,x-(fo||f).widthOfTextAtSize(s,sz),y,sz,fo,c);}
    np();
    page.drawRectangle({x:M,y:yy-4,width:40,height:4,color:acc});yy-=34;
    tx('Belege '+y,M,yy,24,fb);yy-=20;
    tx(items.length+(items.length===1?' Beleg':' Belege')+' · Summe '+eur(sum(items))+' · erstellt am '+deDay(isoDay())+' mit Fox PDF',M,yy,10,f,gray);yy-=34;
    tx('Übersicht nach Kategorie',M,yy,13,fb);yy-=8;
    var byK={};items.forEach(function(b){var k=b.k||'sonst';byK[k]=byK[k]||{n:0,a:0};byK[k].n++;byK[k].a+=b.a||0;});
    KAT.forEach(function(k){var v=byK[k[0]];if(!v)return;yy-=18;tx(k[1],M,yy,11);tx(v.n+(v.n===1?' Beleg':' Belege'),M+250,yy,11,f,gray);right(eur(v.a),W-M,yy,11,fb);});
    yy-=8;page.drawLine({start:{x:M,y:yy},end:{x:W-M,y:yy},thickness:.8,color:line});yy-=16;tx('Gesamt',M,yy,11,fb);right(eur(sum(items)),W-M,yy,11,fb);yy-=36;
    function head(){tx('Nr.',M,yy,9.5,fb,gray);tx('Datum',M+32,yy,9.5,fb,gray);tx('Was',M+98,yy,9.5,fb,gray);tx('Kategorie',M+330,yy,9.5,fb,gray);right('Betrag',W-M,yy,9.5,fb,gray);yy-=6;
      page.drawLine({start:{x:M,y:yy},end:{x:W-M,y:yy},thickness:.8,color:line});yy-=14;}
    tx('Alle Belege',M,yy,13,fb);yy-=20;head();
    items.forEach(function(b,i){if(yy<M+20){np();head();}
      tx(String(i+1),M,yy,10);tx(deDay(b.d),M+32,yy,10);tx(fitText(f,(b.t||'Beleg')+(b.n?' – '+b.n:''),10,225),M+98,yy,10);tx(fitText(f,kat(b.k),10,110),M+330,yy,10,f,gray);right(b.a!=null?eur(b.a):'–',W-M,yy,10);yy-=16;});
    for(var i=0;i<items.length;i++){var b=items[i],by=null;try{by=await dbGet('beleg:'+b.id);}catch(e){}if(!by)continue;
      try{var src=await L.PDFDocument.load(by,{ignoreEncryption:true}),cp=await out.copyPages(src,src.getPageIndices());
        cp.forEach(function(p,k){out.addPage(p);if(k===0){var lbl=winSafe('Beleg '+(i+1)+' · '+deDay(b.d)+' · '+(b.t||'Beleg')+(b.a!=null?' · '+eur(b.a):''));
          onFrame(p,function(PW,PH){var sz=9,w=Math.min(fb.widthOfTextAtSize(lbl,sz)+14,PW-12);p.drawRectangle({x:6,y:PH-24,width:w,height:18,color:L.rgb(1,1,1),opacity:.9,borderColor:acc,borderWidth:1});
            p.drawText(fitText(fb,lbl,sz,w-14),{x:13,y:PH-18.5,size:sz,font:fb,color:L.rgb(.1,.1,.1)});});}});}catch(e){}}
    try{out.setTitle('Belege '+y);out.setProducer('Fox PDF');}catch(e){}
    return await out.save();
  }
  function csv(y){var items=ofYear(y).slice().reverse(),q=function(s){s=String(s==null?'':s);return /[;"\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;};
    var t='Nr;Datum;Was;Kategorie;Betrag (EUR);Notiz\r\n'+items.map(function(b,i){return [i+1,deDay(b.d),q(b.t),q(kat(b.k)),b.a!=null?(b.a/100).toFixed(2).replace('.',','):'',q(b.n||'')].join(';');}).join('\r\n')+'\r\n';
    return new TextEncoder().encode('﻿'+t);}
  async function exp(){
    var items=ofYear(Y);if(!items.length){toast('Für '+Y+' gibt es noch keine Belege.');return;}
    var c=await ask('Belege '+Y+' ausgeben',items.length+(items.length===1?' Beleg':' Belege')+' · Summe '+eur(sum(items))+'<br>Eine PDF mit Übersicht vorne und allen Belegen dahinter.',
      [{t:'PDF in Download speichern',v:'save',cls:'pri'},{t:'PDF teilen (z. B. per E-Mail)',v:'share'},{t:'Liste als Tabelle (Excel/CSV)',v:'csv'}]);if(!c)return;
    try{
      if(c==='csv'){var cb=csv(Y),cn='Belege '+Y+'.csv',w=await ask('Tabelle','',[{t:'In Download speichern',v:'save',cls:'pri'},{t:'Teilen',v:'share'}]);
        if(w==='save'){var r0=await saveDownload(cb,cn,{mime:'text/csv',folder:'Belege '+Y});toast('Gespeichert unter '+r0.folder,5000);}else if(w==='share')await shareFiles([{bytes:cb,name:cn}],'text/csv');return;}
      busy(true,'PDF für den Steuerberater wird erstellt …');var by;try{by=await buildYear(Y);}finally{busy(false);}
      var nm='Belege '+Y+'.pdf';
      if(c==='save'){var r=await saveDownload(by,nm,{folder:'Belege '+Y});toast('Gespeichert unter '+r.folder+' als „'+(r.name||nm)+'“',6000);}
      else await shareFiles([{bytes:by,name:nm}]);
    }catch(e){busy(false);toast('Das hat nicht geklappt: '+errText(e).slice(0,120),5000);}
  }
  return {html:html,after:function(){if(window.Remind)Remind.bind();},add:add,open:open,exp:exp,setYear:function(y){Y=+y;render();},_guess:guess,_build:buildYear,_list:function(){return list;}};
})();

/* =====================================================================
   Fingerabdruck-Sperre
   ===================================================================== */
var Lock=(function(){
  var locked=false,hiddenAt=0,authing=false,waiters=[],el=null;
  function P(){return plug('FoxPdf');}
  function on(){var p=P();return !!SET.lock&&isNative()&&!!p&&!!p.bioAuth;}
  function show(){
    if(!el){el=document.createElement('div');el.id='lock';
      el.innerHTML='<div class="lk-in"><div class="lk-logo"><svg viewBox="0 0 112 108"><use href="#fox"/></svg></div><b>Fox PDF ist gesperrt</b><small>Entsperre mit Fingerabdruck oder deiner Displaysperre.</small><button class="btn pri big" id="lkGo">'+ic('finger')+'Entsperren</button></div>';
      document.body.appendChild(el);el.querySelector('#lkGo').addEventListener('click',auth);}
    el.hidden=false;locked=true;
  }
  async function auth(){
    if(authing)return;authing=true;
    try{await P().bioAuth({title:'Fox PDF entsperren',sub:'Mit Fingerabdruck oder Displaysperre'});locked=false;if(el)el.hidden=true;
      var w=waiters;waiters=[];w.forEach(function(f){try{f();}catch(e){}});}
    catch(e){/* abgebrochen – Sperre bleibt */}
    finally{authing=false;hiddenAt=0;}
  }
  document.addEventListener('visibilitychange',function(){
    if(!on())return;
    if(document.hidden){if(!authing&&!locked)hiddenAt=Date.now();return;}
    if(!locked&&!authing&&hiddenAt&&Date.now()-hiddenAt>=(SET.lockAfter||60)*1000){show();auth();}
    hiddenAt=0;
  });
  function row(){if(!isNative()||!P()||!P().bioAuth)return '';
    return '<label class="srow line"><div><b>Mit Fingerabdruck sperren</b><br><small>Beim Öffnen und nach einer Pause entsperren</small></div><input type="checkbox" class="sw" id="swLock"'+(SET.lock?' checked':'')+'></label>'+
      '<div class="srow" id="lkAfter"'+(SET.lock?'':' hidden')+'><small>Wieder sperren nach</small><div class="chips">'+[[60,'1 Minute'],[300,'5 Minuten'],[900,'15 Minuten']].map(function(o){return '<button class="chip" data-lka="'+o[0]+'" aria-pressed="'+((SET.lockAfter||60)===o[0])+'">'+o[1]+'</button>';}).join('')+'</div></div>';}
  function bind(){
    var s=$('#swLock');if(!s)return;
    s.addEventListener('change',async function(){
      if(s.checked){var c={};try{c=await P().bioCheck();}catch(e){}
        if(!c.ok){s.checked=false;toast(c.why||'Fingerabdruck ist nicht verfügbar.',6000);return;}
        authing=true;try{await P().bioAuth({title:'Sperre einschalten',sub:'Zur Bestätigung einmal entsperren'});}catch(e){s.checked=false;authing=false;return;}authing=false;}
      SET.lock=s.checked;saveSet();var la=$('#lkAfter');if(la)la.hidden=!s.checked;
      toast(s.checked?'Fox PDF wird jetzt mit Fingerabdruck geschützt.':'Sperre ausgeschaltet.');});
    $$('#sheet [data-lka]').forEach(function(b){b.addEventListener('click',function(){SET.lockAfter=+b.dataset.lka;saveSet();$$('#sheet [data-lka]').forEach(function(c){c.setAttribute('aria-pressed',c===b);});});});
  }
  function init(){if(on()){show();setTimeout(auth,700);}}
  return {init:init,when:function(f){if(!locked)f();else waiters.push(f);},row:row,bind:bind,isLocked:function(){return locked;}};
})();

/* ---------- Klicks, Zurueck-Taste, Start ---------- */
document.addEventListener('click',async function(e){
  var b=e.target.closest('[data-act]');if(!b)return;var a=b.dataset.act;
  switch(a){
    case 't-split':Tools2.split();break;
    case 't-deco':Tools2.deco();break;
    case 't-cmp':Cmp.pick();break;
    case 't-read':if(await openPicked())setTimeout(function(){Reader.start(0);},300);break;
    case 't-bel':go('belege');break;
    case 'hit-open':{var q=b.dataset.q;await openRecent(b.dataset.id);if(Ed.doc()&&Ed.doc().open)setTimeout(function(){Ed.findGo(q);},250);}break;
    case 'bel-add':Bel.add();break;
    case 'bel-y':Bel.setYear(b.dataset.v);break;
    case 'bel-open':Bel.open(b.dataset.id);break;
    case 'bel-export':Bel.exp();break;
  }
});
(function(){
  var ob=window.foxBack;
  window.foxBack=function(){
    if(Lock.isLocked())return false;
    if(!$('#busy').hidden)return true;
    if(sheetOpen()){closeSheet();return true;}
    if(Cmp.isOpen()){Cmp.close();return true;}
    return ob?ob():false;
  };
})();
Lock.init();
