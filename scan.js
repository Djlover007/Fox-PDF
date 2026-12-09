'use strict';
/* ================= Fox PDF – Scanner =================
   Foto eines Blatts: Ecken finden (oder selbst ziehen), Perspektive geraderuecken,
   Filter (Verbessert, Grau, Schwarz-Weiss), drehen. Liefert fertige JPG-Bilder. */
var Scan=(function(){

function loadImg(o){return new Promise(function(res,rej){
  var url=URL.createObjectURL(new Blob([o.bytes],{type:o.type||'image/jpeg'})),im=new Image();
  im.onload=function(){res(im);setTimeout(function(){URL.revokeObjectURL(url);},2000);};
  im.onerror=function(){URL.revokeObjectURL(url);rej(new Error('Bild nicht lesbar'));};
  im.src=url;});}
function canvasOf(src,max){var w=src.naturalWidth||src.width,h=src.naturalHeight||src.height,k=Math.min(1,max/Math.max(w,h));
  var c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*k));c.height=Math.max(1,Math.round(h*k));
  c.getContext('2d').drawImage(src,0,0,c.width,c.height);return c;}

/* ---------- Ecken erkennen ---------- */
function detect(c){
  var w=c.width,h=c.height,n=w*h,d=c.getContext('2d').getImageData(0,0,w,h).data,g=new Float32Array(n),t=new Float32Array(n),i,x,y;
  for(i=0;i<n;i++)g[i]=d[i*4]*.299+d[i*4+1]*.587+d[i*4+2]*.114;
  function blur(a,b){var r=2;for(y=0;y<h;y++){var s=0,row=y*w;for(x=-r;x<=r;x++)s+=a[row+Math.min(w-1,Math.max(0,x))];
      for(x=0;x<w;x++){b[row+x]=s/(2*r+1);s+=a[row+Math.min(w-1,x+r+1)]-a[row+Math.max(0,x-r)];}}
    for(x=0;x<w;x++){var s2=0;for(y=-r;y<=r;y++)s2+=b[Math.min(h-1,Math.max(0,y))*w+x];
      for(y=0;y<h;y++){a[y*w+x]=s2/(2*r+1);s2+=b[Math.min(h-1,y+r+1)*w+x]-b[Math.max(0,y-r)*w+x];}}}
  blur(g,t);blur(g,t);
  var hist=new Float64Array(256);for(i=0;i<n;i++)hist[Math.min(255,Math.max(0,Math.round(g[i])))]++;
  var sum=0;for(i=0;i<256;i++)sum+=i*hist[i];
  var sB=0,wB=0,best=0,th=128;for(i=0;i<256;i++){wB+=hist[i];if(!wB)continue;var wF=n-wB;if(!wF)break;sB+=i*hist[i];
    var mB=sB/wB,mF=(sum-sB)/wF,v=wB*wF*(mB-mF)*(mB-mF);if(v>best){best=v;th=i;}}
  var lab=new Int32Array(n),stack=new Int32Array(n),comp=0,bestC=null;
  for(i=0;i<n;i++){if(lab[i]||g[i]<=th)continue;comp++;var sp=0;stack[sp++]=i;lab[i]=comp;
    var area=0,c={tl:[0,0,1e9],br:[0,0,-1e9],tr:[0,0,-1e9],bl:[0,0,1e9],edge:0};var eL=0,eR=0,eT=0,eB=0;
    while(sp){var q=stack[--sp],qx=q%w,qy=(q-qx)/w;area++;
      var s=qx+qy,df=qx-qy;if(s<c.tl[2])c.tl=[qx,qy,s];if(s>c.br[2])c.br=[qx,qy,s];if(df>c.tr[2])c.tr=[qx,qy,df];if(df<c.bl[2])c.bl=[qx,qy,df];
      if(qx===0)eL=1;if(qx===w-1)eR=1;if(qy===0)eT=1;if(qy===h-1)eB=1;
      if(qx>0&&!lab[q-1]&&g[q-1]>th){lab[q-1]=comp;stack[sp++]=q-1;}
      if(qx<w-1&&!lab[q+1]&&g[q+1]>th){lab[q+1]=comp;stack[sp++]=q+1;}
      if(qy>0&&!lab[q-w]&&g[q-w]>th){lab[q-w]=comp;stack[sp++]=q-w;}
      if(qy<h-1&&!lab[q+w]&&g[q+w]>th){lab[q+w]=comp;stack[sp++]=q+w;}}
    c.area=area;c.edges=eL+eR+eT+eB;if(!bestC||area>bestC.area)bestC=c;}
  if(!bestC||bestC.area<.12*n||bestC.area>.97*n||bestC.edges>=3)return null;
  var Q=[bestC.tl,bestC.tr,bestC.br,bestC.bl].map(function(p){return [p[0]/(w-1),p[1]/(h-1)];});
  // zu klein oder entartet: lieber ganzes Bild
  var qa=Math.abs(polyArea(Q));if(qa<.12)return null;
  // minimal nach innen ruecken, damit kein Tischrand mitkommt
  var cx=(Q[0][0]+Q[1][0]+Q[2][0]+Q[3][0])/4,cy=(Q[0][1]+Q[1][1]+Q[2][1]+Q[3][1])/4;
  return Q.map(function(p){return [p[0]+(cx-p[0])*.012,p[1]+(cy-p[1])*.012];});
}
function polyArea(Q){var a=0;for(var i=0;i<4;i++){var p=Q[i],q=Q[(i+1)%4];a+=p[0]*q[1]-q[0]*p[1];}return a/2;}
var FULL=[[0,0],[1,0],[1,1],[0,1]];

