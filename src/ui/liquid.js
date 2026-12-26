// Soft Liquid animations, taken unchanged from the Soft Liquid style reference: tank, pill, water, tune.
const TAB_COUNT = 4;          // used by the pill
let ACCENT = '#ff1493';       // the main color, after tune()
let RIPPLE = ACCENT;          // tint of the tab ripples

/* ================= MEMORY TANK ================= */
// The memory tank: a small water surface that is simulated, not looped. It sloshes when the
// level changes, ripples when you move the pointer over it, and carries light and bubbles.
const tank=(()=>{
 const N=44;let cv=null,cx,W=0,H=0,dpr=1,raf=0,last=0,t=Math.random()*50,level=null,speed=0,target=0,still=false,rgb=[255,20,147],px=null;
 let h=new Float32Array(N),v=new Float32Array(N),bub=[];
 const mix=(a,b,k)=>a.map((x,i)=>Math.round(x+(b[i]-x)*k)),css=(c,a=1)=>`rgba(${c[0]},${c[1]},${c[2]},${a})`;
 const push=(x,f,wide=.14)=>{for(let i=0;i<N;i++){const d=(i/(N-1)-x)/wide;v[i]+=f*Math.exp(-d*d)}};
 const step=(dt)=>{t+=dt;
  // The level itself is slightly springy, so new readings swell in.
  const a=(target-level)*7-speed*3.1;speed+=a*dt;level+=speed*dt;
  const tilt=Math.sin(t*1.15)*.6+Math.sin(t*.73+1.7)*.55;
  let mean=0;for(let i=0;i<N;i++){const x=i/(N-1),l=h[i?i-1:0],r=h[i<N-1?i+1:N-1];
   const drive=(x-.5)*tilt*118+Math.sin(x*5.2-t*2.1)*62+Math.sin(x*8.6+t*2.7)*34-a*(x-.5)*Math.sin(t*2)*1.6;
   v[i]+=(-15*h[i]-1.25*v[i]+950*(l+r-2*h[i])+drive)*dt}
  for(let i=0;i<N;i++){h[i]+=v[i]*dt;mean+=h[i]}mean/=N;for(let i=0;i<N;i++)h[i]=Math.max(-15,Math.min(15,h[i]-mean));
  const depth=level*H;
  if(bub.length<7&&depth>30&&Math.random()<dt*.9)bub.push({x:.18+Math.random()*.64,y:H+4,r:1.1+Math.random()*2.3,s:Math.random()*9,k:0});
  bub=bub.filter((b)=>{b.k+=dt;b.y-=(16+b.r*9)*Math.min(1,b.k*1.5)*dt;const top=surf(b.x);if(b.y-b.r<top){push(b.x,-b.r*5,.06);return false}return true})};
 const surf=(x)=>{const f=Math.max(0,Math.min(N-1,x*(N-1))),i=Math.min(N-2,f|0),k=f-i;return H*(1-level)-(h[i]*(1-k)+h[i+1]*k)*W/96};
 // A second, slower surface behind the first gives the water some depth.
 const back=(x)=>H*(1-level)-5-(Math.sin(x*4.4+t*1.05)*4.2+Math.sin(x*7.7-t*1.5+2)*2-h[Math.round((1-x)*(N-1))]*.45)*W/96;
 const trace=(f)=>{cx.beginPath();cx.moveTo(-2,f(0));for(let i=1;i<=32;i++){const x=i/32,m=(i-.5)/32;cx.quadraticCurveTo((i-1)/32*W,f((i-1)/32),m*W,f(m));if(i===32)cx.lineTo(W+2,f(x))}};
 const draw=()=>{cx.setTransform(dpr,0,0,dpr,0,0);cx.clearRect(0,0,W,H);if(level<=.002)return;
  const white=[255,255,255],dark=rgb.map((x)=>x*.3),y=H*(1-level);
  trace(back);cx.lineTo(W+2,H);cx.lineTo(-2,H);cx.closePath();cx.fillStyle=css(mix(rgb,dark,.34),.72);cx.fill();
  cx.save();trace(surf);cx.lineTo(W+2,H);cx.lineTo(-2,H);cx.closePath();
  let g=cx.createLinearGradient(0,y-10,0,H);g.addColorStop(0,css(mix(rgb,white,.2)));g.addColorStop(.22,css(rgb));g.addColorStop(1,css(mix(rgb,dark,.5)));cx.fillStyle=g;cx.fill();cx.clip();
  // Slow patches of light moving through the water.
  for(const [sx,sy,r,a,p] of [[.3,.3,.75,.30,0],[.75,.62,.62,.18,2.4],[.45,.95,.6,.12,4.1]]){const X=W*(sx+.2*Math.sin(t*.42+p)),Y=y+(H-y)*sy+9*Math.sin(t*.55+p*2),R=W*r;
   g=cx.createRadialGradient(X,Y,0,X,Y,R);g.addColorStop(0,css(mix(rgb,white,.42),a));g.addColorStop(1,css(mix(rgb,white,.42),0));cx.fillStyle=g;cx.fillRect(X-R,Y-R,R*2,R*2)}
  // Soft glow just under the surface.
  cx.lineWidth=13;cx.strokeStyle=css(mix(rgb,white,.55),.16);trace((x)=>surf(x)+6);cx.stroke();
  for(const b of bub){const X=b.x*W+Math.sin(b.k*3.1+b.s)*2.2,k=Math.min(1,b.k*2);cx.beginPath();cx.arc(X,b.y,b.r,0,7);cx.fillStyle=css(white,.16*k);cx.fill();cx.lineWidth=.9;cx.strokeStyle=css(white,.42*k);cx.stroke();cx.beginPath();cx.arc(X-b.r*.35,b.y-b.r*.35,b.r*.28,0,7);cx.fillStyle=css(white,.75*k);cx.fill()}
  cx.restore();
  cx.lineWidth=1.8;cx.lineCap='round';g=cx.createLinearGradient(0,0,W,0);g.addColorStop(0,css(white,.25));g.addColorStop(.3,css(white,.8));g.addColorStop(1,css(white,.18));cx.strokeStyle=g;trace((x)=>surf(x)+.6);cx.stroke()};
 const fit=()=>{const w=cv.clientWidth,q=cv.clientHeight,d=Math.min(2,devicePixelRatio||1);if(w!==W||q!==H||d!==dpr||cv.width!==Math.round(w*d)){W=w;H=q;dpr=d;cv.width=Math.round(w*d);cv.height=Math.round(q*d)}return W>0&&H>0};
 const frame=(now)=>{raf=0;if(!cv||!cv.isConnected)return;if(fit()){let dt=Math.min(.05,(now-last)/1000||.016);last=now;for(const n=Math.ceil(dt/.006),d=dt/n,i={v:0};i.v<n;i.v++)step(d);draw()}raf=requestAnimationFrame(frame)};
 const quiet=()=>{if(!cv||!fit())return;level=target;speed=0;bub=[];for(let i=0;i<N;i++){h[i]=Math.sin(i/(N-1)*5.4+.6)*3;v[i]=0}draw()};
 const wake=()=>{if(!cv)return;if(still){cancelAnimationFrame(raf);raf=0;requestAnimationFrame(quiet)}else if(!raf){last=performance.now();raf=requestAnimationFrame(frame)}};
 const stir=(e)=>{if(still||!cv||!W)return;const r=cv.getBoundingClientRect(),x=(e.clientX-r.left)/r.width;if(px!=null&&x>-.3&&x<1.3)push(Math.max(0,Math.min(1,x)),Math.max(-1,Math.min(1,(x-px)*5))*58,.2);px=x};
 const leave=()=>{px=null};
 addEventListener('resize',()=>{if(still)wake()});
 let near=null;
 return {ref:(el)=>{cancelAnimationFrame(raf);raf=0;if(near){near.removeEventListener('pointermove',stir);near.removeEventListener('pointerleave',leave)}near=null;cv=el;if(!el)return;cx=el.getContext('2d');W=H=0;near=el.closest('.tap')||el;near.addEventListener('pointermove',stir);near.addEventListener('pointerleave',leave);wake()},
  set(pct,hex,moving){const n=Math.max(0,Math.min(1,pct/100)),c=[1,3,5].map((i)=>parseInt(hex.substr(i,2),16)),same=String(c)===String(rgb);
   if(level==null)level=moving?n*.72:n;if(Math.abs(n-target)>.004&&moving)push(.2+Math.random()*.6,(n-target)*240,.25);
   const change=target!==n||!same||still===moving;target=n;rgb=c;if(still===moving){still=!moving;wake()}else if(still&&change)wake()}};
})();

