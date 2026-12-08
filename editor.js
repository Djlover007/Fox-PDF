'use strict';
/* ================= Fox PDF – Editor =================
   Seiten werden mit pdf.js angezeigt. Alles, was du hinzufuegst (Text, Stift, Marker, Formen,
   Unterschrift, Bilder), liegt als eigene Ebene darueber und wird erst beim Speichern mit
   pdf-lib fest in die PDF geschrieben. Koordinaten in PDF-Punkten (1/72 Zoll). */
var Ed=(function(){
var L=window.PDFLib;
var A4=[595.28,841.89];
var PEN=['#111111','#1d4ed8','#d0342c','#178a5a','#e8640c','#7c3aed','#ffffff'];
var MARK=['#facc15','#4ade80','#f472b6','#60a5fa','#fb923c'];
var COVER=['#ffffff','#f3f1ec','#111111'];
var FONTS={helv:['Normal','Helvetica',"Helvetica,Arial,'Liberation Sans',Roboto,sans-serif",400],helvb:['Fett','HelveticaBold',"Helvetica,Arial,'Liberation Sans',Roboto,sans-serif",700],
  times:['Serif','TimesRoman',"'Times New Roman',Times,'Noto Serif',serif",400],timesb:['Serif fett','TimesRomanBold',"'Times New Roman',Times,'Noto Serif',serif",700],
  cour:['Schreibmaschine','Courier',"'Courier New',Courier,monospace",400]};
var TOOLS=[['sel','hand','Auswählen'],['retext','retext','Text ändern'],['text','text','Text'],['pen','pen','Stift'],['mark','mark','Marker'],
  ['sign','sign','Unterschrift'],['stamp','stamp','Haken'],['shape','shape','Formen'],['cover','cover','Abdecken'],['img','image','Bild'],
  ['form','form','Formular'],['erase','erase','Radierer'],['pages','pages','Seiten']];
var DRAW={pen:1,mark:1,shape:1,cover:1,erase:1};
var ZS=[1,1.5,2,3,4];
var OPT=Object.assign({pen:{c:'#1d4ed8',w:2},mark:{c:'#facc15',w:14},shape:{k:'rect',c:'#d0342c',w:2},cover:{c:'#ffffff'},
  text:{s:12,c:'#111111',f:'helv'},stamp:{k:'check',c:'#178a5a',s:16}},load('fp_opts',{}));
function saveOpt(){store('fp_opts',OPT);}

var D=null;           // geoeffnetes Dokument
var S={tool:'sel',zoom:1,sel:null,undo:[],redo:[],dirty:false,els:[],cur:0,op:null,gest:null,pgSel:null};
var METR={},fontsReady=null;
function initFonts(){if(fontsReady)return fontsReady;fontsReady=(async function(){var d=await L.PDFDocument.create();
  for(var k in FONTS)METR[k]=await d.embedFont(L.StandardFonts[FONTS[k][1]]);})().catch(function(){});return fontsReady;}
initFonts();

/* ---------- Mathe ---------- */
function Rof(p){return (p.base+p.rot)%360;}
function dims(p,r){return r%180===0?[p.w0,p.h0]:[p.h0,p.w0];}
function rotM(p,from,to){var d=(to-from+720)%360,wh=dims(p,from),W=wh[0],H=wh[1];
  if(d===90)return [0,1,-1,0,H,0];if(d===180)return [-1,0,0,-1,W,H];if(d===270)return [0,-1,1,0,0,W];return [1,0,0,1,0,0];}
function mmul(A,B){return [A[0]*B[0]+A[2]*B[1],A[1]*B[0]+A[3]*B[1],A[0]*B[2]+A[2]*B[3],A[1]*B[2]+A[3]*B[3],A[0]*B[4]+A[2]*B[5]+A[4],A[1]*B[4]+A[3]*B[5]+A[5]];}
function minv(M){var det=M[0]*M[3]-M[1]*M[2];return [M[3]/det,-M[1]/det,-M[2]/det,M[0]/det,(M[2]*M[5]-M[3]*M[4])/det,(M[1]*M[4]-M[0]*M[5])/det];}
function ap(M,x,y){return [M[0]*x+M[2]*y+M[4],M[1]*x+M[3]*y+M[5]];}
function hex2rgb(h){h=String(h||'#000').replace('#','');if(h.length===3)h=h.split('').map(function(c){return c+c;}).join('');var n=parseInt(h,16)||0;return L.rgb((n>>16&255)/255,(n>>8&255)/255,(n&255)/255);}
function clamp(v,a,b){return Math.max(a,Math.min(b,v));}
function r1(v){return Math.round(v*100)/100;}

/* ---------- Text-Masse ---------- */
var encCache={};
function safeChar(f,ch){var k=f+ch;if(k in encCache)return encCache[k];var ok=true;try{METR[f].encodeText(ch);}catch(e){ok=false;}encCache[k]=ok;return ok;}
function safeText(f,s){if(!METR[f])return s;var o='';for(var i=0;i<s.length;i++){var ch=s[i];o+=(ch==='\t'?'    ':(safeChar(f,ch)?ch:(ch==='„'||ch==='“'?'"':(ch==='‚'||ch==='‘'||ch==='’'?"'":'?'))));}return o;}
function textW(f,s,size){try{return METR[f]?METR[f].widthOfTextAtSize(safeText(f,s),size):s.length*size*.52;}catch(e){return s.length*size*.52;}}
function lines(a){return String(a.txt||'').split('\n');}

/* ---------- Geometrie einer Ergaenzung (in ihrem eigenen Raum) ---------- */
function bbox(a){
  if(a.t==='ink'){var x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;a.pts.forEach(function(q){x0=Math.min(x0,q[0]);y0=Math.min(y0,q[1]);x1=Math.max(x1,q[0]);y1=Math.max(y1,q[1]);});var h=a.w/2;return {x:x0-h,y:y0-h,w:x1-x0+a.w,h:y1-y0+a.w};}
  if(a.t==='text'){var ls=lines(a),w=0;ls.forEach(function(l){w=Math.max(w,textW(a.f,l,a.s));});return {x:a.x,y:a.y,w:Math.max(w,a.s*.5),h:ls.length*a.s*1.2};}
  if(a.t==='shape'&&(a.k==='line'||a.k==='arrow')){var p=a.w*2+2;return {x:Math.min(a.x1,a.x2)-p,y:Math.min(a.y1,a.y2)-p,w:Math.abs(a.x2-a.x1)+2*p,h:Math.abs(a.y2-a.y1)+2*p};}
  if(a.t==='stamp')return {x:a.x,y:a.y,w:a.s,h:a.s};
  return {x:a.x,y:a.y,w:a.w,h:a.h};
}
function moveA(a,dx,dy){
  if(a.t==='ink')a.pts=a.pts.map(function(q){return [q[0]+dx,q[1]+dy];});
  else if(a.t==='shape'&&(a.k==='line'||a.k==='arrow')){a.x1+=dx;a.x2+=dx;a.y1+=dy;a.y2+=dy;}
  else{a.x+=dx;a.y+=dy;}
}
function scaleA(a,k,ax,ay){
  function X(x){return ax+(x-ax)*k;}function Y(y){return ay+(y-ay)*k;}
  if(a.t==='ink')a.pts=a.pts.map(function(q){return [X(q[0]),Y(q[1])];});
  else if(a.t==='shape'&&(a.k==='line'||a.k==='arrow')){a.x1=X(a.x1);a.x2=X(a.x2);a.y1=Y(a.y1);a.y2=Y(a.y2);}
  else if(a.t==='text'){a.x=X(a.x);a.y=Y(a.y);a.s=clamp(a.s*k,3,300);}
  else if(a.t==='stamp'){a.x=X(a.x);a.y=Y(a.y);a.s=clamp(a.s*k,4,400);}
  else{a.x=X(a.x);a.y=Y(a.y);a.w*=k;a.h*=k;}
}
function boxR(p,a,R){var b=bbox(a),M=rotM(p,a.r,R),c1=ap(M,b.x,b.y),c2=ap(M,b.x+b.w,b.y+b.h);
  return {x:Math.min(c1[0],c2[0]),y:Math.min(c1[1],c2[1]),w:Math.abs(c2[0]-c1[0]),h:Math.abs(c2[1]-c1[1])};}
function segDist(px,py,a,b){var dx=b[0]-a[0],dy=b[1]-a[1],l=dx*dx+dy*dy,t=l?clamp(((px-a[0])*dx+(py-a[1])*dy)/l,0,1):0;return Math.hypot(px-a[0]-t*dx,py-a[1]-t*dy);}
function hit(pi,x,y,tol,all){
  var p=D.pages[pi],R=Rof(p),res=[];
  for(var j=p.anns.length-1;j>=0;j--){var a=p.anns[j];if(a.lock)continue;
    var b=boxR(p,a,R);if(x<b.x-tol||x>b.x+b.w+tol||y<b.y-tol||y>b.y+b.h+tol)continue;
    if(a.t==='ink'){var q=ap(minv(rotM(p,a.r,R)),x,y),ok=false;for(var k=0;k<a.pts.length;k++){if(segDist(q[0],q[1],a.pts[k],a.pts[Math.min(k+1,a.pts.length-1)])<=a.w/2+tol){ok=true;break;}}if(!ok)continue;}
    else if(a.t==='shape'&&(a.k==='line'||a.k==='arrow')){var q2=ap(minv(rotM(p,a.r,R)),x,y);if(segDist(q2[0],q2[1],[a.x1,a.y1],[a.x2,a.y2])>a.w/2+tol)continue;}
    if(!all)return j;res.push(j);}
  return all?res:-1;
}

/* ---------- SVG der Ergaenzungen ---------- */
function pathD(pts){
  if(!pts.length)return '';var f=function(v){return r1(v);};
  if(pts.length===1)return 'M'+f(pts[0][0])+' '+f(pts[0][1])+'L'+f(pts[0][0]+.01)+' '+f(pts[0][1]);
  var d='M'+f(pts[0][0])+' '+f(pts[0][1]);
  for(var i=1;i<pts.length-1;i++){var m=[(pts[i][0]+pts[i+1][0])/2,(pts[i][1]+pts[i+1][1])/2];d+='Q'+f(pts[i][0])+' '+f(pts[i][1])+' '+f(m[0])+' '+f(m[1]);}
  var l=pts[pts.length-1];return d+'L'+f(l[0])+' '+f(l[1]);
}
function arrowHead(a){var th=Math.atan2(a.y2-a.y1,a.x2-a.x1),hl=Math.max(8,a.w*4);
  return 'M'+r1(a.x2-hl*Math.cos(th-.45))+' '+r1(a.y2-hl*Math.sin(th-.45))+'L'+r1(a.x2)+' '+r1(a.y2)+'L'+r1(a.x2-hl*Math.cos(th+.45))+' '+r1(a.y2-hl*Math.sin(th+.45));}
function stampD(a){var x=a.x,y=a.y,s=a.s;
  if(a.k==='cross')return 'M'+r1(x+.2*s)+' '+r1(y+.2*s)+'L'+r1(x+.8*s)+' '+r1(y+.8*s)+'M'+r1(x+.8*s)+' '+r1(y+.2*s)+'L'+r1(x+.2*s)+' '+r1(y+.8*s);
  return 'M'+r1(x+.14*s)+' '+r1(y+.54*s)+'L'+r1(x+.4*s)+' '+r1(y+.8*s)+'L'+r1(x+.88*s)+' '+r1(y+.2*s);}
function annInner(a){
  var c=esc(a.c||'#000');
  switch(a.t){
    case 'ink':return '<path d="'+pathD(a.pts)+'" fill="none" stroke="'+c+'" stroke-width="'+a.w+'" stroke-linecap="round" stroke-linejoin="round"'+(a.m?' opacity=".42" style="mix-blend-mode:multiply"':'')+'/>';
    case 'text':{var h='';if(a.cv)h+='<rect x="'+r1(a.cv.x)+'" y="'+r1(a.cv.y)+'" width="'+r1(a.cv.w)+'" height="'+r1(a.cv.h)+'" fill="'+esc(a.cv.c)+'"/>';
      var F=FONTS[a.f]||FONTS.helv;lines(a).forEach(function(l,i){if(!l)return;var w=textW(a.f,l,a.s);
        h+='<text x="'+r1(a.x)+'" y="'+r1(a.y+a.s*.8+i*a.s*1.2)+'" font-size="'+a.s+'" font-family="'+esc(F[2])+'" font-weight="'+F[3]+'" fill="'+c+'"'+(w>0?' textLength="'+r1(w)+'" lengthAdjust="spacingAndGlyphs"':'')+' style="white-space:pre">'+esc(l)+'</text>';});
      return h;}
    case 'shape':
      if(a.k==='rect')return '<rect x="'+r1(a.x)+'" y="'+r1(a.y)+'" width="'+r1(a.w)+'" height="'+r1(a.h)+'" fill="none" stroke="'+c+'" stroke-width="'+a.w2+'"/>';
      if(a.k==='oval')return '<ellipse cx="'+r1(a.x+a.w/2)+'" cy="'+r1(a.y+a.h/2)+'" rx="'+r1(a.w/2)+'" ry="'+r1(a.h/2)+'" fill="none" stroke="'+c+'" stroke-width="'+a.w2+'"/>';
      return '<path d="M'+r1(a.x1)+' '+r1(a.y1)+'L'+r1(a.x2)+' '+r1(a.y2)+(a.k==='arrow'?arrowHead(a):'')+'" fill="none" stroke="'+c+'" stroke-width="'+a.w+'" stroke-linecap="round" stroke-linejoin="round"/>';
    case 'cover':return '<rect x="'+r1(a.x)+'" y="'+r1(a.y)+'" width="'+r1(a.w)+'" height="'+r1(a.h)+'" fill="'+c+'"/>';
    case 'stamp':if(a.k==='dot')return '<circle cx="'+r1(a.x+a.s/2)+'" cy="'+r1(a.y+a.s/2)+'" r="'+r1(a.s*.22)+'" fill="'+c+'"/>';
      return '<path d="'+stampD(a)+'" fill="none" stroke="'+c+'" stroke-width="'+r1(a.s*.13)+'" stroke-linecap="round" stroke-linejoin="round"/>';
    case 'img':{var im=D.imgs[a.id];return im?'<image href="'+im.u+'" x="'+r1(a.x)+'" y="'+r1(a.y)+'" width="'+r1(a.w)+'" height="'+r1(a.h)+'" preserveAspectRatio="none"/>':'';}
  }
  return '';
}
function annSvg(p,a,R){var M=rotM(p,a.r,R),inner=annInner(a);
  return (M[0]===1&&M[3]===1&&!M[4]&&!M[5])?inner:'<g transform="matrix('+M.join(' ')+')">'+inner+'</g>';}
function overlaySvg(p){var R=Rof(p);return p.anns.map(function(a){return annSvg(p,a,R);}).join('');}

/* ---------- Dokument laden ---------- */
function askPassword(name,wrong){return new Promise(function(res){
  var done=false;
  openSheet('<h3>PDF ist geschützt</h3><p class="hint">'+esc(name)+(wrong?' – <b style="color:var(--bad)">Passwort falsch</b>':'')+'</p><label class="fl"><span>Passwort</span><input type="password" id="pwIn" autocomplete="off"></label><button class="btn pri wide" id="pwOk">Öffnen</button>',function(){if(!done){done=true;res(null);}});
  var i=$('#pwIn');setTimeout(function(){try{i.focus();}catch(e){}},250);
  function ok(){done=true;var v=i.value;closeSheet();res(v);}
  $('#pwOk').addEventListener('click',ok);i.addEventListener('keydown',function(e){if(e.key==='Enter')ok();});
});}
async function loadSrc(bytes,name){
  var pw=null;
  var task=pdfjsLib.getDocument({data:bytes.slice(),isEvalSupported:false});
  task.onPassword=function(cb,reason){busy(false);askPassword(name,reason===2).then(function(v){if(v==null){task.destroy();}else{pw=v;busy(true,'Datei wird geladen …');cb(v);}});};
  var js;try{js=await task.promise;}catch(e){if(/destroy|Worker was destroyed/i.test(errText(e)))throw new Error('abgebrochen');throw e;}
  return {bytes:bytes,js:js,n:js.numPages,pw:pw,pp:{}};
}
async function pagesOf(s,src){var out=[];
  for(var i=0;i<src.n;i++){var pg=await getPage(src,i),v=pg.getViewport({scale:1,rotation:0});
    out.push({k:uid(),s:s,i:i,base:(pg.rotate||0)%360,rot:0,w0:v.width,h0:v.height,anns:[]});}
  return out;}
function getPage(src,i){if(!src.pp[i]){var pr=src.js.getPage(i+1);pr.then(function(pg){pr.__p=pg;},function(){});src.pp[i]=pr;}return src.pp[i];}
function freeDoc(){if(!D)return;D.srcs.forEach(function(s){try{s.js.destroy();}catch(e){}});D=null;}
async function readFields(){
  D.fields=[];var src=D.srcs[0];if(!src)return;
  var fo=null;try{fo=await src.js.getFieldObjects();}catch(e){}
  if(!fo)return;
  Object.keys(fo).forEach(function(name){
    var ws=(fo[name]||[]).filter(function(w){return w&&w.id&&w.rect&&w.page>=0&&!w.hidden;});if(!ws.length)return;
    var t=ws[0].type;if(!/^(text|checkbox|radiobutton|combobox|listbox)$/.test(t))return;
    if(ws.every(function(w){return w.editable===false;}))return;
    var f={name:name,type:t,label:name.split('.').pop().replace(/\[\d+\]/g,'').replace(/[_]+/g,' ').trim()||name,ws:ws.map(function(w){return {id:w.id,page:w.page,rect:w.rect,ev:w.exportValues};}),multi:!!ws[0].multiLine};
    var v=ws[0].value;
    if(t==='checkbox')f.orig=v!=null&&v!=='Off'&&v!==''&&v!==false;
    else if(t==='radiobutton'){f.orig=v&&v!=='Off'?String(v):'';f.opts=ws.map(function(w){return String(w.exportValues);}).filter(function(x,i,a){return x&&a.indexOf(x)===i;});}
    else if(t==='combobox'||t==='listbox'){f.orig=Array.isArray(v)?String(v[0]||''):String(v==null?'':v);f.opts=(ws[0].items||[]).map(function(o){return {v:String(o.exportValue),t:String(o.displayValue)};});}
    else f.orig=String(v==null?'':v);
    D.fields.push(f);
  });
}
function start(doc,after){
  freeDoc();D=doc;S.els=[];pgs.innerHTML='';S.tool='sel';D.imgs=D.imgs||{};D.form={};D.fields=D.fields||[];D.txt={};
  S.undo=[];S.redo=[];S.dirty=false;S.sel=null;S.zoom=1;S.cur=0;S.op=null;
  $('#ed').hidden=false;
  setTool(after==='blank'?'pen':'sel');
  layout();updBar();info();
  if(after==='sign')setTimeout(function(){sigSheet();},350);
  else if(after==='form')setTimeout(function(){if(D.fields.length)formSheet();else toast('Diese PDF hat keine ausfüllbaren Felder. Nutze „Text“ und „Haken“, um sie trotzdem auszufüllen.',7000);},350);
  else if(after==='pages')setTimeout(showPages,200);
}
async function open(o,after){
  if(!(await closeQuiet()))return;
  busy(true,'Datei wird geladen …');
  try{
    var src=await loadSrc(o.bytes,o.name);var pages=await pagesOf(0,src);
    var doc={name:pdfName(o.name),uri:o.uri||'',canWrite:!!o.canWrite,recentId:o.recentId||null,srcs:[src],pages:pages};
    D=null;start(doc,after);await readFields();info();renderTools();
  }catch(e){if(errText(e)!=='abgebrochen')toast('PDF kann nicht geöffnet werden: '+errText(e).slice(0,120),6000);}
  finally{busy(false);}
}
async function openMany(files,name){
  if(!(await closeQuiet()))return false;
  busy(true,'Dateien werden geladen …');
  try{var srcs=[],pages=[];
    for(var i=0;i<files.length;i++){busyText('Datei '+(i+1)+' von '+files.length+' …');var s=await loadSrc(files[i].bytes,files[i].name);srcs.push(s);pages=pages.concat(await pagesOf(srcs.length-1,s));}
    start({name:pdfName(files.length===1?files[0].name:name),uri:files.length===1?files[0].uri||'':'',canWrite:files.length===1&&!!files[0].canWrite,recentId:null,srcs:srcs,pages:pages});
    S.dirty=files.length>1;await readFields();info();renderTools();updBar();return true;
  }catch(e){if(errText(e)!=='abgebrochen')toast('Öffnen fehlgeschlagen: '+errText(e).slice(0,120),6000);return false;}
  finally{busy(false);}
}
function blankPage(w,h){return {k:uid(),s:-1,i:0,base:0,rot:0,w0:w||A4[0],h0:h||A4[1],anns:[]};}
async function openBlank(){
  if(!(await closeQuiet()))return;
  start({name:'Neues Dokument.pdf',uri:'',canWrite:false,recentId:null,srcs:[],pages:[blankPage()]},'blank');
}
// Bild einlesen, verkleinern, als Daten-URL merken
function readImage(o){return new Promise(function(res,rej){
  var url=URL.createObjectURL(new Blob([o.bytes],{type:o.type||'image/jpeg'})),im=new Image();
  im.onload=function(){try{
    var w=im.naturalWidth,h=im.naturalHeight,mx=2200,k=Math.min(1,mx/Math.max(w,h));
    var c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*k));c.height=Math.max(1,Math.round(h*k));
    var x=c.getContext('2d'),png=/png|gif|webp/i.test(o.type||'')&&o.bytes.length<3e6;
    if(!png){x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);}
    x.drawImage(im,0,0,c.width,c.height);URL.revokeObjectURL(url);
    var id=uid();D.imgs[id]={u:png?c.toDataURL('image/png'):c.toDataURL('image/jpeg',.88),t:png?'png':'jpg',w:c.width,h:c.height};
    res(id);}catch(e){rej(e);}};
  im.onerror=function(){URL.revokeObjectURL(url);rej(new Error('Bildformat wird nicht unterstützt'));};
  im.src=url;
});}
function imagePage(id){var im=D.imgs[id],land=im.w>im.h,w=land?A4[1]:A4[0],h=land?A4[0]:A4[1];
  var k=Math.min(w/im.w,h/im.h),iw=im.w*k,ih=im.h*k,p=blankPage(w,h);
  p.anns.push({t:'img',r:0,x:(w-iw)/2,y:(h-ih)/2,w:iw,h:ih,id:id,lock:true});return p;}