/* ---------- Entzerren ---------- */
function solve(A,b){var n=b.length,i,j,k;for(i=0;i<n;i++){var mx=i;for(j=i+1;j<n;j++)if(Math.abs(A[j][i])>Math.abs(A[mx][i]))mx=j;
    var t=A[i];A[i]=A[mx];A[mx]=t;var tb=b[i];b[i]=b[mx];b[mx]=tb;
    for(j=i+1;j<n;j++){var f=A[j][i]/A[i][i];b[j]-=f*b[i];for(k=i;k<n;k++)A[j][k]-=f*A[i][k];}}
  var x=new Array(n);for(i=n-1;i>=0;i--){var s=b[i];for(j=i+1;j<n;j++)s-=A[i][j]*x[j];x[i]=s/A[i][i];}return x;}
// Abbildung Ziel-Rechteck (u,v) -> Quell-Punkt (x,y)
function homog(W,H,Q){var src=[[0,0],[W,0],[W,H],[0,H]],A=[],b=[];
  for(var i=0;i<4;i++){var u=src[i][0],v=src[i][1],x=Q[i][0],y=Q[i][1];
    A.push([u,v,1,0,0,0,-u*x,-v*x]);b.push(x);A.push([0,0,0,u,v,1,-u*y,-v*y]);b.push(y);}
  var h=solve(A,b);h.push(1);return h;}
function dist(a,b){return Math.hypot(a[0]-b[0],a[1]-b[1]);}
function outSize(Q,max){var w=Math.max(dist(Q[0],Q[1]),dist(Q[3],Q[2])),h=Math.max(dist(Q[0],Q[3]),dist(Q[1],Q[2])),k=Math.min(1,max/Math.max(w,h));
  return [Math.max(8,Math.round(w*k)),Math.max(8,Math.round(h*k))];}
function warp(src,Qn,max){
  var sw=src.width,sh=src.height,Q=Qn.map(function(p){return [p[0]*(sw-1),p[1]*(sh-1)];}),sz=outSize(Q,max),W=sz[0],H=sz[1];
  var full=Qn.every(function(p,i){return Math.abs(p[0]-FULL[i][0])<1e-3&&Math.abs(p[1]-FULL[i][1])<1e-3;});
  var out=document.createElement('canvas');out.width=W;out.height=H;var ox=out.getContext('2d');
  if(full){ox.drawImage(src,0,0,W,H);return out;}
  var hm=homog(W,H,Q),sd=src.getContext('2d').getImageData(0,0,sw,sh).data,od=ox.createImageData(W,H),o=od.data,p=0;
  for(var v=0;v<H;v++){for(var u=0;u<W;u++){
    var z=hm[6]*u+hm[7]*v+1,x=(hm[0]*u+hm[1]*v+hm[2])/z,y=(hm[3]*u+hm[4]*v+hm[5])/z;
    if(x<0)x=0;if(y<0)y=0;if(x>sw-1.001)x=sw-1.001;if(y>sh-1.001)y=sh-1.001;
    var x0=x|0,y0=y|0,fx=x-x0,fy=y-y0,i00=(y0*sw+x0)*4,i10=i00+4,i01=i00+sw*4,i11=i01+4;
    for(var c=0;c<3;c++){var a=sd[i00+c]+(sd[i10+c]-sd[i00+c])*fx,bb=sd[i01+c]+(sd[i11+c]-sd[i01+c])*fx;o[p+c]=a+(bb-a)*fy;}
    o[p+3]=255;p+=4;}}
  ox.putImageData(od,0,0);return out;
}