/* ================= TAB PILL ================= */
// The tab pill is a drop of liquid. Its front edge runs ahead, the body thins and follows,
// and it sloshes as it lands. Rings spread along the bar from where it leaves and arrives.
const pill=(()=>{
 const N=30,TABS_N=TAB_COUNT;let svg=null,cv=null,cx,paths=[],box=null,labels=[],W=0,H=0,raf=0,last=0,goal=null,still=false;
 let a=0,b=1,va=0,vb=0; // left and right edge, measured in tabs so resizing never disturbs it
 const wave=()=>({y:new Float32Array(N),v:new Float32Array(N)});let top=wave(),low=wave(),rings=[],mass=1;
 const kick=(u,f,wide)=>{for(let i=0;i<N;i++){const d=(i/(N-1)-u)/wide,g=f*Math.exp(-d*d);top.v[i]+=g;low.v[i]+=g*.8}};
 const ring=(x,size,wait=0)=>rings.push({x,size,t:-wait});
 let dir=1,arrived=true;
 const step=(dt)=>{
  const ga=goal,gb=goal+1,far=Math.abs((ga+gb-a-b)/2),long=Math.max(0,b-a-1);
  // The leading edge is quick; the trailing one is held back, then pulled in as the drop stretches.
  const lead=[150,19.5],trail=[46+long*46,12.5+long*3],[kb,cb]=dir>0?lead:trail,[ka,ca]=dir>0?trail:lead;
  va+=((ga-a)*ka-va*ca)*dt;vb+=((gb-b)*kb-vb*cb)*dt;a+=va*dt;b+=vb*dt;
  if(b-a<.72){const m=(a+b)/2;a=m-.36;b=m+.36;va=vb=(va+vb)/2}
  const front=dir>0?vb:va,back=dir>0?va:vb;
  if(!arrived&&Math.abs((dir>0?b-gb:a-ga))<.05){arrived=true;const x=goal+(dir>0?.86:.14);ring(x,1);ring(x,.62,.13);ring(x,.34,.27);kick(dir>0?.9:.1,46,.3)}
  mass+=((far<.02?1:Math.max(0,1-Math.min(1,far)))-mass)*Math.min(1,dt*9);
  for(const [s,k] of [[top,1],[low,.85]]){for(let i=0;i<N;i++){const u=i/(N-1),l=s.y[i?i-1:0],r=s.y[i<N-1?i+1:N-1];
    s.v[i]+=(-120*s.y[i]-6.2*s.v[i]+1500*(l+r-2*s.y[i])+(u-.5)*(vb+va)*26*k+Math.sin(u*9-last*.011*dir)*Math.min(6,Math.abs(front)+Math.abs(back))*24*k)*dt}
   for(let i=0;i<N;i++)s.y[i]=Math.max(-7,Math.min(4.5,s.y[i]+s.v[i]*dt))}
  for(const r of rings)r.t+=dt;rings=rings.filter((r)=>r.t<1.7)};
 const at=(s,u)=>{const f=u*(N-1),i=Math.min(N-2,f|0),k=f-i;return s.y[i]*(1-k)+s.y[i+1]*k};
 const outline=()=>{const T=W/TABS_N,x0=a*T,x1=b*T,w=x1-x0,mid=H/2,R=H/2,over=Math.max(0,b-a-1),thin=over/(over+.75);
  // Ends stay round and heavy, the middle draws out thin, as a drop does.
  const tail=1-.5*thin*(1-Math.abs(mass-.5)*.4),head=1-.16*thin,L=dir>0?tail:head,Q=dir>0?head:tail;
  const body=(u)=>R*((L*(1-u)+Q*u)*(1-.62*thin*Math.pow(Math.sin(Math.PI*u),1.5)));
  const rl=Math.min(R*L,w/2),rr=Math.min(R*Q,w/2),xs=[];for(let i=0;i<=14;i++)xs.push(x0+rl*(1-Math.cos(i/14*Math.PI/2)));for(let i=1;i<28;i++)xs.push(x0+rl+(w-rl-rr)*i/28);for(let i=14;i>=0;i--)xs.push(x1-rr*(1-Math.cos(i/14*Math.PI/2)));
  const up=[],dn=[];for(const x of xs){const u=(x-x0)/w,l=x-x0,r=x1-x,cap=Math.min(l<rl?Math.sqrt(Math.max(0,1-((rl-l)/rl)**2)):1,r<rr?Math.sqrt(Math.max(0,1-((rr-r)/rr)**2)):1),h=body(u);
   up.push([x,mid-(h+at(top,u))*cap]);dn.push([x,mid+(h+at(low,u))*cap])}
  return 'M'+up.concat(dn.reverse()).map((p)=>p[0].toFixed(2)+' '+p[1].toFixed(2)).join('L')+'Z'};
 const rest=()=>{const T=W/TABS_N,r=H/2,x=goal*T;return `M${x+r} 0H${x+T-r}A${r} ${r} 0 0 1 ${x+T-r} ${H}H${x+r}A${r} ${r} 0 0 1 ${x+r} 0Z`};
 const soft=(t)=>t<=0?0:t>=1?1:t*t*(3-2*t);
 const reach=(t,T)=>T*(.16+1.75*(1-Math.exp(-t*1.9))),power=(r)=>r.size*soft(r.t/.1)*(1-soft((r.t-.15)/1.45))**1.4;
 const drawRings=()=>{const d=Math.min(2,devicePixelRatio||1),P=8,w=Math.round((W+P*2)*d),q=Math.round((H+P*2)*d);if(cv.width!==w||cv.height!==q){cv.width=w;cv.height=q}
  cx.setTransform(d,0,0,d,0,0);cx.clearRect(0,0,W+P*2,H+P*2);const T=W/TABS_N,my=H/2+P;
  for(const r of rings){const k=power(r);if(k<.004)continue;const X=r.x*T+P,rad=reach(Math.max(0,r.t),T),c=[1,3,5].map((i)=>parseInt(RIPPLE.substr(i,2),16));
   for(const s of [-1,1]){const arc=(o,col,lw)=>{cx.beginPath();cx.lineWidth=lw;cx.strokeStyle=col;const R=Math.max(1,rad+o);cx.ellipse(X,my,R,R*.92,0,s>0?-Math.PI/2:Math.PI/2,s>0?Math.PI/2:Math.PI*1.5);cx.stroke()};
    // A raised crest lit from the top left, like everything else in the app.
    arc(s*4.5,`rgba(12,13,16,${.20*k})`,9);arc(s*4,`rgba(12,13,16,${.34*k})`,4);arc(s*-2.5,`rgba(78,86,104,${.26*k})`,8);arc(s*-2,`rgba(98,107,128,${.46*k})`,3);arc(0,`rgba(${c},${.20*k})`,2.2)}}
  // Tab names float: they lift a little as a crest passes under them.
  labels.forEach((e,i)=>{let y=0;for(const r of rings){const dx=Math.abs((i+.5-r.x)*T)-reach(Math.max(0,r.t),T);y-=power(r)*3.4*Math.exp(-((dx/30)**2))}e.style.transform=Math.abs(y)>.03?`translateY(${y.toFixed(2)}px)`:''})};
 const show=(d)=>paths.forEach((p)=>p.setAttribute('d',d));
 const size=()=>{if(!box)return false;W=box.clientWidth;H=box.clientHeight;return W>0&&H>0};
 const quiet=()=>{a=goal;b=goal+1;va=vb=0;mass=1;arrived=true;rings=[];top=wave();low=wave();if(!size())return;show(rest());drawRings()};
 const calmNow=()=>!rings.length&&Math.abs(a-goal)+Math.abs(b-goal-1)<.0006&&Math.abs(va)+Math.abs(vb)<.006&&[top,low].every((s)=>s.y.every((y)=>Math.abs(y)<.05)&&s.v.every((v)=>Math.abs(v)<.8));
 const frame=(now)=>{raf=0;if(!svg)return;const dt=Math.min(.04,Math.max(.001,(now-last)/1000));last=now;const n=Math.ceil(dt/.004);for(let i=0;i<n;i++)step(dt/n);
  if(!size())return;if(calmNow())return quiet();show(outline());drawRings();raf=requestAnimationFrame(frame)};
 const begin=()=>{if(!raf){last=performance.now();raf=requestAnimationFrame(frame)}};
 const ready=()=>{if(!svg||!cv)return;box=svg.parentElement;labels=[...box.querySelectorAll('button')];paths=[...svg.querySelectorAll('path')];cx=cv.getContext('2d');new ResizeObserver(()=>{if(goal!=null&&size()&&!raf)quiet()}).observe(box);if(goal!=null)quiet()};
 return {svg:(e)=>{svg=e;ready()},canvas:(e)=>{cv=e;ready()},
  set(i,moving){const fresh=goal==null;if(still===moving)still=!moving;if(goal===i){if(still&&raf){cancelAnimationFrame(raf);raf=0;quiet()}return}
   goal=i;if(fresh||still){cancelAnimationFrame(raf);raf=0;if(svg&&cv)quiet();return}
   dir=i+.5>(a+b)/2?1:-1;arrived=false;const x=dir>0?a+.3:b-.3;ring(x,.5);kick(dir>0?.1:.9,-30,.3);begin()}};
})();