async function openImages(imgs){
  if(!(await closeQuiet()))return;
  var d=new Date(),p2=function(x){return (x<10?'0':'')+x;};
  var doc={name:'Scan '+d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate())+' '+p2(d.getHours())+p2(d.getMinutes())+'.pdf',uri:'',canWrite:false,recentId:null,srcs:[],pages:[],imgs:{}};
  D=doc;var pages=[];
  for(var i=0;i<imgs.length;i++){busyText('Bild '+(i+1)+' von '+imgs.length+' …');var id=await readImage(imgs[i]);pages.push(imagePage(id));}
  doc.pages=pages;D=null;start(doc);S.dirty=true;updBar();
  toast(pages.length+(pages.length===1?' Seite':' Seiten')+' erstellt. Tippe auf „Speichern“, um die PDF abzulegen.',5000);
}

/* ---------- Anzeige ---------- */
var wrap=$('#wrap'),pgs=$('#pgs');
function availW(){return Math.min(wrap.clientWidth-20,820);}
function layout(keep){
  var y=wrap.scrollTop,h=pgs.scrollHeight||1;
  var aw=availW(),old={};
  S.els.forEach(function(el){if(el.dataset.k)old[el.dataset.k+'|'+el.dataset.r]=el;});
  S.els=[];
  var frag=document.createDocumentFragment();
  D.pages.forEach(function(p,i){
    var R=Rof(p),d=dims(p,R),cw=Math.round(aw*S.zoom),ch=Math.round(cw*d[1]/d[0]);
    var el=old[p.k+'|'+R];if(el)delete old[p.k+'|'+R];
    if(!el){el=document.createElement('div');el.className='pg';el.dataset.k=p.k;el.dataset.r=R;
      el.innerHTML='<canvas width="1" height="1"></canvas><svg class="ov" viewBox="0 0 '+r1(d[0])+' '+r1(d[1])+'" preserveAspectRatio="none"></svg><span class="pno"></span>';}
    el.style.width=cw+'px';el.style.height=ch+'px';el.dataset.i=i;
    $('.pno',el).textContent=D.pages.length>1?String(i+1):'';
    frag.appendChild(el);S.els.push(el);
  });
  pgs.innerHTML='';pgs.appendChild(frag);
  D.pages.forEach(function(p,i){drawOv(i);});
  if(keep)wrap.scrollTop=y*(pgs.scrollHeight/h);
  $('#zLbl').textContent=Math.round(S.zoom*100)+' %';
  posFloats();renderSel();vis();
}
function posFloats(){var b=$('.edbot').offsetHeight+10;$('#flL').style.bottom=b+'px';$('#flR').style.bottom=b+'px';}
function drawOv(i){var el=S.els[i];if(!el)return;var p=D.pages[i];var svg=el.querySelector('svg.ov');
  svg.innerHTML=overlaySvg(p);
  $$('.fld',el).forEach(function(f){f.remove();});
  if(S.tool==='form'&&D.fields.length&&p.s===0)fieldBoxes(i);
}
function drawAll(){D.pages.forEach(function(p,i){drawOv(i);});renderSel();}
var visT=0;
function vis(){if(visT)return;visT=requestAnimationFrame(function(){visT=0;visNow();});}
function visNow(){
  if(!D)return;var top=wrap.scrollTop,bot=top+wrap.clientHeight,mid=top+wrap.clientHeight/3,cur=0;
  var near=[];
  S.els.forEach(function(el,i){var t=el.offsetTop,b=t+el.offsetHeight;if(t<=mid)cur=i;
    var dist=b<top?top-b:(t>bot?t-bot:0);
    if(dist<wrap.clientHeight*1.2)near.push(i);else if(dist>wrap.clientHeight*4&&el.rk)release(i);});
  S.cur=cur;$('#pgChip').textContent=(cur+1)+' / '+D.pages.length;
  near.forEach(queueRender);
}
wrap.addEventListener('scroll',vis,{passive:true});
window.addEventListener('resize',function(){if(D&&!$('#ed').hidden){clearTimeout(window.__rz);window.__rz=setTimeout(function(){layout(true);},200);}});
function release(i){var el=S.els[i];if(!el)return;var c=el.querySelector('canvas');c.width=c.height=1;el.rk=null;}
var rq=[],rBusy=false;
function queueRender(i){if(rq.indexOf(i)<0)rq.push(i);pump();}
async function pump(){if(rBusy)return;rBusy=true;
  try{while(rq.length){rq.sort(function(a,b){return Math.abs(a-S.cur)-Math.abs(b-S.cur);});var i=rq.shift();
    if(!isNear(i))continue;try{await renderBase(i);}catch(e){}}}finally{rBusy=false;}}