/* ---------- Filter ---------- */
function pct(hist,n,q){var s=0,t=n*q;for(var i=0;i<256;i++){s+=hist[i];if(s>=t)return i;}return 255;}
function filter(c,mode){
  if(mode==='orig')return c;
  var x=c.getContext('2d'),w=c.width,h=c.height,id=x.getImageData(0,0,w,h),d=id.data,n=w*h,i;
  var L=new Float32Array(n),hist=new Float64Array(256);
  for(i=0;i<n;i++){var l=d[i*4]*.299+d[i*4+1]*.587+d[i*4+2]*.114;L[i]=l;hist[l|0]++;}
  if(mode==='bw'){
    var S=new Float64Array((w+1)*(h+1)),X,Y;
    for(Y=0;Y<h;Y++){var rs=0;for(X=0;X<w;X++){rs+=L[Y*w+X];S[(Y+1)*(w+1)+X+1]=S[Y*(w+1)+X+1]+rs;}}
    var r=Math.max(8,Math.round(Math.max(w,h)/28)),T=.13;
    for(Y=0;Y<h;Y++){var y1=Math.max(0,Y-r),y2=Math.min(h-1,Y+r);for(X=0;X<w;X++){var x1=Math.max(0,X-r),x2=Math.min(w-1,X+r),cnt=(x2-x1+1)*(y2-y1+1);
      var sm=S[(y2+1)*(w+1)+x2+1]-S[y1*(w+1)+x2+1]-S[(y2+1)*(w+1)+x1]+S[y1*(w+1)+x1],k=(Y*w+X)*4;
      var v=L[Y*w+X]*cnt<=sm*(1-T)?0:255;d[k]=d[k+1]=d[k+2]=v;}}
  }else if(mode==='gray'){
    var lo=pct(hist,n,.02),hi=Math.max(lo+30,pct(hist,n,.95)),sc=255/(hi-lo);
    for(i=0;i<n;i++){var k2=i*4,g=(L[i]-lo)*sc;g=g<0?0:g>255?255:g;g=255*Math.pow(g/255,1.15);d[k2]=d[k2+1]=d[k2+2]=g;}
  }else{
    // Weissabgleich je Farbkanal: Papier wird weiss, Schrift kraeftig
    var hs=[new Float64Array(256),new Float64Array(256),new Float64Array(256)],ch;
    for(i=0;i<n;i++)for(ch=0;ch<3;ch++)hs[ch][d[i*4+ch]]++;
    var los=[],scs=[];for(ch=0;ch<3;ch++){var l0=pct(hs[ch],n,.02),h0=Math.max(l0+30,pct(hs[ch],n,.93));los.push(l0);scs.push(255/(h0-l0));}
    for(i=0;i<n;i++){var k3=i*4;for(ch=0;ch<3;ch++){var v2=(d[k3+ch]-los[ch])*scs[ch];v2=v2<0?0:v2>255?255:v2;d[k3+ch]=255*Math.pow(v2/255,1.12);}}
  }
  x.putImageData(id,0,0);return c;
}
function rotate(c,deg){if(!deg)return c;var o=document.createElement('canvas'),q=deg%180!==0;o.width=q?c.height:c.width;o.height=q?c.width:c.height;
  var x=o.getContext('2d');x.translate(o.width/2,o.height/2);x.rotate(deg*Math.PI/180);x.drawImage(c,-c.width/2,-c.height/2);return o;}
function jpeg(c,q){return new Promise(function(r){c.toBlob(function(b){b.arrayBuffer().then(function(a){r(new Uint8Array(a));});},'image/jpeg',q||.86);});}

