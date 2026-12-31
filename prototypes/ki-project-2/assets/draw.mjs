import fs from 'node:fs';


for(const name of ['A','B']){
let n=327; const rand=()=>(n=n*16807%2147483647)/2147483647;
const col={ink:'#68645f',silver:'#beb9b2',dark:'#302e2b',white:'#fffefa',brick:'#df6337',glass:'#bbbcb5'};
const prefix='ki2'+name,ref=id=>'url(#'+prefix+id+')',a=x=>+x.toFixed(1);
const p=(x,y,z=0)=>[a(301+2.63*(x-54)-1.93*(y-42)),a(147+.78*(x-54)+1.06*(y-42)-3.04*z)];
const xy=points=>points.map(v=>p(...v).join(',')).join(' ');
const C=col.ink,W=col.white,O=col.brick;
let S='<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 600 250" width="600" height="250" stroke-linejoin="round" stroke-linecap="round">';
function group(attrs=''){S+='<g '+attrs+'>'}function end(){S+='</g>'}
function line(pts,stroke=C,size=.45,fill='none'){S+='<path d="M'+pts.map(r=>p(...r).join(' ')).join('L')+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="'+size+'"/>'}
function lines(seg,stroke=C,width=.4){
 if(!seg.length)return; S+='<path d="'+seg.map(set=>'M'+set.map(r=>p(...r).join(' ')).join('L')).join('')+'" fill="none" stroke="'+stroke+'" stroke-width="'+width+'"/>'}
function poly(pts,fill,stroke='none',size=.5,opts=''){S+='<polygon points="'+xy(pts)+'" fill="'+fill+'"'+(stroke==='none'?'':' stroke="'+stroke+'" stroke-width="'+size+'"')+opts+'/>'}
function top(x,y,w,d,z=0,fill=W,stroke=C,size=.43){poly([[x,y,z],[x+w,y,z],[x+w,y+d,z],[x,y+d,z]],fill,stroke,size)}
function box(x,y,w,d,z,h,fill=W,fg='#e6e3dc',sg='#c0bcb4',stroke=C,size=.5){
 const X=x+w,Y=y+d,Z=z+h;
 poly([[x,Y,z],[X,Y,z],[X,Y,Z],[x,Y,Z]],fg,stroke,size);
 poly([[X,Y,z],[X,y,z],[X,y,Z],[X,Y,Z]],sg,stroke,size);top(x,y,w,d,Z,fill,stroke,size);
}
function shadow(x,y,w,d,h,base=0,intensity=.16){
 const dx=h*1.31,dy=-h*.56,X=x+w,Y=y+d;
 poly([[x,y,base],[x+dx,y+dy,base],[X+dx,y+dy,base],[X+dx,Y+dy,base],[X,Y,base],[x,Y,base]],'#403c34','none',0,' opacity="'+intensity+'"');
}
S+='<defs>';
S+='<radialGradient id="'+prefix+'fade"><stop offset="0" stop-color="white"/><stop offset=".53" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/></radialGradient><mask id="'+prefix+'mist" maskUnits="userSpaceOnUse" x="0" y="0" width="600" height="250"><rect width="600" height="250" fill="'+ref('fade')+'"/></mask>';
for(let k=0;k<5;k++){
 let r=k===4?4.2:7+rand()*2.6,h=k===4?16:12+rand()*3;
 const tint=['#d9d6c8','#e6e3d7','#b9b7a8','#f3f1e7','#c6c3af'][k];
 group('id="'+prefix+'t'+k+'"');
 S+='<ellipse cx="5" cy="-4" rx="'+(r+2)+'" ry="'+r*.49+'" transform="rotate(-22 5 -4)" fill="#696556" fill-opacity=".23"/><path d="M0 0V-11M0-6l-3-4M0-4l3-5" stroke="#665e50" fill="none" stroke-width=".8"/>';
 let pts=[],spine=[];
 for(let j=0;j<32;j++){const theta=j*Math.PI/16,s=.85+rand()*.22;pts.push([a(Math.cos(theta)*r*s),a(Math.sin(theta)*(k===4?12:r)*s-h)])}
 S+='<path d="M'+pts.join('L')+'Z" fill="'+tint+'" stroke="#8a8679" stroke-width=".45"/>';
 S+='<path d="M'+pts.slice(0,12).join('L')+'Q'+r*.62+' -'+h*.52+' '+r*.55+' -'+h*1.3+'Z" fill="#59564c" fill-opacity=".18"/>';
 S+='<path d="M-3 -'+(h-1)+'l1-3m-2 2l0-2m5 3l1-1m-2 3l1-2" stroke="#fffefa" opacity=".9" stroke-width=".55"/>';end()
}
S+='</defs>';
function tree(x,y,scale=1,type=0,z=0){const [u,v]=p(x,y,z);S+='<use xlink:href="#'+prefix+'t'+type+'" transform="translate('+u+' '+v+') scale('+a(scale)+')"/>'}
function row(x,y,dx,dy,count,size=1){for(let i=0;i<count;i++)tree(x+i*dx+rand()-.5,y+i*dy+rand()-.5,(.78+rand()*.35)*size,Math.floor(rand()*4))}
function site(){
 group('mask="'+ref('mist')+'" opacity=".74"');
 let grid=[];
 for(let i=-90;i<=180;i+=8){grid.push([[i,-90],[i,180]],[[-90,i],[180,i]])}
 lines(grid,'#c9c5bd',.45);
 for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
  if(i===0&&j===0)continue;const x=i*121,y=j*98;
  top(x,y,108,84,0,'#f2efe8','#a5a193',.45);
  for(let b=0;b<3;b++)for(let c=0;c<3;c++){
   if(rand()<.25)continue;let bx=x+4+b*34,by=y+4+c*27,bw=14+rand()*14,bd=11+rand()*10,H=3+rand()*7;
   shadow(bx,by,bw,bd,H,0,.08);box(bx,by,bw,bd,0,H,'#fdfbf5','#e3e0d9','#cfccc4','#a9a49b',.4);
  }
 }
 row(-3,7,0,8.2,12,1.04);row(110,4,0,8,11,1.1);
 row(3,-4,7,0,15);row(4,88,8,0,15);
 group('stroke-dasharray="4 5"');lines([[[114,-50],[114,140]],[[-45,91],[161,91]],[[-6,-36],[-6,124]],[[-62,-7],[170,-7]]],'#a39b90',.65);end();end();
 group('opacity=".89"');top(0,0,108,84,0,'#e8e5db','#a4a094',.5);top(1.7,1.7,104.6,80.6,0,'#e1ddcf','#ada898',.43);
 top(5,5,98,72,.01,'#efede5','none');
 let grid2=[];for(let i=5;i<=103;i+=4)grid2.push([[i,5],[i,77]]);for(let i=5;i<=77;i+=4)grid2.push([[5,i],[103,i]]);
 lines(grid2,'#d0ccbf',.32);end();
 for(const [x,y,w,d] of [[4,3,41,4],[58,3,40,4],[2,12,4,57],[101,14,4,54]])top(x,y,w,d,0,'#d0cdbb','#b7b19d',.38);
 row(6,5,6,0,7);row(60,5,6,0,7);row(4,12,0,6.4,10);
}
function front(x,y,w,z,h,side,step=3.3,opt=''){
 const U=(t,b)=>side?[x,y+t,b]:[x+t,y,b];
 poly([U(0,z),U(w,z),U(w,z+h),U(0,z+h)],side?'#777773':'#999993','#5d5954',.55);
 let len=w/Math.max(1,Math.round(w/step)),st=[],hi=[],sh=[];
 for(let i=0;i<w-.1;i+=len){
  let k=Math.min(i+len,w);
  poly([U(i,z+.18),U(k-.14,z+.18),U(k-.14,z+h-.24),U(i,z+h-.24)],rand()<.23?(side?'#999791':'#bcbcb4'):(side?'#85847d':'#a8aba4'));
  if(rand()<.48)sh.push([U(i+.24,z+.19),U(k-.1,z+h-.55)]);
  st.push([U(i,z),U(i,z+h)]);hi.push([U(i+.24,z),U(i+.24,z+h)]);
 }
 lines(sh,'#c4c9c4',.36);line([U(0,z+h-.52),U(w,z+h-.52)],'#46453e',1.5);
 line([U(0,z+h*.68),U(w,z+h*.68)],'#5c5b55',.48);
 lines(st,'#4b4943',.65);lines(hi,side?'#dad5cc':'#fffdf3',.67);
 const fins=[];for(let j=.08;j<=w+.08;j+=len*(opt==='screen'?1:3))fins.push([U(j,z),U(j,z+h)]);
 lines(fins,side?'#bfb9ae':'#ede9df',opt==='screen'?1.5:1.8);
}
function hall(x,y,w,d,z,floors,options=''){
 const X=x+w,Y=y+d,fl=4.25,H=fl*floors;
 for(let k=0;k<floors;k++){
  let base=z+k*fl;
  front(x,Y,w,base,fl,false,options.includes('fins')?1.65:2.6,k>0&&options.includes('fins')?'screen':'');
  front(X,y,d,base,fl,true,2.2,k>0?'screen':'');
  if(k>0 && options.includes('solid'))poly([[x,Y,base],[x+w*.28,Y,base],[x+w*.28,Y,base+fl],[x,Y,base+fl]],'#eeeae3',C,.5);
  if(k>0 && options.includes('brick'))poly([[X,y,base],[X,y+d*.65,base],[X,y+d*.65,base+fl],[X,y,base+fl]],'#ad4928','#9e4526',.5);
  box(x-.45,y-.45,w+.9,d+.9,base+fl-.76,.82,W,'#eeebe4','#d3cfc7','#6a665e',.48);
 }
 const topz=z+H+.08;
 top(x+.7,y+.7,w-1.4,d-1.4,topz,options.includes('warm')?'#f9e6d5':'#f8f6f0','#aca696',.47);
 line([[x+.7,Y-.7,topz],[x+.7,y+.7,topz],[X-.7,y+.7,topz]],'#c8c3b9',1.15);
 if(options.includes('light')){
  for(let i=0;i<Math.floor((w-9)/8);i++){
   const q=x+5+i*8;
   shadow(q,y+4,3,d-8,1,topz,.13);box(q,y+4,3,d-8,topz,.85,'#ccceca','#e1dbcc','#aeaaa0','#948f85',.44);
   line([[q+1.5,y+4,topz+.87],[q+1.5,Y-4,topz+.87]],'#fff',.6);
  }
 }else{
  let x1=x+w*.13,y1=y+d*.17,ww=Math.min(w*.25,10),dd=Math.min(d*.26,5);
  shadow(x1,y1,ww,dd,1.6,topz,.17);box(x1,y1,ww,dd,topz,1.36,W,'#e2dfd7','#bcb9af','#99958c',.44);
 }
}
function plaza(x,y,w,d){
 top(x,y,w,d,.05,'#f3f0e7','#b2ac9d',.38);
 let fine=[];for(let i=x;i<=x+w;i+=2.2)fine.push([[i,y,.08],[i,y+d,.08]]);for(let j=y;j<y+d;j+=2.2)fine.push([[x,j,.08],[x+w,j,.08]]);lines(fine,'#ccc6bb',.27);
}
function accent(x,y,w,d,z){
 shadow(x,y,w,d,4,z,.15);box(x,y,w,d,z,4.25,'#ee7848',O,'#a84423','#963710',.54);
 const X=x+w,Y=y+d;
 poly([[x+1,Y,z+.34],[X-1,Y,z+.34],[X-1,Y,z+3.7],[x+1,Y,z+3.7]],'#6b3325','#8c381e',.38);
 const mm=[];for(let i=x+1.2;i<X-1;i+=2.2)mm.push([[i,Y,z+.34],[i,Y,z+3.7]]);
 lines(mm,'#f7996c',.45);
 box(x-.4,Y,w+.8,2.1,z+3.6,.25,'#fb9668','#bf4e26','#b84b20','#a94827',.46);
 line([[x+.5,y+.5,z+4.26],[X-.5,y+.5,z+4.26],[X-.5,Y-.5,z+4.26]],'#b44821',.64);
}
function stairs(x,y,w,d){
 for(let i=0;i<6;i++){top(x,y+i*d/6,w,d/6,1-i*.17,'#eeeee5','#a6a094',.44)}
}
function garden(x,y,w,d,num){
 top(x,y,w,d,.2,'#d4d1bf','#aba78e',.34);
 for(let j=0;j<num;j++)tree(x+rand()*w,y+rand()*d,.68+rand()*.49,Math.floor(rand()*5),.3);
}
site();
if(name==='A'){
 plaza(36,61,38,23);for(const r of [[10,9,85,18,14],[10,27,18,26,10],[74,27,21,26,14],[10,53,85,17,10]])shadow(...r);
 box(8,7,89,65,0,.94,'#efece6','#d4cec4','#b7b3aa');stairs(37,72,34,7);
 hall(10,9,85,18,1,3,'solid light');shadow(10,27,18,26,10,1,.17);hall(10,27,18,26,1,2,'fins');
 plaza(29,28,44,24);garden(33,32,25,12,7);garden(62,31,7,18,3);
 hall(74,27,21,26,1,3,'fins');hall(10,53,31,17,1,2,'light fins');
 accent(41,53,25,19,1);
 box(41,53,25,10,5.3,4.2,'#e97543','#da592b','#a9481e','#a84419',.45);
 for(let i=41;i<66;i+=1.25)line([[i,63,5.38],[i,63,9.44]],'#9c3b1a',.45);
 line([[41,63,9.5],[66,63,9.5]],'#ffb085',1);
 for(let i=42;i<=65;i+=2.3)line([[i,63.2,5.27],[i,71.75,5.27]],'#d3592e',.34);hall(66,53,29,17,1,2,'solid');
 garden(6,76,27,5,5);garden(76,76,22,5,4);
}else{
 plaza(2,29,103,22);plaza(44,3,18,80);
 for(const r of [[9,9,35,20,14],[61,9,36,20,16],[9,52,35,21,9],[61,52,36,21,11]])shadow(...r);
 box(7,7,39,24,0,.9,W,'#c9c4b7','#b7b0a7');stairs(15,31,29,4);hall(9,9,35,20,1,3,'light fins');accent(20,29,21,3,1);
 box(59,7,40,24,0,.9,W,'#c9c4b7','#b7b0a7');stairs(64,31,24,4);hall(61,9,36,20,1,4,'solid');accent(67,29,21,3,1);
 row(7,40,6,0,7,.8);row(60,40,7,0,6,.8);row(48,20,0,6,4,.84);
 box(7,50,39,25,0,.9,W,'#c9c4b7','#b7b0a7');hall(9,52,35,21,1,2,'fins solid');stairs(41,75,24,5);
 box(59,50,40,25,0,.9,W,'#c9c4b7','#b7b0a7');
 shadow(44,60,17,10,5);box(44,60,17,10,5.3,4.25,'#ef7440',O,'#ae4b25','#a4411a',.55);
 for(let i=44.4;i<61;i+=1)line([[i,70,5.4],[i,70,9.45]],'#9d3c18',.5);hall(61,52,36,21,1,2,'light fins');
 row(8,79,6,0,6,.9);row(69,79,6,0,6,.9);
}
row(102,14,0,7,9,.92);
S+='</svg>';fs.writeFileSync(new URL(name+'.svg',import.meta.url),S);
}