function isNear(i){var el=S.els[i];if(!el)return false;var top=wrap.scrollTop,bot=top+wrap.clientHeight,t=el.offsetTop,b=t+el.offsetHeight;
  return (b<top?top-b:(t>bot?t-bot:0))<wrap.clientHeight*1.5;}
async function renderBase(i){
  var el=S.els[i],p=D&&D.pages[i];if(!el||!p||!el.isConnected)return;
  var R=Rof(p),d=dims(p,R),cw=el.offsetWidth,dpr=Math.min(window.devicePixelRatio||1,2.5);
  var sc=Math.min(cw*dpr/d[0],Math.sqrt(4.5e6/(d[0]*d[1]))),key=R+'|'+Math.round(sc*100)+'|'+(D.fver||0);
  if(el.rk===key)return;
  var c=document.createElement('canvas');
  if(p.s<0){c.width=2;c.height=2;var x0=c.getContext('2d');x0.fillStyle='#fff';x0.fillRect(0,0,2,2);}
  else{var src=D.srcs[p.s],pg=await getPage(src,p.i),vp=pg.getViewport({scale:sc,rotation:R});
    c.width=Math.max(1,Math.round(vp.width));c.height=Math.max(1,Math.round(vp.height));
    var x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);
    await pg.render({canvasContext:x,viewport:vp,annotationMode:pdfjsLib.AnnotationMode.ENABLE_STORAGE}).promise;}
  if(!el.isConnected||S.els[i]!==el)return;
  var old=el.querySelector('canvas');el.replaceChild(c,old);el.rk=key;
}
function info(){var b=$('#edInfo');
  if(D&&D.fields&&D.fields.length&&S.tool!=='form'){b.innerHTML='<span>Ausfüllbares Formular erkannt ('+D.fields.length+' Felder).</span><button data-act="tool" data-t="form">Ausfüllen</button><button data-act="ed-infox" style="background:none;padding:6px">'+ic('x')+'</button>';b.hidden=!!D.infoX;}
  else b.hidden=true;
  setTimeout(posFloats,0);}
function updBar(){if(!D)return;$('#edName').innerHTML=esc(D.name)+(S.dirty?'<span class="dot" title="nicht gespeichert"></span>':'');
  $('#edSub').textContent=D.pages.length+(D.pages.length===1?' Seite':' Seiten')+(S.dirty?' · nicht gespeichert':'');
  $('#bUndo').disabled=!S.undo.length;$('#bRedo').disabled=!S.redo.length;}

/* ---------- Rueckgaengig ---------- */
function snap(){return JSON.stringify({p:D.pages,f:D.form});}
function pushUndo(){S.undo.push(snap());if(S.undo.length>60)S.undo.shift();S.redo=[];S.dirty=true;updBar();}
function structKey(){return D.pages.map(function(p){return p.k+':'+p.rot;}).join(',');}
function restore(s){var o=JSON.parse(s),k=structKey();D.pages=o.p;D.form=o.f||{};S.sel=null;
  if(structKey()!==k)layout(true);else drawAll();applyFormDisplay();renderOpts();updBar();}
function undo(){if(!S.undo.length)return;S.redo.push(snap());restore(S.undo.pop());S.dirty=true;updBar();}
function redo(){if(!S.redo.length)return;S.undo.push(snap());restore(S.redo.pop());S.dirty=true;updBar();}
function changed(){S.dirty=true;updBar();}

/* ---------- Werkzeuge ---------- */
function renderTools(){
  if(!D)return;
  $('#tools').innerHTML=TOOLS.filter(function(t){return t[0]!=='form'||(D.fields&&D.fields.length);}).map(function(t){
    return '<button data-act="tool" data-t="'+t[0]+'" aria-pressed="'+(S.tool===t[0])+'"><span class="pill">'+ic(t[1])+'</span>'+t[2]+'</button>';}).join('');
}
function setTool(t){
  if(t==='sign'){sigSheet();return;}
  if(t==='img'){addImage();return;}
  if(t==='pages'){showPages();return;}
  var was=S.tool;S.tool=t;S.sel=null;
  wrap.classList.toggle('draw',!!DRAW[t]);
  renderTools();renderOpts();renderSel();
  if(D&&(t==='form'||was==='form'))drawAll();
  if(D)info();
  if(t==='form'&&D&&D.fields.length)toast('Tippe auf ein blaues Feld – oder unten auf „Alle Felder“.',4000);
}
function swatch(cols,cur,act){return cols.map(function(c){return '<button class="sw-c" data-act="'+act+'" data-v="'+c+'" style="background:'+c+'" aria-pressed="'+(c===cur)+'" aria-label="Farbe"></button>';}).join('');}
function chip(act,v,label,on){return '<button class="chip" data-act="'+act+'" data-v="'+v+'" aria-pressed="'+!!on+'">'+label+'</button>';}
function renderOpts(){
  var o=$('#opts'),h='',t=S.tool;
  if(S.sel){var a=selA();if(a){
    h='<button class="chip" data-act="sel-done">'+ic('check')+'Fertig</button>';
    if(a.t==='text')h+='<button class="chip" data-act="sel-edit">'+ic('edit')+'Text bearbeiten</button>';
    if(a.t!=='img')h+='<span class="sep"></span>'+swatch(a.t==='ink'&&a.m?MARK:(a.t==='cover'?COVER:PEN),a.c,'sel-color');
    h+='<span class="sep"></span><button class="chip" data-act="sel-dup">'+ic('copy')+'Doppeln</button><button class="chip" data-act="sel-del" style="color:var(--bad)">'+ic('trash')+'Löschen</button>';
    o.innerHTML=h;posFloats();return;}}
  if(t==='sel')h='<span class="hint">Tippe auf etwas, das du eingefügt hast, um es zu verschieben, zu vergrößern oder zu löschen. Zwei Finger: zoomen.</span>';
  else if(t==='retext')h='<span class="hint">Tippe auf einen Text in der PDF. Er wird abgedeckt und du kannst ihn neu schreiben.</span>';
  else if(t==='text')h=['helv','helvb','times','cour'].map(function(f){return chip('opt-tf',f,FONTS[f][0],OPT.text.f===f);}).join('')+'<span class="sep"></span>'+swatch(PEN,OPT.text.c,'opt-tc')+'<span class="hint" style="min-width:120px">Tippe auf die Stelle für den Text.</span>';
  else if(t==='pen')h=swatch(PEN,OPT.pen.c,'opt-pc')+'<span class="sep"></span><input type="range" min=".5" max="12" step=".5" value="'+OPT.pen.w+'" data-opt="pen" aria-label="Stärke">';
  else if(t==='mark')h=swatch(MARK,OPT.mark.c,'opt-mc')+'<span class="sep"></span><input type="range" min="6" max="30" step="1" value="'+OPT.mark.w+'" data-opt="mark" aria-label="Breite">';
  else if(t==='shape')h=[['rect','Rechteck'],['oval','Kreis'],['line','Linie'],['arrow','Pfeil']].map(function(k){return chip('opt-sk',k[0],k[1],OPT.shape.k===k[0]);}).join('')+'<span class="sep"></span>'+swatch(PEN,OPT.shape.c,'opt-sc')+'<input type="range" min=".5" max="10" step=".5" value="'+OPT.shape.w+'" data-opt="shape" aria-label="Stärke">';
  else if(t==='cover')h=swatch(COVER,OPT.cover.c,'opt-cc')+'<span class="hint">Ziehe ein Rechteck über das, was verschwinden soll. Tipp: „Text ändern“ macht das für Texte automatisch.</span>';
  else if(t==='stamp')h=[['check','✓ Haken'],['cross','✗ Kreuz'],['dot','● Punkt']].map(function(k){return chip('opt-stk',k[0],k[1],OPT.stamp.k===k[0]);}).join('')+'<span class="sep"></span>'+swatch(PEN,OPT.stamp.c,'opt-stc')+'<span class="hint" style="min-width:110px">Tippe auf ein Kästchen.</span>';
  else if(t==='erase')h='<span class="hint">Wische über Striche oder tippe auf Eingefügtes, um es zu entfernen. Die Original-PDF bleibt unverändert.</span>';
  else if(t==='form')h='<button class="chip" data-act="ed-formall" aria-pressed="true">'+ic('form')+'Alle Felder</button><span class="hint">Tippe auf ein blaues Feld, um es auszufüllen.</span>';
  o.innerHTML=h;
  var rg=$('input[data-opt]',o);if(rg)rg.addEventListener('input',function(){OPT[rg.dataset.opt].w=parseFloat(rg.value);saveOpt();});
  posFloats();
}
function selA(){if(!S.sel)return null;var p=D.pages[S.sel.p];return p?p.anns[S.sel.a]:null;}