/* ---------- Oberflaeche ---------- */
var FILTERS=[['color','Verbessert'],['gray','Graustufen'],['bw','Schwarz-Weiß'],['orig','Original']];
function ui(){
  var el=document.getElementById('scan');if(el)return el;
  el=document.createElement('div');el.id='scan';el.hidden=true;
  el.innerHTML='<div class="edbar"><button class="ib" data-sc="x" aria-label="Abbrechen">'+ic('x')+'</button><button class="nm"><b id="scT">Scan</b><small id="scS"></small></button>'+
    '<button class="save" data-sc="ok">'+ic('check')+'<span id="scOk">Weiter</span></button></div>'+
    '<div class="scstage" id="scStage"><canvas id="scC"></canvas><svg id="scSvg"></svg><canvas id="scLoupe" width="120" height="120" hidden></canvas></div>'+
    '<div class="edbot"><div class="opts" id="scOpts"></div></div>';
  document.body.appendChild(el);return el;
}
// Ein Bild bearbeiten: liefert {bytes,type} oder null (abgebrochen) oder 'skip'
function editOne(img,idx,total){return new Promise(async function(resolve){
  var el=ui(),im;try{im=await loadImg(img);}catch(e){toast(errText(e));resolve('skip');return;}
  var work=canvasOf(im,2600),prev=canvasOf(work,1100),small=canvasOf(work,360);
  var Q=detect(small)||FULL.map(function(p){return p.slice();}),found=Q!==null&&!sameQ(Q,FULL);
  var phase=1,mode=(SET.scanMode||'color'),rot=0,preview=null,done=false;
  el.hidden=false;
  var st=document.getElementById('scStage'),cv=document.getElementById('scC'),svg=document.getElementById('scSvg'),lp=document.getElementById('scLoupe');
  function sameQ(a,b){return a.every(function(p,i){return Math.abs(p[0]-b[i][0])<1e-3&&Math.abs(p[1]-b[i][1])<1e-3;});}
  function fit(c){var sw=st.clientWidth-24,sh=st.clientHeight-24,k=Math.min(sw/c.width,sh/c.height);
    cv.width=c.width;cv.height=c.height;cv.getContext('2d').drawImage(c,0,0);
    cv.style.width=Math.round(c.width*k)+'px';cv.style.height=Math.round(c.height*k)+'px';
    var l=(st.clientWidth-c.width*k)/2,t=(st.clientHeight-c.height*k)/2;cv.style.left=l+'px';cv.style.top=t+'px';
    svg.style.left=l+'px';svg.style.top=t+'px';svg.style.width=cv.style.width;svg.style.height=cv.style.height;
    svg.setAttribute('viewBox','0 0 '+c.width*k+' '+c.height*k);return {k:k,w:c.width*k,h:c.height*k};}
  var geo=null;
  function drawQuad(){if(phase!==1){svg.innerHTML='';return;}var W=geo.w,H=geo.h,P=Q.map(function(p){return [p[0]*W,p[1]*H];});
    svg.innerHTML='<polygon points="'+P.map(function(p){return p.join(',');}).join(' ')+'" fill="rgba(232,100,12,.16)" stroke="#ff7a1a" stroke-width="2.5"/>'+
      P.map(function(p,i){return '<circle data-h="'+i+'" cx="'+p[0]+'" cy="'+p[1]+'" r="15" fill="rgba(255,255,255,.9)" stroke="#ff7a1a" stroke-width="3"/>';}).join('');}
  function render1(){phase=1;geo=fit(prev);drawQuad();
    document.getElementById('scT').textContent='Zuschneiden';document.getElementById('scS').textContent=(total>1?'Bild '+(idx+1)+' von '+total+' · ':'')+(found?'Ränder erkannt':'Ecken auf die Blattecken ziehen');
    document.getElementById('scOk').textContent='Weiter';
    document.getElementById('scOpts').innerHTML='<button class="chip" data-sc="full">'+ic('image')+'Ganzes Bild</button><button class="chip" data-sc="auto">'+ic('search')+'Ränder suchen</button>'+
      (total>1?'<button class="chip" data-sc="skip">'+ic('x')+'Bild weglassen</button>':'')+'<span class="hint">Ecken ziehen – die Lupe hilft beim genauen Treffen.</span>';}
  function render2(){phase=2;var w=warp(prev,Q,1100);preview=rotate(filter(w,mode),rot);geo=fit(preview);svg.innerHTML='';
    document.getElementById('scT').textContent='Filter';document.getElementById('scS').textContent=total>1?'Bild '+(idx+1)+' von '+total:'';
    document.getElementById('scOk').textContent='Übernehmen';
    document.getElementById('scOpts').innerHTML='<button class="chip" data-sc="back">'+ic('back')+'Zurück</button><button class="chip" data-sc="rot">'+ic('rotate')+'Drehen</button><span class="sep"></span>'+
      FILTERS.map(function(f){return '<button class="chip" data-sc="f" data-v="'+f[0]+'" aria-pressed="'+(mode===f[0])+'">'+f[1]+'</button>';}).join('');}
  setTimeout(render1,30);
  // Ecken ziehen
  var drag=null;
  svg.onpointerdown=function(e){if(phase!==1)return;var rc=svg.getBoundingClientRect(),px=(e.clientX-rc.left)/rc.width,py=(e.clientY-rc.top)/rc.height,bi=-1,bd=1e9;
    Q.forEach(function(p,i){var dd=Math.hypot((p[0]-px)*rc.width,(p[1]-py)*rc.height);if(dd<bd){bd=dd;bi=i;}});
    if(bd>60)return;e.preventDefault();drag={i:bi,id:e.pointerId,ox:Q[bi][0]-px,oy:Q[bi][1]-py};try{svg.setPointerCapture(e.pointerId);}catch(x){}loupe(e);};
  svg.onpointermove=function(e){if(!drag||e.pointerId!==drag.id)return;var rc=svg.getBoundingClientRect();
    Q[drag.i]=[Math.max(0,Math.min(1,(e.clientX-rc.left)/rc.width+drag.ox)),Math.max(0,Math.min(1,(e.clientY-rc.top)/rc.height+drag.oy))];found=true;drawQuad();loupe(e);};
  svg.onpointerup=svg.onpointercancel=function(){drag=null;lp.hidden=true;};
  function loupe(e){if(!drag)return;var p=Q[drag.i],x=lp.getContext('2d'),sx=p[0]*prev.width,sy=p[1]*prev.height,z=40;
    lp.hidden=false;x.fillStyle='#000';x.fillRect(0,0,120,120);x.drawImage(prev,sx-z/2,sy-z/2,z,z,0,0,120,120);
    x.strokeStyle='#ff7a1a';x.lineWidth=2;x.beginPath();x.moveTo(60,48);x.lineTo(60,72);x.moveTo(48,60);x.lineTo(72,60);x.stroke();
    var rc=st.getBoundingClientRect(),lx=e.clientX-rc.left-60,ly=e.clientY-rc.top-170;if(ly<4)ly=e.clientY-rc.top+50;
    lp.style.left=Math.max(4,Math.min(rc.width-124,lx))+'px';lp.style.top=ly+'px';}
  async function onClick(e){var b=e.target.closest('[data-sc]');if(!b||done)return;var a=b.dataset.sc;
    if(a==='x'){finish(null);return;}
    if(a==='skip'){finish('skip');return;}
    if(a==='full'){Q=FULL.map(function(p){return p.slice();});found=false;drawQuad();return;}
    if(a==='auto'){var q2=detect(small);if(q2){Q=q2;found=true;drawQuad();}else toast('Keine Ränder gefunden. Zieh die Ecken selbst auf die Blattecken.');return;}
    if(a==='back'){render1();return;}
    if(a==='rot'){rot=(rot+90)%360;render2();return;}
    if(a==='f'){mode=b.dataset.v;SET.scanMode=mode;saveSet();render2();return;}
    if(a==='ok'){if(phase===1){busy(true,'Bild wird entzerrt …');await sleep(30);try{render2();}finally{busy(false);}return;}
      busy(true,'Bild wird fertig gemacht …');await sleep(30);
      try{var out=rotate(filter(warp(work,Q,2400),mode),rot),bytes=await jpeg(out,mode==='bw'?.8:.86);busy(false);finish({bytes:bytes,type:'image/jpeg',name:'scan.jpg'});}
      catch(x){busy(false);toast('Bild konnte nicht verarbeitet werden: '+errText(x));}}}
  el.addEventListener('click',onClick);
  function finish(r){done=true;el.removeEventListener('click',onClick);svg.onpointerdown=svg.onpointermove=svg.onpointerup=null;el.hidden=true;resolve(r);}
  Scan._cancel=function(){if(!done)finish(null);};
});}

// Mehrere Bilder nacheinander; bei Kamera auf Wunsch weitere Seiten fotografieren
async function run(imgs,opt){
  opt=opt||{};var out=[];
  for(var i=0;i<imgs.length;i++){var r=await editOne(imgs[i],i,imgs.length);if(r===null)return out.length?out:null;if(r!=='skip')out.push(r);}
  while(opt.camera){
    var c=await ask(out.length+(out.length===1?' Seite gescannt':' Seiten gescannt'),'',[{t:'Weitere Seite fotografieren',v:'more'},{t:'Fertig',v:'done',cls:'pri'}]);
    if(c!=='more')break;
    var more=await pickImages(true);if(!more.length)break;
    var r2=await editOne(more[0],0,1);if(r2===null)break;if(r2!=='skip')out.push(r2);
  }
  return out;
}
function isOpen(){var el=document.getElementById('scan');return !!(el&&!el.hidden);}
return {run:run,isOpen:isOpen,back:function(){if(Scan._cancel)Scan._cancel();},_detect:detect,_warp:warp,_filter:filter};
})();
