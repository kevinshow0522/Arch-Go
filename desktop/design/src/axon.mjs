// 停车楼轴测。所有尺寸单位是米。
const C=Math.cos(Math.PI/6), S=.5;
export function axon(kind,t,{w=640,h=400,scale=4.1,cx=0.5,cy=0.62,context=true,base=false}={}){
 let o='';const f=n=>n.toFixed(1);let seed=7;const rnd=()=>(seed=seed*16807%2147483647)/2147483647;
 const P=(x,y,z=0)=>[w*cx+(x-y)*C*scale,h*cy+(x+y)*S*scale-z*scale];
 const poly=(pts,fill,stroke=t.line,sw=.7,extra='')=>{o+=`<polygon points="${pts.map(p=>P(...p).map(f).join()).join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" ${extra}/>`};
 const line=(pts,sw=.6,stroke=t.line,extra='')=>{o+=`<polyline points="${pts.map(p=>P(...p).map(f).join()).join(' ')}" fill="none" stroke="${stroke}" stroke-width="${sw}" ${extra}/>`};
 const box=(x,y,z,a,b,c,top=t.top,l=t.left,r=t.right,sw=.7,st=t.line)=>{
  poly([[x,y+b,z],[x+a,y+b,z],[x+a,y+b,z+c],[x,y+b,z+c]],l,st,sw);
  poly([[x+a,y,z],[x+a,y+b,z],[x+a,y+b,z+c],[x+a,y,z+c]],r,st,sw);
  poly([[x,y,z+c],[x+a,y,z+c],[x+a,y+b,z+c],[x,y+b,z+c]],top,st,sw);};
 const tree=(x,y,r=2.6)=>{const[a,b]=P(x,y,0),R=r*scale;o+=`<ellipse cx="${f(a+R*.7)}" cy="${f(b)}" rx="${f(R*1.1)}" ry="${f(R*.4)}" fill="${t.shade}"/><line x1="${f(a)}" y1="${f(b)}" x2="${f(a)}" y2="${f(b-R*1.3)}" stroke="${t.line}" stroke-width=".7"/><circle cx="${f(a)}" cy="${f(b-R*1.7)}" r="${f(R)}" fill="${t.tree}" stroke="${t.treeLine}" stroke-width=".6"/>`};
 // 一段停车楼：楼板、柱、车
 const deck=(X,Y,A,B,floors,shopDepth,fh=3.1)=>{
  poly([[X,Y,0],[X,Y+B,0],[X+A,Y+B,0],[X+A+floors*2.6,Y+B-floors*1.4,0],[X+A+floors*2.6,Y-floors*1.4,0],[X+A,Y,0]],t.shade,'none');
  for(let i=0;i<floors;i++){const z=i*fh;
   if(i===0){box(X,Y,0,A,B-shopDepth,fh-.5,t.deck,t.deep,t.deep2,.5);
    box(X,Y+B-shopDepth,0,A,shopDepth,fh-.5,t.accent,t.accent,t.accent2,.7);
    for(let k=1;k<A/6;k++)line([[X+k*6,Y+B,0],[X+k*6,Y+B,fh-.5]],.6,t.accentLine);
   }else{
    poly([[X,Y,z],[X+A,Y,z],[X+A,Y+B,z],[X,Y+B,z]],t.deck,'none');
    // 里面的暗部
    poly([[X,Y+B,z],[X+A,Y+B,z],[X+A,Y+B,z+fh-.5],[X,Y+B,z+fh-.5]],t.open,'none');poly([[X+A,Y,z],[X+A,Y+B,z],[X+A,Y+B,z+fh-.5],[X+A,Y,z+fh-.5]],t.open2,'none');
    poly([[X+1,Y+B-8,z],[X+A-8,Y+B-8,z],[X+A-8,Y+B-8,z+fh-.5],[X+1,Y+B-8,z+fh-.5]],t.deep,'none');
    poly([[X+A-8,Y+1,z],[X+A-8,Y+B-8,z],[X+A-8,Y+B-8,z+fh-.5],[X+A-8,Y+1,z+fh-.5]],t.deep2,'none');
    for(let k=0;k<Math.floor(A/2.7)-1;k++)if(rnd()<.62)box(X+1.2+k*2.7,Y+B-6,z,1.8,4.3,1.25,t.car,t.carL,t.carR,.35);
    for(let k=0;k<Math.floor(B/2.7)-3;k++)if(rnd()<.62)box(X+A-6,Y+1+k*2.7,z,4.3,1.8,1.25,t.car,t.carL,t.carR,.35);
    for(let k=0;k<=A/8;k++)line([[X+Math.min(k*8,A),Y+B,z],[X+Math.min(k*8,A),Y+B,z+fh-.5]],1);
    for(let k=0;k<B/8;k++)line([[X+A,Y+k*8,z],[X+A,Y+k*8,z+fh-.5]],1);
    line([[X,Y+B,z+1],[X+A,Y+B,z+1],[X+A,Y,z+1]],.45);
   }
   box(X,Y,z+fh-.5,A,B,.5,i===floors-1?t.top:t.deck,t.left,t.right,.7);
  }
  const z=floors*fh; return z;};
 const stripes=(X,Y,A,B,z)=>{for(let k=0;k<=A/2.7;k++){const x=X+k*2.7;if(x>X+A)break;line([[x,Y+B-.6,z],[x,Y+B-5.4,z]],.45);line([[x,Y+.6,z],[x,Y+5.4,z]],.45)}
  for(let k=0;k<A/2.7-1;k++){if(rnd()<.4)box(X+.4+k*2.7,Y+B-5,z,1.8,4.3,1.25,t.car,t.carL,t.carR,.35)}};
 const green=(X,Y,A,B,z)=>{poly([[X,Y,z],[X+A,Y,z],[X+A,Y+B,z],[X,Y+B,z]],t.green,t.line,.6);for(let k=0;k<A*B/60;k++){const[a,b]=P(X+2+rnd()*(A-4),Y+2+rnd()*(B-4),z);const r=(1+rnd()*1.1)*scale;o+=`<circle cx="${f(a)}" cy="${f(b-r*.8)}" r="${f(r)}" fill="${t.tree}" stroke="${t.treeLine}" stroke-width=".5"/>`}};
 const spiral=(X,Y,R,z1)=>{for(let k=0;k<z1/3.1;k++){const z=k*3.1;const pts=n=>Array.from({length:33},(_,i)=>{const a=i*Math.PI/16;return[X+Math.cos(a)*n,Y+Math.sin(a)*n,z+i/32*3.1]});
   const p=pts(R),q=pts(R*.42);poly(p,t.deck,'none');poly([...p.slice(0,17),...p.slice(0,17).reverse().map(([x,y,v])=>[x,y,v+1])],t.left,t.line,.6);poly([...p.slice(16),...p.slice(16).reverse().map(([x,y,v])=>[x,y,v+1])],'none',t.line,.4);line(q,.5)}
   const e=n=>Array.from({length:33},(_,i)=>{const a=i*Math.PI/16;return[X+Math.cos(a)*n,Y+Math.sin(a)*n,z1]});poly(e(R),t.top);poly(e(R*.42),t.deep)};
 // 场地
 if(base){const[x0,y0,x1,y1,d]=[-50,-38,48,46,5.5],e=(pts,fill,sw=7)=>poly(pts,fill,fill,sw,'stroke-linejoin="round"');
  const g=(id,c0,c1,v)=>`<linearGradient id="${id}" ${v}><stop offset="0" stop-color="${c0}"/><stop offset="1" stop-color="${c1}"/></linearGradient>`,V='x1="0" y1="0" x2="1" y2="1"',D='x1="0" y1="0" x2="0" y2="1"';
  o+=`<defs>${g('bT'+kind+w,'#ffffff','#f7f4ee',V)}${g('bL'+kind+w,'#e3dcd1','#d5ccbe',D)}${g('bR'+kind+w,'#d3cabc','#c3b8a7',D)}${g('bG'+kind+w,'#ddd5c9','#ebe5dc',D)}</defs>`;
  const sh=(k,b,op)=>{o+=`<g style="filter:blur(${b}px)" opacity="${op}">`;poly([[x0+k,y0+k,-d],[x1+k,y0+k,-d],[x1+k,y1+k,-d],[x0+k,y1+k,-d]],'#8a7256','none');o+='</g>'};sh(9,20,.34);sh(3,7,.30);
  e([[x0,y1,-d],[x1,y1,-d],[x1,y1,0],[x0,y1,0]],`url(#bL${kind}${w})`);e([[x1,y0,-d],[x1,y1,-d],[x1,y1,0],[x1,y0,0]],`url(#bR${kind}${w})`);e([[x0,y0,0],[x1,y0,0],[x1,y1,0],[x0,y1,0]],`url(#bT${kind}${w})`);
  poly([[x0+1,32,0],[x1-1,32,0],[x1-1,42,0],[x0+1,42,0]],`url(#bG${kind}${w})`,'none');line([[x0+1,32,0],[x1-1,32,0]],1.6,'rgba(120,98,74,.34)');line([[x0+1,42,0],[x1-1,42,0]],1.4,'#fff');line([[x0+4,37,0],[x1-4,37,0]],.7,'#b9ad9c','stroke-dasharray="7 6"');}
 if(context===true&&!base){for(const[x,y,a,b,c]of[[-70,-52,26,20,14],[-36,-56,22,18,20],[-6,-56,30,18,11],[-76,-22,18,30,9],[48,-46,20,26,16]])box(x,y,0,a,b,c,t.ctx,t.ctx,t.ctx,.5,t.ctxLine);}
 if(context&&!base){poly([[-50,32,0],[48,32,0],[48,42,0],[-50,42,0]],t.road,'none');line([[-50,37,0],[48,37,0]],.6,t.ctxLine,'stroke-dasharray="6 5"');}
 poly([[-42,-30,0],[40,-30,0],[40,28,0],[-42,28,0]],t.site,t.line,.8,'stroke-dasharray="7 3 1.5 3"');
 for(const[x,y]of[[-38,-26],[-26,-27],[-12,-27],[4,-27]])tree(x,y,2.3);
 if(kind==='A'){const z=deck(-30,-20,52,32,5,8);stripes(-30,-20,52,32,z);spiral(30,-8,8,z);}
 if(kind==='B'){const z=deck(-34,-22,30,40,6,8);stripes(-34,-22,30,40,z);const y=deck(-4,-22,36,18,4,6);green(-4,-22,36,18,y);poly([[0,0,0],[36,0,0],[36,22,0],[0,22,0]],t.plaza,t.line,.5);for(const[x,yy]of[[6,6],[14,6],[22,6],[30,6]])tree(x,yy,2.4);}
 if(kind==='C'){const y=deck(-34,-24,60,18,5,0.01);green(-34,-24,60,18,y);for(let k=0;k<4;k++)box(-24+k*13,-6,6.2+(k%2)*3.1,4,6,.6,t.accent,t.accent,t.accent2);const z=deck(-34,0,60,18,4,7);green(-34,0,60,18,z);}
 for(const[x,y]of[[-36,25],[-24,25],[-12,25],[0,25],[12,25],[24,25],[35,25],[36,12]])tree(x,y,2.2);
 return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="停车楼方向 ${kind} 轴测示意">${o}</svg>`;
}