/* ---------- Auswahl-Rahmen ---------- */
function renderSel(){
  $$('.selbox').forEach(function(b){b.remove();});
  if(!S.sel||!D)return;var a=selA();if(!a){S.sel=null;return;}
  var p=D.pages[S.sel.p],R=Rof(p),d=dims(p,R),b=boxR(p,a,R),el=S.els[S.sel.p];if(!el)return;
  var sb=document.createElement('div');sb.className='selbox';
  sb.style.left=(b.x/d[0]*100)+'%';sb.style.top=(b.y/d[1]*100)+'%';sb.style.width=(b.w/d[0]*100)+'%';sb.style.height=(b.h/d[1]*100)+'%';
  sb.innerHTML='<span class="mv">'+ic('move')+'</span><span class="rh"></span>';
  el.appendChild(sb);
  sb.addEventListener('pointerdown',selDown);
}
function selDown(e){
  e.stopPropagation();e.preventDefault();
  var sb=e.currentTarget,a=selA();if(!a)return;
  var p=D.pages[S.sel.p],R=Rof(p),start=ptIn(e,S.sel.p),orig=JSON.stringify(a),b0=boxR(p,a,R),resize=e.target.classList.contains('rh');
  var moved=false,undoDone=false;
  try{sb.setPointerCapture(e.pointerId);}catch(x){}
  function mv(ev){if(ev.pointerId!==e.pointerId)return;var q=ptIn(ev,S.sel.p),dx=q[0]-start[0],dy=q[1]-start[1];
    if(!moved&&Math.hypot(dx,dy)<2)return;moved=true;if(!undoDone){pushUndo();undoDone=true;}
    var na=JSON.parse(orig),Mi=minv(rotM(p,na.r,R));
    if(resize){var k=clamp(((q[0]-b0.x)+(q[1]-b0.y))/Math.max(1,b0.w+b0.h),.08,20),an=ap(Mi,b0.x,b0.y);scaleA(na,k,an[0],an[1]);}
    else moveA(na,Mi[0]*dx+Mi[2]*dy,Mi[1]*dx+Mi[3]*dy);
    p.anns[S.sel.a]=na;drawOv(S.sel.p);var nb=boxR(p,na,R),d=dims(p,R);
    sb.style.left=(nb.x/d[0]*100)+'%';sb.style.top=(nb.y/d[1]*100)+'%';sb.style.width=(nb.w/d[0]*100)+'%';sb.style.height=(nb.h/d[1]*100)+'%';}
  function up(ev){if(ev.pointerId!==e.pointerId)return;sb.removeEventListener('pointermove',mv);sb.removeEventListener('pointerup',up);sb.removeEventListener('pointercancel',up);
    if(!moved&&a.t==='text'&&!resize)textSheet(S.sel.p,null,a);else renderSel();}
  sb.addEventListener('pointermove',mv);sb.addEventListener('pointerup',up);sb.addEventListener('pointercancel',up);
}
function select(pi,ai){S.sel=ai>=0?{p:pi,a:ai}:null;if(S.sel&&S.tool!=='sel'){S.tool='sel';wrap.classList.remove('draw');renderTools();}renderOpts();renderSel();}

/* ---------- Zeiger auf der Seite ---------- */
function ptIn(e,pi){var el=S.els[pi],rc=el.getBoundingClientRect(),p=D.pages[pi],d=dims(p,Rof(p));
  return [(e.clientX-rc.left)/rc.width*d[0],(e.clientY-rc.top)/rc.height*d[1]];}
function pageAt(e){var el=e.target.closest&&e.target.closest('.pg');if(el)return +el.dataset.i;
  for(var i=0;i<S.els.length;i++){var rc=S.els[i].getBoundingClientRect();if(e.clientY>=rc.top&&e.clientY<=rc.bottom&&e.clientX>=rc.left&&e.clientX<=rc.right)return i;}return -1;}
function ptPerPx(pi){var p=D.pages[pi],d=dims(p,Rof(p));return d[0]/S.els[pi].getBoundingClientRect().width;}
var ptrs={},tapInfo=null,lastTap=null;
wrap.addEventListener('pointerdown',function(e){
  if(!D||e.target.closest('.selbox'))return;
  ptrs[e.pointerId]=1;
  if(Object.keys(ptrs).length>1||S.gest){abortOp();return;}
  var pi=pageAt(e);
  if(DRAW[S.tool]){if(pi<0)return;e.preventDefault();try{wrap.setPointerCapture(e.pointerId);}catch(x){}beginOp(e,pi);return;}
  tapInfo={id:e.pointerId,x:e.clientX,y:e.clientY,t:Date.now(),pi:pi};
});
wrap.addEventListener('pointermove',function(e){
  if(S.op&&S.op.id===e.pointerId&&!S.gest){var evs=e.getCoalescedEvents?e.getCoalescedEvents():[e];if(!evs.length)evs=[e];evs.forEach(moveOp);}
  if(tapInfo&&tapInfo.id===e.pointerId&&Math.hypot(e.clientX-tapInfo.x,e.clientY-tapInfo.y)>12)tapInfo=null;
});
function ptrEnd(e){
  delete ptrs[e.pointerId];
  if(S.op&&S.op.id===e.pointerId){if(e.type==='pointercancel')abortOp();else endOp();}
  if(tapInfo&&tapInfo.id===e.pointerId){var ti=tapInfo;tapInfo=null;if(e.type==='pointerup'&&Date.now()-ti.t<700&&!S.gest&&ti.pi>=0)tap(e,ti.pi);}
}
wrap.addEventListener('pointerup',ptrEnd);wrap.addEventListener('pointercancel',ptrEnd);

function tap(e,pi){
  var q=ptIn(e,pi),tol=12*ptPerPx(pi),p=D.pages[pi],R=Rof(p),now=Date.now();
  if(S.tool==='sel'){var j=hit(pi,q[0],q[1],tol);
    if(j<0&&lastTap&&now-lastTap.t<350&&Math.hypot(e.clientX-lastTap.x,e.clientY-lastTap.y)<30){lastTap=null;zoomAt(S.zoom>1.2?1:2,e.clientX,e.clientY);return;}
    lastTap={t:now,x:e.clientX,y:e.clientY};select(pi,j);return;}
  if(S.tool==='text'){var j2=hit(pi,q[0],q[1],tol);var a2=j2>=0?p.anns[j2]:null;
    if(a2&&a2.t==='text'){select(pi,j2);textSheet(pi,null,a2);return;}
    textSheet(pi,{x:q[0],y:q[1]-OPT.text.s*.55,r:R});return;}
  if(S.tool==='stamp'){pushUndo();var s=OPT.stamp.s;p.anns.push({t:'stamp',r:R,k:OPT.stamp.k,c:OPT.stamp.c,s:s,x:q[0]-s/2,y:q[1]-s/2});drawOv(pi);return;}
  if(S.tool==='erase'){var j3=hit(pi,q[0],q[1],tol);if(j3>=0){pushUndo();p.anns.splice(j3,1);drawOv(pi);}return;}
  if(S.tool==='retext'){retext(pi,q);return;}
  if(S.tool==='form'){formAt(pi,q);return;}
}

/* ---------- Zeichnen ---------- */
function beginOp(e,pi){
  var q=ptIn(e,pi),p=D.pages[pi],R=Rof(p),t=S.tool,a=null;
  if(t==='erase'){S.op={id:e.pointerId,pi:pi,t:'erase',undo:false};eraseAt(q);return;}
  if(t==='pen')a={t:'ink',r:R,c:OPT.pen.c,w:OPT.pen.w,pts:[q]};
  else if(t==='mark')a={t:'ink',m:1,r:R,c:OPT.mark.c,w:OPT.mark.w,pts:[q]};
  else if(t==='shape'){var k=OPT.shape.k;a=(k==='line'||k==='arrow')?{t:'shape',k:k,r:R,c:OPT.shape.c,w:OPT.shape.w,x1:q[0],y1:q[1],x2:q[0],y2:q[1]}:{t:'shape',k:k,r:R,c:OPT.shape.c,w2:OPT.shape.w,x:q[0],y:q[1],w:0,h:0};}
  else if(t==='cover')a={t:'cover',r:R,c:OPT.cover.c,x:q[0],y:q[1],w:0,h:0};
  if(!a)return;
  var g=document.createElementNS('http://www.w3.org/2000/svg','g');S.els[pi].querySelector('svg.ov').appendChild(g);
  S.op={id:e.pointerId,pi:pi,a:a,g:g,s:q,last:q,min:.8*ptPerPx(pi)};
  g.innerHTML=annInner(a);
}
function moveOp(e){
  var o=S.op;if(!o)return;var p=D.pages[o.pi],d=dims(p,Rof(p)),q=ptIn(e,o.pi);q=[clamp(q[0],0,d[0]),clamp(q[1],0,d[1])];
  if(o.t==='erase'){eraseAt(q);return;}
  var a=o.a;
  if(a.t==='ink'){if(Math.hypot(q[0]-o.last[0],q[1]-o.last[1])<o.min)return;a.pts.push(q);o.last=q;}
  else if(a.t==='shape'&&(a.k==='line'||a.k==='arrow')){a.x2=q[0];a.y2=q[1];}
  else{a.x=Math.min(o.s[0],q[0]);a.y=Math.min(o.s[1],q[1]);a.w=Math.abs(q[0]-o.s[0]);a.h=Math.abs(q[1]-o.s[1]);}
  o.g.innerHTML=annInner(a);
}
function endOp(){
  var o=S.op;S.op=null;if(!o)return;if(o.t==='erase')return;
  var a=o.a,p=D.pages[o.pi];
  var small=(a.t==='shape'&&(a.k==='line'||a.k==='arrow'))?Math.hypot(a.x2-a.x1,a.y2-a.y1)<3:(a.t!=='ink'&&(a.w<3||a.h<3));
  if(small){o.g.remove();return;}
  pushUndo();p.anns.push(a);drawOv(o.pi);
}
function abortOp(){var o=S.op;S.op=null;if(o&&o.g)o.g.remove();tapInfo=null;}
function eraseAt(q){var o=S.op,tol=8*ptPerPx(o.pi),js=hit(o.pi,q[0],q[1],tol,true);if(!js.length)return;
  if(!o.undo){pushUndo();o.undo=true;}var p=D.pages[o.pi];js.sort(function(a,b){return b-a;}).forEach(function(j){p.anns.splice(j,1);});drawOv(o.pi);}

/* ---------- Zwei Finger: zoomen und schieben ---------- */
function tDist(t){return Math.hypot(t[0].clientX-t[1].clientX,t[0].clientY-t[1].clientY);}
function tMid(t){var rc=wrap.getBoundingClientRect();return [(t[0].clientX+t[1].clientX)/2-rc.left,(t[0].clientY+t[1].clientY)/2-rc.top];}
wrap.addEventListener('touchstart',function(e){
  if(!D||e.touches.length!==2)return;abortOp();
  var m=tMid(e.touches);S.gest={d0:tDist(e.touches),m0:m,z0:S.zoom,sl:wrap.scrollLeft,st:wrap.scrollTop,F:[wrap.scrollLeft+m[0],wrap.scrollTop+m[1]],k:1,m:m};
},{passive:true});
wrap.addEventListener('touchmove',function(e){
  var g=S.gest;if(!g||e.touches.length!==2)return;
  if(e.cancelable)e.preventDefault();
  var m=tMid(e.touches),k=clamp(tDist(e.touches)/g.d0,1/g.z0,4/g.z0);g.k=k;g.m=m;
  var tx=m[0]+g.sl-g.F[0]*k,ty=m[1]+g.st-g.F[1]*k;
  pgs.style.transform='translate('+tx+'px,'+ty+'px) scale('+k+')';
},{passive:false});
function gestEnd(e){
  var g=S.gest;if(!g||e.touches.length>=2)return;S.gest=null;
  pgs.style.transform='';
  var nz=clamp(g.z0*g.k,1,4);if(Math.abs(nz-1)<.08)nz=1;
  var kk=nz/g.z0;S.zoom=nz;layout(false);
  wrap.scrollLeft=g.F[0]*kk-g.m[0];wrap.scrollTop=g.F[1]*kk-g.m[1];vis();
  setTimeout(function(){ptrs={};},50);
}
wrap.addEventListener('touchend',gestEnd);wrap.addEventListener('touchcancel',gestEnd);
function zoomAt(nz,cx,cy){
  var rc=wrap.getBoundingClientRect(),mx=(cx==null?rc.width/2:cx-rc.left),my=(cy==null?rc.height/2:cy-rc.top);
  var F=[wrap.scrollLeft+mx,wrap.scrollTop+my],k=nz/S.zoom;S.zoom=nz;layout(false);
  wrap.scrollLeft=F[0]*k-mx;wrap.scrollTop=F[1]*k-my;vis();
}
function zoomStep(dir){
  var nz=dir>0?(ZS.find(function(z){return z>S.zoom+.01;})||4):(ZS.slice().reverse().find(function(z){return z<S.zoom-.01;})||1);zoomAt(nz);}