/* ================= PAGE CHANGE ================= */
// The background is a liquid. Panels are islands in it: the level rises over them from the
// edges in until only background is left, then drops again to uncover the next page.
const water=(()=>{
 const MAX=32;let cv,gl,u,raf=0,failed=false;
 const FS=`precision highp float;uniform vec2 size;uniform float level,time,stir,k,show;uniform vec4 box[${MAX}];uniform float lift[${MAX}];uniform int n;
 float wob(vec2 p){vec2 q=p/88.;float t=time*2.2;return (sin(q.x*.9+q.y*.35+t)+sin(q.y*1.02-q.x*.5+t*.8+1.3)+sin((q.x+q.y)*.6-t*.7+.9*sin(q.y*.65+t*.5))+.45*sin(q.x*1.6-q.y*.85+t*1.25+2.))/6.9;}
 float land(vec2 p){float m=-9.;for(int i=0;i<${MAX};i++){if(i>=n)break;vec4 b=box[i];vec2 c=(b.xy+b.zw)*.5,s=(b.zw-b.xy)*.5;float r=min(34.,min(s.x,s.y));vec2 d=abs(p-c)-s+r;float e=length(max(d,0.))+min(max(d.x,d.y),0.)-r;
  float in_=min(s.x,s.y);float v=e<0.?1.-pow(1.-min(1.,-e/in_),1.7):-e/70.;m=max(m,v*.9+(e<0.?lift[i]*min(1.,-e/40.):0.));}return m;}
 float tall(vec2 p){return land(p)+wob(p)*.46*(.35+.65*smoothstep(0.,70.,p.y));}
 void main(){vec2 p=vec2(gl_FragCoord.x,size.y*k-gl_FragCoord.y)/k;float h=tall(p),d=level-h;
  if(d<-.16){gl_FragColor=vec4(0.);return;}
  vec2 g=vec2(tall(p+vec2(9,0))-h,tall(p+vec2(0,9))-h);float gm=length(g)+.0001;
  float a=smoothstep(-.035,.045,d)*mix(.66,1.,smoothstep(.03,.34,d));
  // Same light as the rest of the app: from the top left.
  float side=dot(g/gm,vec2(-.707,-.707));float rim=exp(-pow((d-.075)/.085,2.))*min(1.,gm*15.)*smoothstep(0.,40.,p.y);
  float roll=(wob(p*.8+40.)-wob(p*.8+vec2(58.,58.)))*stir*(1.-smoothstep(.7,1.7,d))*smoothstep(0.,90.,p.y);
  vec3 bg=vec3(36.,39.,46.)/255.;vec3 c=bg+rim*side*vec3(.115,.12,.135)*(side>0.?1.:.62)+roll*vec3(.115,.12,.135);
  float lip=exp(-pow((d+.05)/.045,2.))*.26*min(1.,gm*15.)*smoothstep(0.,40.,p.y);
  a=max(a,lip);if(d<0.)c=mix(vec3(.07,.075,.09),c,smoothstep(-.03,0.,d));
  a*=show;gl_FragColor=vec4(c*a,a);}`;
 const init=()=>{if(gl||failed)return !failed;cv=document.createElement('canvas');cv.id='water';cv.setAttribute('aria-hidden','true');gl=cv.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:false});
  if(!gl){failed=true;return false}
  const p=gl.createProgram();for(const [t,s] of [[gl.VERTEX_SHADER,'attribute vec2 a;void main(){gl_Position=vec4(a,0,1);}'],[gl.FRAGMENT_SHADER,FS]]){const x=gl.createShader(t);gl.shaderSource(x,s);gl.compileShader(x);if(!gl.getShaderParameter(x,gl.COMPILE_STATUS)){console.error(gl.getShaderInfoLog(x));failed=true;return false}gl.attachShader(p,x)}
  gl.linkProgram(p);gl.useProgram(p);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);gl.enableVertexAttribArray(0);gl.bindAttribLocation(p,0,'a');gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
  u=(n)=>gl.getUniformLocation(p,n);cv.addEventListener('webglcontextlost',()=>{failed=true;gl=null;cv.remove()});document.body.append(cv);return true};
 let top=0,W=0,H=0;const K=.6;
 const look=()=>{ // where the panels are right now
  top=Math.max(0,document.querySelector('nav').getBoundingClientRect().bottom);W=innerWidth;H=Math.max(1,innerHeight-top);
  cv.style.top=top+'px';cv.style.height=H+'px';const w=Math.ceil(W*K),h=Math.ceil(H*K);if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h}gl.viewport(0,0,w,h);
  const el=[];for(const c of document.querySelectorAll('.page>*')){const i=c.matches('.pop')?[c]:[...c.querySelectorAll('.pop,.tile')];el.push(...(i.length?i:[c]))}
  const b=el.map((e)=>{const r=e.getBoundingClientRect();return [r.left,Math.max(-60,r.top-top),r.right,Math.min(H+60,r.bottom-top)]}).filter((r)=>r[3]>r[1]+4&&r[1]<H).slice(0,MAX);
  const f=new Float32Array(MAX*4),l=new Float32Array(MAX);b.forEach((r,i)=>{f.set(r,i*4);l[i]=((i*.618)%1)*.3});
  gl.uniform2f(u('size'),W,H);gl.uniform1f(u('k'),K);gl.uniform4fv(u('box'),f);gl.uniform1fv(u('lift'),l);gl.uniform1i(u('n'),b.length)};
 let clock=0;const ease=(a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*t*(t*(t*6-15)+10)};
 let lv=0,sh=0;const draw=(level,stir,show)=>{lv=level;sh=show;gl.uniform1f(u('show'),show);gl.uniform1f(u('level'),level);gl.uniform1f(u('time'),clock);gl.uniform1f(u('stir'),stir);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.drawArrays(gl.TRIANGLES,0,3)};
 const LOW=-.75,HIGH=1.82;
 const run=(ms,f,done)=>{ms*=api.speed;cancelAnimationFrame(raf);let t0;const step=(t)=>{t0??=t;const x=Math.min(1,(t-t0)/ms);clock+=.016;f(x);if(x<1)raf=requestAnimationFrame(step);else done()};raf=requestAnimationFrame(step)};
 const down=(x)=>LOW+(HIGH-LOW)*Math.min(1,x<.5?2*x*x*.9+x*.1:1-Math.pow(1-x,2)*1.8-(1-x)*.1);
 const sinkAt=(x,had=0)=>draw(down(x),Math.sin(Math.PI*Math.min(1,x)),Math.max(had,ease(0,.3,x)));
 const riseAt=(x)=>{const e=1-Math.pow(1-x,2.5);draw(HIGH+(LOW-HIGH)*e,Math.sin(Math.PI*Math.sqrt(x))*.9,1-ease(.3,1,x))};
 const api={speed:1,ready:init,
  sink(done){ // caught while a page is still coming up: carry on from the present level
   let x0=0,had=0;if(cv.style.display==='block'){had=sh;while(x0<.9&&down(x0)<lv)x0+=.01}
   look();cv.style.display='block';run(820*(1-x0*.6),(x)=>sinkAt(x0+(1-x0)*x,had),done)},
  rise(done){look();cv.style.display='block';riseAt(0);run(1600,riseAt,()=>{cv.style.display='none';done&&done()})},
  off(){cancelAnimationFrame(raf);if(cv)cv.style.display='none'}};
 return api;
})();

/* ================= ANY ACCENT COLOR ================= */
// Lifts a color until it stands out from the background, and picks dark or white text to go on it.
const light = (c) => c.map((x) => (x /= 255) <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4).reduce((a, x, i) => a + x * [.2126, .7152, .0722][i], 0);
const tune = (hex) => {
  let c = [1, 3, 5].map((i) => parseInt(hex.substr(i, 2), 16));
  const bg = light([36, 39, 46]), far = () => (light(c) + .05) / (bg + .05) < 3.6, m = Math.max(...c);
  if (far()) c = m ? c.map((x) => x * 255 / m) : [255, 255, 255];
  for (let i = 0; i < 30 && far(); i++) c = c.map((x) => x + (255 - x) * .08);
  return ['#' + c.map((x) => Math.round(x).toString(16).padStart(2, '0')).join(''), (light(c) + .05) / .055 >= 4.5 ? '#0E1116' : '#FFFFFF'];
};