/* ---------- Text ---------- */
function textSheet(pi,at,edit,pre,onDone){
  var o=edit?{s:edit.s,c:edit.c,f:edit.f}:{s:(pre&&pre.s)||OPT.text.s,c:(pre&&pre.c)||OPT.text.c,f:(pre&&pre.f)||OPT.text.f};
  var txt=edit?edit.txt:(pre&&pre.txt)||'';
  var sizes=[8,10,11,12,14,18,24,36];if(sizes.indexOf(o.s)<0)sizes.push(o.s);sizes.sort(function(a,b){return a-b;});
  var done=false;
  openSheet('<h3>'+(edit?'Text bearbeiten':(pre?'Text ändern':'Text einfügen'))+'</h3>'+
    '<textarea id="tIn" placeholder="Text eingeben …">'+esc(txt)+'</textarea>'+
    '<div class="fl"><span>Größe</span><div class="chips" id="tS">'+sizes.map(function(s){return '<button class="chip" data-v="'+s+'" aria-pressed="'+(s===o.s)+'">'+String(s).replace('.',',')+'</button>';}).join('')+'</div></div>'+
    '<div class="fl"><span>Schrift</span><div class="chips" id="tF">'+Object.keys(FONTS).map(function(f){return '<button class="chip" data-v="'+f+'" aria-pressed="'+(f===o.f)+'">'+FONTS[f][0]+'</button>';}).join('')+'</div></div>'+
    '<div class="fl"><span>Farbe</span><div class="chips" id="tC">'+PEN.concat(PEN.indexOf(o.c)<0?[o.c]:[]).map(function(c){return '<button class="sw-c" data-v="'+c+'" style="background:'+c+'" aria-pressed="'+(c===o.c)+'"></button>';}).join('')+'</div></div>'+
    '<button class="btn pri wide" id="tOk">'+ic('check')+(edit||pre?'Übernehmen':'Einfügen')+'</button>'+
    (edit?'<button class="btn bad wide" id="tDel">'+ic('trash')+'Text löschen</button>':''),function(){if(!done&&onDone)onDone(false);});
  function grp(id,key,num){$$('#'+id+' [data-v]').forEach(function(b){b.addEventListener('click',function(){o[key]=num?parseFloat(b.dataset.v):b.dataset.v;$$('#'+id+' [data-v]').forEach(function(x){x.setAttribute('aria-pressed',x===b);});});});}
  grp('tS','s',true);grp('tF','f');grp('tC','c');
  var ta=$('#tIn');setTimeout(function(){try{ta.focus();ta.setSelectionRange(ta.value.length,ta.value.length);}catch(e){}},280);
  $('#tOk').addEventListener('click',function(){
    var v=ta.value.replace(/\s+$/,'');done=true;closeSheet();
    if(!edit&&!pre){OPT.text={s:o.s,c:o.c,f:o.f};saveOpt();}
    if(!v){if(onDone)onDone(false);return;}
    pushUndo();var p=D.pages[pi];
    if(edit){var a=selA()||edit;a.txt=v;a.s=o.s;a.c=o.c;a.f=o.f;drawOv(pi);renderSel();}
    else{var d=dims(p,at.r),na={t:'text',r:at.r,x:clamp(at.x,0,d[0]-10),y:clamp(at.y,0,d[1]-o.s),s:o.s,c:o.c,f:o.f,txt:v};if(pre&&pre.cv)na.cv=pre.cv;
      p.anns.push(na);drawOv(pi);if(!pre)select(pi,p.anns.length-1);}
    if(onDone)onDone(true);
  });
  var del=$('#tDel');if(del)del.addEventListener('click',function(){done=true;closeSheet();delSel();});
}

/* ---------- Vorhandenen Text aendern ---------- */
async function runsOf(pi){
  var p=D.pages[pi],R=Rof(p),key=p.s+'|'+p.i+'|'+R;if(D.txt[key])return D.txt[key];
  var src=D.srcs[p.s],pg=await getPage(src,p.i),tc=await pg.getTextContent(),v=pg.getViewport({scale:1,rotation:R}),out=[];
  tc.items.forEach(function(it){
    if(!it.str||!it.str.trim()||!it.transform)return;
    var tx=pdfjsLib.Util.transform(v.transform,it.transform);
    if(Math.abs(tx[1])>.01*Math.abs(tx[0])||Math.abs(tx[2])>.01*Math.abs(tx[3])||tx[0]<=0||tx[3]>=0)return;
    var fs=Math.abs(tx[3]),w=it.width||textW('helv',it.str,fs);
    var last=out[out.length-1];
    if(last&&Math.abs(last.base-tx[5])<fs*.25&&last.fs/fs>.8&&last.fs/fs<1.25){var gap=tx[4]-(last.x+last.w);
      if(gap>-fs*.3&&gap<fs*1.1){last.str+=(gap>fs*.15&&!/\s$/.test(last.str)&&!/^\s/.test(it.str)?' ':'')+it.str;last.w=Math.max(last.w,tx[4]+w-last.x);return;}}
    out.push({x:tx[4],base:tx[5],fs:fs,w:w,str:it.str,font:it.fontName});
  });
  out.forEach(function(r){r.str=r.str.replace(/\s+/g,' ').trim();});
  D.txt[key]=out;return out;
}
function fontKey(pi,fid){
  try{var p=D.pages[pi],src=D.srcs[p.s],pg=src.pp[p.i];var n='';
    if(pg&&pg.__p&&pg.__p.commonObjs.has(fid)){var f=pg.__p.commonObjs.get(fid);n=String(f.name||f.loadedName||'');}
    var b=/bold|black|heavy|semibold|demi/i.test(n);
    if(/times|serif|roman|georgia|garamond|cambria|book/i.test(n)&&!/sans/i.test(n))return b?'timesb':'times';
    if(/courier|mono|consol/i.test(n))return 'cour';
    return b?'helvb':'helv';}catch(e){return 'helv';}
}
function sampleColors(pi,r){
  var res={c:'#111111',bg:'#ffffff'};
  try{var el=S.els[pi],c=el.querySelector('canvas'),p=D.pages[pi],d=dims(p,Rof(p));if(!el.rk||c.width<4)return res;
    var k=c.width/d[0],x=c.getContext('2d');
    var x0=Math.max(0,Math.floor(r.x*k)),y0=Math.max(0,Math.floor((r.base-r.fs*.8)*k)),w=Math.max(1,Math.min(c.width-x0,Math.ceil(r.w*k))),h=Math.max(1,Math.min(c.height-y0,Math.ceil(r.fs*k)));
    var px=x.getImageData(x0,y0,w,h).data,best=999,bc=null;
    for(var i=0;i<px.length;i+=4*Math.max(1,Math.floor(px.length/4/4000))){var l=px[i]*.3+px[i+1]*.59+px[i+2]*.11;if(l<best){best=l;bc=[px[i],px[i+1],px[i+2]];}}
    if(bc&&best<170)res.c='#'+bc.map(function(v){return ('0'+v.toString(16)).slice(-2);}).join('');
    var pts=[[r.x-2,r.base-r.fs*.4],[r.x+r.w+2,r.base-r.fs*.4],[r.x+r.w/2,r.base-r.fs*1.05],[r.x+r.w/2,r.base+r.fs*.35]],acc=[0,0,0],n=0;
    pts.forEach(function(q){var X=Math.round(q[0]*k),Y=Math.round(q[1]*k);if(X<0||Y<0||X>=c.width||Y>=c.height)return;var v=x.getImageData(X,Y,1,1).data;acc[0]+=v[0];acc[1]+=v[1];acc[2]+=v[2];n++;});
    if(n){var bg=acc.map(function(v){return Math.round(v/n);});if(bg[0]*.3+bg[1]*.59+bg[2]*.11>150)res.bg='#'+bg.map(function(v){return ('0'+v.toString(16)).slice(-2);}).join('');}
  }catch(e){}
  return res;
}
async function retext(pi,q){
  var p=D.pages[pi];
  var tol=8*ptPerPx(pi),j=hit(pi,q[0],q[1],tol);if(j>=0&&p.anns[j].t==='text'){select(pi,j);textSheet(pi,null,p.anns[j]);return;}
  if(p.s<0){toast('Auf dieser Seite gibt es keinen PDF-Text. Nimm das Werkzeug „Text“.');return;}
  var runs;try{runs=await runsOf(pi);}catch(e){runs=[];}
  var best=null,ba=1e12;
  runs.forEach(function(r){if(q[0]>=r.x-3&&q[0]<=r.x+r.w+3&&q[1]>=r.base-r.fs*.95&&q[1]<=r.base+r.fs*.35){var ar=r.w*r.fs;if(ar<ba){ba=ar;best=r;}}});
  if(!best){toast(runs.length?'Hier ist kein Text. Tippe genau auf ein Wort.':'Diese Seite hat keinen lesbaren Text (z. B. ein Scan). Nimm „Abdecken“ und „Text“.',5000);return;}
  var col=sampleColors(pi,best),R=Rof(p),s=Math.round(best.fs*10)/10;
  var cv={x:best.x-1.5,y:best.base-best.fs*.98,w:best.w+3,h:best.fs*1.3,c:col.bg};
  textSheet(pi,{x:best.x,y:best.base-s*.8,r:R},null,{txt:best.str,s:s,c:col.c,f:fontKey(pi,best.font),cv:cv});
}

/* ---------- Unterschrift ---------- */
function sigSheet(){
  var sigs=load('fp_sigs',[]);
  if(!sigs.length){sigPad();return;}
  openSheet('<h3>Unterschrift einfügen</h3><div class="sigs">'+sigs.map(function(s,i){return '<button data-sg="'+i+'"><img src="'+s+'" alt="Unterschrift '+(i+1)+'"></button>';}).join('')+'</div>'+
    '<button class="btn wide" id="sgNew">'+ic('plus')+'Neue Unterschrift zeichnen</button>');
  $$('#sheet [data-sg]').forEach(function(b){b.addEventListener('click',function(){var u=sigs[+b.dataset.sg];closeSheet();placeSig(u);});});
  $('#sgNew').addEventListener('click',function(){sigPad();});
}
function sigManage(){
  var sigs=load('fp_sigs',[]);
  openSheet('<h3>Meine Unterschriften</h3>'+(sigs.length?'<div class="sigs">'+sigs.map(function(s,i){return '<button data-sgd="'+i+'"><img src="'+s+'" alt=""><span class="x">'+ic('x')+'</span></button>';}).join('')+'</div><p class="hint">Tippe auf eine Unterschrift, um sie zu löschen.</p>':'<p class="hint">Noch keine gespeichert. Beim Unterschreiben einer PDF kannst du sie für später merken.</p>')+
    '<button class="btn wide" id="sgNew2">'+ic('plus')+'Neue Unterschrift zeichnen</button>');
  $$('#sheet [data-sgd]').forEach(function(b){b.addEventListener('click',async function(){var c=await ask('Unterschrift löschen?','',[{t:'Löschen',v:1,cls:'bad'},{t:'Abbrechen',v:0}]);
    if(c){var l=load('fp_sigs',[]);l.splice(+b.dataset.sgd,1);store('fp_sigs',l);}sigManage();});});
  $('#sgNew2').addEventListener('click',function(){sigPad(true);});
}
function sigPad(onlySave){
  var col='#0b1f66';
  openSheet('<h3>Unterschreiben</h3><p class="hint">Mit dem Finger im Feld unterschreiben. Tipp: Handy quer halten gibt mehr Platz.</p>'+
    '<div class="sigwrap" id="sgW"><div class="base"></div><span>hier unterschreiben</span><canvas id="sgC"></canvas></div>'+
    '<div class="row"><div class="chips" id="sgCol"><button class="sw-c" data-v="#0b1f66" style="background:#0b1f66" aria-pressed="true"></button><button class="sw-c" data-v="#111111" style="background:#111111" aria-pressed="false"></button><button class="sw-c" data-v="#1d4ed8" style="background:#1d4ed8" aria-pressed="false"></button></div><span style="flex:1"></span><button class="btn sm" id="sgClr">'+ic('undo')+'Neu</button></div>'+
    (onlySave?'':'<label class="srow line"><span><b>Für später merken</b><br><small>Dann reicht beim nächsten Mal ein Tipp</small></span><input type="checkbox" class="sw" id="sgKeep" checked></label>')+
    '<button class="btn pri wide" id="sgOk">'+ic('check')+(onlySave?'Speichern':'Einfügen')+'</button>');
  var c=$('#sgC'),w=$('#sgW'),dpr=Math.min(window.devicePixelRatio||1,3),strokes=[],cur=null;
  function size(){var rc=w.getBoundingClientRect();c.width=Math.round(rc.width*dpr);c.height=Math.round(rc.height*dpr);redraw();}
  function redraw(){var x=c.getContext('2d');x.clearRect(0,0,c.width,c.height);x.lineCap='round';x.lineJoin='round';
    strokes.forEach(function(s){x.strokeStyle=col;x.lineWidth=2.6*dpr;x.beginPath();s.forEach(function(q,i){if(i)x.lineTo(q[0]*dpr,q[1]*dpr);else x.moveTo(q[0]*dpr,q[1]*dpr);});if(s.length===1)x.lineTo(s[0][0]*dpr+.1,s[0][1]*dpr);x.stroke();});
    $('span',w).style.display=strokes.length?'none':'';}
  setTimeout(size,320);
  function P(e){var rc=c.getBoundingClientRect();return [e.clientX-rc.left,e.clientY-rc.top];}
  c.addEventListener('pointerdown',function(e){e.preventDefault();try{c.setPointerCapture(e.pointerId);}catch(x){}cur=[P(e)];strokes.push(cur);redraw();});
  c.addEventListener('pointermove',function(e){if(!cur)return;(e.getCoalescedEvents?e.getCoalescedEvents():[e]).forEach(function(ev){cur.push(P(ev));});redraw();});
  c.addEventListener('pointerup',function(){cur=null;});c.addEventListener('pointercancel',function(){cur=null;});
  $$('#sgCol [data-v]').forEach(function(b){b.addEventListener('click',function(){col=b.dataset.v;$$('#sgCol [data-v]').forEach(function(x){x.setAttribute('aria-pressed',x===b);});redraw();});});
  $('#sgClr').addEventListener('click',function(){strokes=[];redraw();});
  $('#sgOk').addEventListener('click',function(){
    if(!strokes.length){toast('Bitte zuerst unterschreiben.');return;}
    var x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;strokes.forEach(function(s){s.forEach(function(q){x0=Math.min(x0,q[0]);y0=Math.min(y0,q[1]);x1=Math.max(x1,q[0]);y1=Math.max(y1,q[1]);});});
    var pad=4,sc=3,o=document.createElement('canvas');o.width=Math.ceil((x1-x0+2*pad)*sc);o.height=Math.ceil((y1-y0+2*pad)*sc);
    var x=o.getContext('2d');x.lineCap='round';x.lineJoin='round';x.strokeStyle=col;x.lineWidth=2.6*sc;
    strokes.forEach(function(s){x.beginPath();s.forEach(function(q,i){var X=(q[0]-x0+pad)*sc,Y=(q[1]-y0+pad)*sc;if(i)x.lineTo(X,Y);else x.moveTo(X,Y);});if(s.length===1)x.lineTo((s[0][0]-x0+pad)*sc+.1,(s[0][1]-y0+pad)*sc);x.stroke();});
    var u=o.toDataURL('image/png'),keep=onlySave||($('#sgKeep')&&$('#sgKeep').checked);
    if(keep){var l=load('fp_sigs',[]);l.unshift(u);if(l.length>6)l.length=6;if(!store('fp_sigs',l))toast('Unterschrift konnte nicht gemerkt werden (Speicher voll).');}
    closeSheet();if(onlySave){sigManage();return;}placeSig(u);
  });
}
function imgSize(u){return new Promise(function(r){var i=new Image();i.onload=function(){r([i.naturalWidth,i.naturalHeight]);};i.onerror=function(){r([300,100]);};i.src=u;});}
async function placeSig(u){var wh=await imgSize(u),id=uid();D.imgs[id]={u:u,t:'png',w:wh[0],h:wh[1]};placeImg(id,.34,'Unterschrift eingefügt – zum Verschieben ziehen, rechts unten größer/kleiner.');}
function placeImg(id,frac,msg){
  var pi=S.cur,p=D.pages[pi],R=Rof(p),d=dims(p,R),im=D.imgs[id];
  var w=d[0]*frac,h=w*im.h/im.w;if(h>d[1]*.5){h=d[1]*.5;w=h*im.w/im.h;}
  var el=S.els[pi],rc=el.getBoundingClientRect(),wr=wrap.getBoundingClientRect();
  var cy=((wr.top+wr.bottom)/2-rc.top)/rc.height*d[1],cx=((wr.left+wr.right)/2-rc.left)/rc.width*d[0];
  cx=clamp(cx,w/2,d[0]-w/2);cy=clamp(cy,h/2,d[1]-h/2);
  pushUndo();p.anns.push({t:'img',r:R,x:cx-w/2,y:cy-h/2,w:w,h:h,id:id});drawOv(pi);select(pi,p.anns.length-1);
  if(msg)toast(msg,4500);
}
async function addImage(){
  var c=await ask('Bild einfügen','',[{t:'Foto aufnehmen',v:'cam'},{t:'Aus der Galerie',v:'gal',cls:'pri'}]);if(!c)return;
  var fs=await pickImages(c==='cam');if(!fs.length)return;
  try{busy(true,'Bild wird eingelesen …');var id=await readImage(fs[0]);busy(false);placeImg(id,.6);}catch(e){busy(false);toast(errText(e));}
}

/* ---------- Formular ---------- */
function fieldPages(f){var out=[];D.pages.forEach(function(p,i){if(p.s!==0)return;f.ws.forEach(function(w){if(w.page===p.i)out.push([i,w]);});});return out;}
async function fieldBoxes(i){
  var p=D.pages[i],el=S.els[i];if(!el)return;var pg=await getPage(D.srcs[0],p.i),v=pg.getViewport({scale:1,rotation:Rof(p)}),d=dims(p,Rof(p));
  $$('.fld',el).forEach(function(f){f.remove();});
  D.fields.forEach(function(f){f.ws.forEach(function(w){if(w.page!==p.i)return;var r=v.convertToViewportRectangle(w.rect),x=Math.min(r[0],r[2]),y=Math.min(r[1],r[3]);
    var b=document.createElement('div');b.className='fld';b.style.left=(x/d[0]*100)+'%';b.style.top=(y/d[1]*100)+'%';b.style.width=(Math.abs(r[2]-r[0])/d[0]*100)+'%';b.style.height=(Math.abs(r[3]-r[1])/d[1]*100)+'%';el.appendChild(b);});});
}
async function formAt(pi,q){
  var p=D.pages[pi];if(p.s!==0)return;var pg=await getPage(D.srcs[0],p.i),v=pg.getViewport({scale:1,rotation:Rof(p)}),pt=v.convertToPdfPoint(q[0],q[1]),tol=4;
  var f=D.fields.find(function(f){return f.ws.some(function(w){return w.page===p.i&&pt[0]>=Math.min(w.rect[0],w.rect[2])-tol&&pt[0]<=Math.max(w.rect[0],w.rect[2])+tol&&pt[1]>=Math.min(w.rect[1],w.rect[3])-tol&&pt[1]<=Math.max(w.rect[1],w.rect[3])+tol;});});
  if(f)formSheet([f]);else toast('Kein Feld hier. Felder sind blau umrandet.');
}
function fval(f){return Object.prototype.hasOwnProperty.call(D.form,f.name)?D.form[f.name]:f.orig;}
function formSheet(list){
  list=list||D.fields;
  var h='<h3>'+(list.length===1?esc(list[0].label):'Formular ausfüllen')+'</h3>'+(list.length>1?'<p class="hint">'+list.length+' Felder</p>':'')+'<div class="fieldlist">';
  list.forEach(function(f,i){var v=fval(f),lb=list.length===1?'':esc(f.label);
    if(f.type==='checkbox')h+='<label class="srow line"><b>'+(lb||'Angekreuzt')+'</b><input type="checkbox" class="sw" data-f="'+i+'"'+(v?' checked':'')+'></label>';
    else if(f.type==='radiobutton')h+='<div class="fl"><span>'+(lb||'Auswahl')+'</span><div class="chips" data-f="'+i+'" data-rv="'+esc(v)+'">'+f.opts.map(function(o){return '<button class="chip" data-v="'+esc(o)+'" aria-pressed="'+(o===v)+'">'+esc(o)+'</button>';}).join('')+'</div></div>';
    else if(f.type==='combobox'||f.type==='listbox')h+='<label class="fl"><span>'+(lb||'Auswahl')+'</span><select data-f="'+i+'"><option value=""></option>'+f.opts.map(function(o){return '<option value="'+esc(o.v)+'"'+(o.v===v?' selected':'')+'>'+esc(o.t)+'</option>';}).join('')+'</select></label>';
    else h+='<label class="fl"><span>'+(lb||'Text')+'</span>'+(f.multi?'<textarea data-f="'+i+'">'+esc(v)+'</textarea>':'<input type="text" data-f="'+i+'" value="'+esc(v)+'">')+'</label>';
  });
  h+='</div><button class="btn pri wide" id="fmOk">'+ic('check')+'Übernehmen</button>';
  openSheet(h);
  $$('#sheet .chips[data-rv]').forEach(function(g){$$('[data-v]',g).forEach(function(b){b.addEventListener('click',function(){var on=b.getAttribute('aria-pressed')!=='true';$$('[data-v]',g).forEach(function(x){x.setAttribute('aria-pressed','false');});b.setAttribute('aria-pressed',String(on));g.dataset.rv=on?b.dataset.v:'';});});});
  if(list.length===1){var fi=$('#sheet [data-f]');if(fi&&(fi.tagName==='INPUT'&&fi.type==='text'||fi.tagName==='TEXTAREA'))setTimeout(function(){try{fi.focus();}catch(e){}},280);}
  $('#fmOk').addEventListener('click',function(){
    var nv={},any=false;
    $$('#sheet [data-f]').forEach(function(el){var f=list[+el.dataset.f],v;
      if(el.classList.contains('chips'))v=el.dataset.rv||'';else if(el.type==='checkbox')v=el.checked;else v=el.value;
      if(v!==fval(f)){nv[f.name]=v;any=true;}});
    closeSheet();if(!any)return;
    pushUndo();Object.keys(nv).forEach(function(k){D.form[k]=nv[k];});applyFormDisplay();
  });
}
function applyFormDisplay(){
  if(!D||!D.fields||!D.fields.length||!D.srcs[0])return;
  var st=D.srcs[0].js.annotationStorage;
  D.fields.forEach(function(f){var v=fval(f);f.ws.forEach(function(w){try{
    if(f.type==='checkbox')st.setValue(w.id,{value:!!v});
    else if(f.type==='radiobutton')st.setValue(w.id,{value:String(w.ev)===String(v)});
    else st.setValue(w.id,{value:v});}catch(e){}});});
  D.fver=(D.fver||0)+1;vis();
}

/* ---------- Seiten-Uebersicht ---------- */
var thumbCache={},tq=[],tBusy=false;
function showPages(){if(!D)return;S.pgSel=S.pgSel||[];closeSheet();$('#pg').hidden=false;renderGrid();}
function closePages(){$('#pg').hidden=true;S.pgSel=[];layout(true);updBar();}
function renderGrid(){
  var g=$('#pgGrid'),sel=S.pgSel;
  $('#pgTitle').textContent=sel.length?sel.length+' ausgewählt':D.pages.length+(D.pages.length===1?' Seite':' Seiten');
  $('#pgAll').textContent=sel.length===D.pages.length?'Keine':'Alle';
  g.innerHTML=D.pages.map(function(p,i){return '<button class="tc" data-pgi="'+i+'" aria-pressed="'+(sel.indexOf(p.k)>=0)+'"><span class="tb"></span><small>'+(i+1)+'</small><span class="ck">'+ic('check')+'</span>'+(p.s<0&&!p.anns.some(function(a){return a.lock;})?'<span class="badge">neu</span>':'')+'</button>';}).join('');
  $$('.tc',g).forEach(function(b){var i=+b.dataset.pgi;b.addEventListener('click',function(){var k=D.pages[i].k,j=S.pgSel.indexOf(k);if(j>=0)S.pgSel.splice(j,1);else S.pgSel.push(k);
    b.setAttribute('aria-pressed',j<0);updPgBar();$('#pgTitle').textContent=S.pgSel.length?S.pgSel.length+' ausgewählt':D.pages.length+' Seiten';$('#pgAll').textContent=S.pgSel.length===D.pages.length?'Keine':'Alle';});
    thumbFor(i,$('.tb',b));});
  updPgBar();
}
function updPgBar(){var n=S.pgSel.length,dis=n?'':' disabled';
  $('#pgBar').innerHTML=
    '<button data-act="pg-op" data-op="show"'+(n===1?'':' disabled')+'>'+ic('open')+'Anzeigen</button>'+
    '<button data-act="pg-op" data-op="rot"'+dis+'>'+ic('rotate')+'Drehen</button>'+
    '<button data-act="pg-op" data-op="left"'+dis+'>'+ic('left')+'Nach vorn</button>'+
    '<button data-act="pg-op" data-op="right"'+dis+'>'+ic('right')+'Nach hinten</button>'+
    '<button data-act="pg-op" data-op="dup"'+dis+'>'+ic('copy')+'Doppeln</button>'+
    '<button data-act="pg-op" data-op="ext"'+dis+'>'+ic('scissors')+'Herauslösen</button>'+
    '<button class="del" data-act="pg-op" data-op="del"'+dis+'>'+ic('trash')+'Löschen</button>';
}
function thumbKey(p){return p.k+'|'+Rof(p)+'|'+JSON.stringify(p.anns).length+'|'+(D.fver||0);}
function thumbFor(i,box){var p=D.pages[i],k=thumbKey(p);if(thumbCache[k]){box.appendChild(thumbCache[k]);return;}
  box.dataset.tk=k;tq.push([i,box,k]);tpump();}
async function tpump(){if(tBusy)return;tBusy=true;
  try{while(tq.length){var it=tq.shift(),i=it[0],box=it[1],k=it[2];if(!box.isConnected||$('#pg').hidden)continue;
    try{var c=await makeThumb(D.pages[i]);thumbCache[k]=c;if(box.isConnected&&box.dataset.tk===k){box.innerHTML='';box.appendChild(c);}}catch(e){}}}
  finally{tBusy=false;}}
async function makeThumb(p){
  var R=Rof(p),d=dims(p,R),s=Math.min(200/d[0],260/d[1])*Math.min(window.devicePixelRatio||1,2),c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(d[0]*s));c.height=Math.max(1,Math.round(d[1]*s));
  var x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);
  if(p.s>=0){var pg=await getPage(D.srcs[p.s],p.i);await pg.render({canvasContext:x,viewport:pg.getViewport({scale:s,rotation:R}),annotationMode:pdfjsLib.AnnotationMode.ENABLE_STORAGE}).promise;}
  if(p.anns.length){var svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+d[0]+' '+d[1]+'" width="'+c.width+'" height="'+c.height+'">'+overlaySvg(p)+'</svg>';
    await new Promise(function(r){var im=new Image();im.onload=function(){x.drawImage(im,0,0,c.width,c.height);r();};im.onerror=r;im.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);});}
  c.style.width=Math.round(c.width/Math.min(window.devicePixelRatio||1,2))+'px';
  return c;
}
async function pgOp(op){
  var sel=S.pgSel,idx=D.pages.map(function(p,i){return sel.indexOf(p.k)>=0?i:-1;}).filter(function(i){return i>=0;});if(!idx.length)return;
  if(op==='show'){var i0=idx[0];closePages();setTimeout(function(){var el=S.els[i0];if(el)wrap.scrollTop=el.offsetTop-8;},60);return;}
  if(op==='ext'){await extract(idx);return;}
  if(op==='del'){if(idx.length>=D.pages.length){toast('Mindestens eine Seite muss bleiben.');return;}
    var c=await ask(idx.length===1?'Seite löschen?':idx.length+' Seiten löschen?','Mit „Rückgängig“ im Editor kannst du das zurückholen.',[{t:'Löschen',v:1,cls:'bad'},{t:'Abbrechen',v:0}]);if(!c)return;
    pushUndo();D.pages=D.pages.filter(function(p){return sel.indexOf(p.k)<0;});S.pgSel=[];}
  else{pushUndo();
    if(op==='rot')idx.forEach(function(i){D.pages[i].rot=(D.pages[i].rot+90)%360;});
    else if(op==='dup'){for(var j=idx.length-1;j>=0;j--){var cp=JSON.parse(JSON.stringify(D.pages[idx[j]]));cp.k=uid();D.pages.splice(idx[j]+1,0,cp);}}
    else if(op==='left'){if(idx[0]===0){toast('Ist schon ganz vorne.');S.undo.pop();return;}idx.forEach(function(i){var t=D.pages[i-1];D.pages[i-1]=D.pages[i];D.pages[i]=t;});}
    else if(op==='right'){if(idx[idx.length-1]===D.pages.length-1){toast('Ist schon ganz hinten.');S.undo.pop();return;}for(var k=idx.length-1;k>=0;k--){var i2=idx[k],t2=D.pages[i2+1];D.pages[i2+1]=D.pages[i2];D.pages[i2]=t2;}}
  }
  renderGrid();updBar();
}
async function pgAdd(){
  var c=await ask('Seiten hinzufügen','Kommt hinter die ausgewählte Seite – sonst ans Ende.',[{t:'Leere Seite',v:'blank'},{t:'PDF anhängen',v:'pdf',cls:'pri'},{t:'Foto oder Bild als Seite',v:'img'}]);if(!c)return;
  var at=D.pages.length;D.pages.forEach(function(p,i){if(S.pgSel.indexOf(p.k)>=0)at=i+1;});
  var add=[];
  try{
    if(c==='blank'){var ref=D.pages[Math.max(0,at-1)],d=dims(ref,Rof(ref));add=[blankPage(d[0],d[1])];}
    else if(c==='pdf'){var fs=await pickPdfs(true);if(!fs.length)return;busy(true,'PDF wird angehängt …');
      for(var i=0;i<fs.length;i++){var s=await loadSrc(fs[i].bytes,fs[i].name);D.srcs.push(s);add=add.concat(await pagesOf(D.srcs.length-1,s));}busy(false);}
    else{var ims=await pickImages(false);if(!ims.length)return;busy(true,'Bilder werden eingelesen …');for(var j=0;j<ims.length;j++){var id=await readImage(ims[j]);add.push(imagePage(id));}busy(false);}
  }catch(e){busy(false);if(errText(e)!=='abgebrochen')toast('Hinzufügen fehlgeschlagen: '+errText(e).slice(0,100),5000);return;}
  pushUndo();Array.prototype.splice.apply(D.pages,[at,0].concat(add));S.pgSel=add.map(function(p){return p.k;});renderGrid();updBar();
  toast(add.length+(add.length===1?' Seite':' Seiten')+' hinzugefügt.');
  setTimeout(function(){var el=$('#pgGrid [data-pgi="'+at+'"]');if(el)el.scrollIntoView({block:'center'});},80);
}
async function extract(idx){
  try{busy(true,'Seiten werden herausgelöst …');var bytes=await buildPdf(idx);busy(false);
    var name=baseName(D.name)+' - Seite '+(idx.length===1?idx[0]+1:(idx[0]+1)+'-'+(idx[idx.length-1]+1))+'.pdf';
    var c=await ask(idx.length+(idx.length===1?' Seite':' Seiten')+' als neue PDF','Größe: '+mb(bytes.length),[{t:'In Download speichern',v:'save',cls:'pri'},{t:'Teilen',v:'share'},{t:'Drucken',v:'print'}]);
    if(c==='save'){var r=await saveDownload(bytes,name);toast('Gespeichert unter '+r.folder,5000);remember(bytes,{name:r.name||name,uri:r.uri||'',canWrite:isNative()});}
    else if(c==='share')await shareFiles([{bytes:bytes,name:name}]);
    else if(c==='print')await printBytes(bytes,name,idx.length);
  }catch(e){busy(false);toast('Herauslösen fehlgeschlagen: '+errText(e).slice(0,120),5000);}
}

/* ---------- PDF bauen (Speichern, Drucken, Teilen) ---------- */
function hasChanges(){if(!D||D.srcs.length!==1)return true;if(Object.keys(D.form).length)return true;
  return D.pages.length!==D.srcs[0].n||D.pages.some(function(p,i){return p.s!==0||p.i!==i||p.rot||p.anns.length;});}
function applyForm(lib){
  var f;try{f=lib.getForm();}catch(e){return;}
  Object.keys(D.form).forEach(function(name){var v=D.form[name];try{var fl=f.getField(name);
    if(fl instanceof L.PDFTextField){fl.setText(String(v));}
    else if(fl instanceof L.PDFCheckBox){if(v)fl.check();else fl.uncheck();}
    else if(fl instanceof L.PDFRadioGroup){if(v)fl.select(String(v));else fl.clear();}
    else if(fl instanceof L.PDFDropdown||fl instanceof L.PDFOptionList){if(v)fl.select(String(v));else fl.clear();}
  }catch(e){}});
}
async function rasterPage(out,p){
  var src=D.srcs[p.s],pg=await getPage(src,p.i),v1=pg.getViewport({scale:1,rotation:p.base}),s=2;
  if(v1.width*v1.height*s*s>12e6)s=Math.sqrt(12e6/(v1.width*v1.height));
  var vp=pg.getViewport({scale:s,rotation:p.base}),c=document.createElement('canvas');c.width=Math.round(vp.width);c.height=Math.round(vp.height);
  var x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);
  await pg.render({canvasContext:x,viewport:vp,annotationMode:pdfjsLib.AnnotationMode.ENABLE_STORAGE}).promise;
  var blob=await new Promise(function(r){c.toBlob(r,'image/jpeg',.9);}),im=await out.embedJpg(new Uint8Array(await blob.arrayBuffer()));c.width=c.height=0;
  var np=out.addPage([v1.width,v1.height]);np.drawImage(im,{x:0,y:0,width:v1.width,height:v1.height});return np;
}
async function buildPdf(only){
  await initFonts();
  var list=only?only.map(function(i){return D.pages[i];}):D.pages;
  var libs={},raster={},formCh=Object.keys(D.form).length>0;
  var used=[];list.forEach(function(p){if(p.s>=0&&used.indexOf(p.s)<0)used.push(p.s);});
  for(var u=0;u<used.length;u++){var s=used[u],src=D.srcs[s];
    if(src.pw){raster[s]=1;continue;}
    try{libs[s]=await L.PDFDocument.load(src.bytes,{updateMetadata:false});if(s===0&&formCh)applyForm(libs[s]);}catch(e){raster[s]=1;}}
  if(Object.keys(raster).length)toast('Hinweis: Eine Datei ist geschützt – ihre Seiten werden als Bild gespeichert.',6000);
  var out,outPages=[],inPlace=!only&&D.srcs.length===1&&libs[0]&&list.length===libs[0].getPageCount()&&list.every(function(p,i){return p.s===0&&p.i===i;});
  if(inPlace){out=libs[0];outPages=out.getPages();}
  else{
    out=await L.PDFDocument.create();
    if(libs[0]&&formCh){try{libs[0].getForm().flatten();}catch(e){}}
    var copied={};
    for(var k in libs){var want=list.filter(function(p){return p.s===+k;}).map(function(p){return p.i;});if(want.length)copied[k]=await out.copyPages(libs[k],want);}
    var ptr={};
    for(var j=0;j<list.length;j++){var p=list[j];
      if(p.s<0)outPages.push(out.addPage([p.w0,p.h0]));
      else if(raster[p.s])outPages.push(await rasterPage(out,p));
      else{ptr[p.s]=ptr[p.s]||0;outPages.push(out.addPage(copied[p.s][ptr[p.s]++]));}}
  }
  var fonts={},imgs={};
  async function font(f){if(!fonts[f])fonts[f]=await out.embedFont(L.StandardFonts[(FONTS[f]||FONTS.helv)[1]]);return fonts[f];}
  async function img(id){if(!imgs[id]){var im=D.imgs[id],b=bytesFromB64(im.u.split(',')[1]);imgs[id]=im.t==='png'?await out.embedPng(b):await out.embedJpg(b);}return imgs[id];}
  for(var n=0;n<list.length;n++){
    var pp=list[n],op=outPages[n],kind=pp.s<0?'new':(raster[pp.s]?'new':'pdf');
    op.setRotation(L.degrees(kind==='pdf'?(pp.base+pp.rot)%360:pp.rot));
    if(!pp.anns.length)continue;
    var groups={};pp.anns.forEach(function(a){(groups[a.r]=groups[a.r]||[]).push(a);});
    for(var rs in groups){var r=+rs,H=dims(pp,r)[1],Fr=[1,0,0,-1,0,H],M;
      if(kind==='pdf'){var pg=await getPage(D.srcs[pp.s],pp.i);M=mmul(minv(pg.getViewport({scale:1,rotation:r}).transform),Fr);}
      else{var b=pp.s<0?0:pp.base,Hb=dims(pp,b)[1];M=mmul([1,0,0,-1,0,Hb],mmul(rotM(pp,r,b),Fr));}
      op.pushOperators(L.pushGraphicsState(),L.concatTransformationMatrix(M[0],M[1],M[2],M[3],M[4],M[5]),L.setLineJoin(L.LineJoinStyle.Round));
      for(var q=0;q<groups[rs].length;q++)await drawAnn(op,groups[rs][q],H,font,img);
      op.pushOperators(L.popGraphicsState());
    }
  }
  if(!inPlace){try{out.setTitle(baseName(D.name));out.setProducer('Fox PDF');out.setCreator('Fox PDF');}catch(e){}}
  try{return await out.save();}catch(e){return await out.save({updateFieldAppearances:false});}
}
async function drawAnn(pg,a,H,font,img){
  var col=hex2rgb(a.c),Rd=L.LineCapStyle.Round;
  if(a.t==='ink'){var o={x:0,y:H,borderColor:col,borderWidth:a.w,borderLineCap:Rd};if(a.m){o.borderOpacity=.42;o.blendMode=L.BlendMode.Multiply;}pg.drawSvgPath(pathD(a.pts),o);return;}
  if(a.t==='text'){if(a.cv)pg.drawRectangle({x:a.cv.x,y:H-a.cv.y-a.cv.h,width:a.cv.w,height:a.cv.h,color:hex2rgb(a.cv.c)});
    var f=await font(a.f);lines(a).forEach(function(l,i){if(!l)return;pg.drawText(safeText(a.f,l),{x:a.x,y:H-(a.y+a.s*.8+i*a.s*1.2),size:a.s,font:f,color:col});});return;}
  if(a.t==='cover'){pg.drawRectangle({x:a.x,y:H-a.y-a.h,width:a.w,height:a.h,color:col});return;}
  if(a.t==='shape'){
    if(a.k==='rect')pg.drawRectangle({x:a.x,y:H-a.y-a.h,width:a.w,height:a.h,borderColor:col,borderWidth:a.w2});
    else if(a.k==='oval')pg.drawEllipse({x:a.x+a.w/2,y:H-a.y-a.h/2,xScale:a.w/2,yScale:a.h/2,borderColor:col,borderWidth:a.w2});
    else pg.drawSvgPath('M'+a.x1+' '+a.y1+'L'+a.x2+' '+a.y2+(a.k==='arrow'?arrowHead(a):''),{x:0,y:H,borderColor:col,borderWidth:a.w,borderLineCap:Rd});
    return;}
  if(a.t==='stamp'){if(a.k==='dot')pg.drawCircle({x:a.x+a.s/2,y:H-a.y-a.s/2,size:a.s*.22,color:col});
    else pg.drawSvgPath(stampD(a),{x:0,y:H,borderColor:col,borderWidth:a.s*.13,borderLineCap:Rd});return;}
  if(a.t==='img'){var im=await img(a.id);pg.drawImage(im,{x:a.x,y:H-a.y-a.h,width:a.w,height:a.h});}
}
async function outBytes(){return hasChanges()?await buildPdf():D.srcs[0].bytes;}

/* ---------- Speichern, Drucken, Teilen ---------- */
function saveSheet(){
  var canOver=D.canWrite&&D.uri&&isNative();
  openSheet('<h3>Speichern</h3><label class="fl"><span>Dateiname</span><input type="text" id="svName" value="'+esc(baseName(D.name))+'"></label>'+
    (canOver?sAct('sv-over','save','Original überschreiben','Änderungen direkt in die geöffnete Datei'):'')+
    sAct('sv-copy','save',canOver?'Als neue Datei speichern':'Speichern','Download › Fox PDF')+
    (isNative()?sAct('sv-as','folder','Speichern unter …','Ort selbst wählen, z. B. Google Drive'):'')+
    sAct('sv-share','share','Teilen','Per Mail, WhatsApp und Co. senden'));
}
async function doSave(kind){
  var name=pdfName(($('#svName')&&$('#svName').value)||D.name);closeSheet();
  try{busy(true,'PDF wird erstellt …');var bytes=await buildPdf();busyText('Wird gespeichert …');
    if(kind==='share'){busy(false);await shareFiles([{bytes:bytes,name:name}]);return;}
    var r={};
    if(kind==='over'){await saveOverwrite(bytes,D.uri,name);toast('Original gespeichert.');}
    else if(kind==='as'){r=await saveAsUri(bytes,name);D.uri=r.uri||'';D.canWrite=!!r.canWrite;name=r.name||name;toast('Gespeichert: '+name);}
    else{r=await saveDownload(bytes,name);D.uri=r.uri||'';D.canWrite=isNative()&&!!r.uri;name=r.name||name;toast('Gespeichert unter '+r.folder+' als „'+name+'“',5500);}
    D.name=name;S.dirty=false;updBar();busy(false);
    D.recentId=await remember(bytes,{name:name,uri:D.uri,canWrite:D.canWrite},D.recentId);
  }catch(e){busy(false);var m=errText(e);if(/abgebrochen/i.test(m))return;toast('Speichern fehlgeschlagen: '+m.slice(0,140),6000);}
}
async function doPrint(){
  try{busy(true,'Druck wird vorbereitet …');var b=await outBytes();busy(false);await printBytes(b,D.name,D.pages.length);}
  catch(e){busy(false);toast('Drucken fehlgeschlagen: '+errText(e).slice(0,140),6000);}
}
function moreSheet(){
  openSheet('<h3>'+esc(D.name)+'</h3>'+
    sAct('ed-share','share','Teilen','Bearbeitete PDF senden')+
    sAct('ed-pages','pages','Seiten ordnen','Drehen, löschen, verschieben, anhängen')+
    (D.fields.length?sAct('ed-formall','form','Formular ausfüllen',D.fields.length+' Felder'):'')+
    sAct('ed-rename','edit','Umbenennen','')+
    (isNative()?sAct('ed-openwith','ext','Mit anderer App öffnen','z. B. zum Ansehen'):'')+
    sAct('ed-close','x','Schließen',''));
}
async function closeEd(force){
  if(!D)return true;
  if(S.dirty&&!force){var c=await ask('Änderungen speichern?','Du hast Änderungen, die noch nicht gespeichert sind.',[{t:'Speichern',v:'save',cls:'pri'},{t:'Nicht speichern',v:'drop',cls:'bad'},{t:'Weiter bearbeiten',v:null}]);
    if(c==='save'){saveSheet();return false;}if(c!=='drop')return false;}
  $('#ed').hidden=true;$('#pg').hidden=true;freeDoc();pgs.innerHTML='';S.els=[];thumbCache={};S.sel=null;render();return true;
}
async function closeQuiet(){if(!D||$('#ed').hidden){freeDoc();return true;}return await closeEd(false);}
function delSel(){var a=selA();if(!a)return;pushUndo();D.pages[S.sel.p].anns.splice(S.sel.a,1);var pi=S.sel.p;S.sel=null;drawOv(pi);renderSel();renderOpts();}

/* ---------- Klicks im Editor ---------- */
var acts={tool:1,undo:1,redo:1,zin:1,zout:1,'pg-close':1,'pg-all':1,'pg-add':1,'pg-op':1,'sel-done':1,'sel-edit':1,'sel-color':1,'sel-dup':1,'sel-del':1,
  'opt-tf':1,'opt-tc':1,'opt-pc':1,'opt-mc':1,'opt-sk':1,'opt-sc':1,'opt-cc':1,'opt-stk':1,'opt-stc':1,'sv-over':1,'sv-copy':1,'sv-as':1,'sv-share':1};
function pressIn(b){$$('[data-act="'+b.dataset.act+'"]',b.parentNode).forEach(function(x){x.setAttribute('aria-pressed',x===b);});}
async function act(a,b){
  var v=b.dataset.v;
  switch(a){
    case 'tool':setTool(b.dataset.t);break;
    case 'undo':undo();break;case 'redo':redo();break;
    case 'zin':zoomStep(1);break;case 'zout':zoomStep(-1);break;
    case 'ed-close':closeSheet();closeEd(false);break;
    case 'ed-save':saveSheet();break;
    case 'ed-print':closeSheet();doPrint();break;
    case 'ed-more':moreSheet();break;
    case 'ed-share':closeSheet();try{busy(true,'PDF wird erstellt …');var bb=await outBytes();busy(false);await shareFiles([{bytes:bb,name:D.name}]);}catch(e){busy(false);toast(errText(e));}break;
    case 'ed-pages':showPages();break;
    case 'ed-formall':closeSheet();formSheet();break;
    case 'ed-infox':D.infoX=1;info();break;
    case 'ed-rename':{closeSheet();var n=await prompt2('Umbenennen','Dateiname',baseName(D.name),'Übernehmen');if(n&&n.trim()){D.name=pdfName(n);updBar();}break;}
    case 'ed-openwith':closeSheet();try{busy(true,'PDF wird erstellt …');var ob=await outBytes(),path=await toNative(ob,D.name);busy(false);await plug('FoxPdf').openWith({path:path});}catch(e){busy(false);toast(errText(e));}break;
    case 'sv-over':doSave('over');break;case 'sv-copy':doSave('copy');break;case 'sv-as':doSave('as');break;case 'sv-share':doSave('share');break;
    case 'pg-close':closePages();break;
    case 'pg-all':S.pgSel=S.pgSel.length===D.pages.length?[]:D.pages.map(function(p){return p.k;});renderGrid();break;
    case 'pg-add':pgAdd();break;
    case 'pg-op':pgOp(b.dataset.op);break;
    case 'sel-done':select(0,-1);break;
    case 'sel-edit':{var sa=selA();if(sa)textSheet(S.sel.p,null,sa);break;}
    case 'sel-color':{var ca=selA();if(!ca)break;pushUndo();ca.c=v;drawOv(S.sel.p);pressIn(b);break;}
    case 'sel-dup':{var da=selA();if(!da)break;pushUndo();var cp=JSON.parse(JSON.stringify(da));cp.lock=false;delete cp.cv;moveA(cp,12,12);var pp=D.pages[S.sel.p];pp.anns.push(cp);drawOv(S.sel.p);select(S.sel.p,pp.anns.length-1);break;}
    case 'sel-del':delSel();break;
    case 'opt-tf':OPT.text.f=v;saveOpt();pressIn(b);break;
    case 'opt-tc':OPT.text.c=v;saveOpt();pressIn(b);break;
    case 'opt-pc':OPT.pen.c=v;saveOpt();pressIn(b);break;
    case 'opt-mc':OPT.mark.c=v;saveOpt();pressIn(b);break;
    case 'opt-sk':OPT.shape.k=v;saveOpt();pressIn(b);break;
    case 'opt-sc':OPT.shape.c=v;saveOpt();pressIn(b);break;
    case 'opt-cc':OPT.cover.c=v;saveOpt();pressIn(b);break;
    case 'opt-stk':OPT.stamp.k=v;saveOpt();pressIn(b);break;
    case 'opt-stc':OPT.stamp.c=v;saveOpt();pressIn(b);break;
  }
}
function back(){
  if(!$('#pg').hidden){closePages();return true;}
  if(!$('#ed').hidden){if(S.sel){select(0,-1);return true;}closeEd(false);return true;}
  return false;
}

return {open:open,openMany:openMany,openImages:openImages,openBlank:openBlank,showPages:showPages,closeQuiet:closeQuiet,back:back,act:act,acts:acts,
  sigManage:sigManage,_dbg:function(){return {D:D,S:S,buildPdf:buildPdf};}};
})();
