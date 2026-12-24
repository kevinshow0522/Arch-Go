'use strict';
(async () => {
const T=KIThree, $=id=>document.getElementById(id), mode=document.body.dataset.mode, demo=mode==='demo';
const title=$('title').textContent;
const canvas=$('view'), renderer=new T.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true});
renderer.outputColorSpace=T.SRGBColorSpace;
renderer.shadowMap.enabled=demo;renderer.shadowMap.type=T.PCFShadowMap;
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
const scene=new T.Scene(), camera=new T.OrthographicCamera(-1,1,1,-1,.001,1000);
scene.background=new T.Color(0xefefe9);
const controls=new T.OrbitControls(camera,canvas);
controls.enableDamping=false;controls.maxPolarAngle=Math.PI-.001;
const vec=(...a)=>new T.Vector3(...a);
let groups=[],root,art=mode==='pattern',time=0,playing=false,last=0,dirty=true;
const change=()=>{dirty=true};controls.addEventListener('change',change);
function pavilion(){
 const building=new T.Group(), materials=new Map();
 function box(g,x,y,z,w,h,d,color){
  if(!materials.has(color)) materials.set(color,new T.MeshStandardMaterial({color,roughness:.82}));
  const m=new T.Mesh(new T.BoxGeometry(w,h,d),materials.get(color));
  m.position.set(x,y,z);m.castShadow=m.receiveShadow=true;g.add(m);
 }
 const stone=0xf1eada,white=0xfffdf6,glass=0x365a5c,mullion=0x253d40,wood=0xb65d32;
 for(let i=0;i<3;i++){
  const g=new T.Group();building.add(g);g.name=['01   架空入口','02   展览层','03   观景层'][i];
  const x=[0,-.6,.7][i],w=[15.8,14.6,13.4][i],d=[10,9,7.8][i];
  box(g,x,.16,0,w,.32,d,stone);
  if(!i){
   box(g,0,-.17,0,19,.34,13.2,0xd5d4c9);
   for(let n=0;n<3;n++)box(g,-3,.04+n*.04,5.75-n*.26,5,.08+n*.08,.54,stone);
  }
  const z0=d/2-(i===1?1.1:1.6), cx=i===0?1.65:x, wall=i===0?8.8:w-2.5;
  box(g,cx,1.6,-.2,wall,2.54,2*z0-.4,glass);
  for(let n=0;n<=14;n++)for(const side of [-1,1])
    box(g,cx-wall/2+wall*n/14,1.6,-.2+side*(z0-.19),.052,2.58,.073,mullion);
  for(let n=0;n<5;n++)for(const side of [-1,1])box(g,cx+side*wall/2,1.6,-z0+(z0*2-.4)*n/4,.07,2.56,.055,mullion);
  for(let n=0;n<=6;n++)for(const side of [-1,1])box(g,x-w/2+.6+(w-1.2)*n/6,1.58,side*(d/2-.5),.116,2.56,.116,white);
  if(i===0)box(g,-4.95,1.58,-.7,1.4,2.56,5.4,wood);
  if(i===1){
   for(let n=0;n<26;n++)box(g,x-w/2+.74+n*.296,1.56,d/2-.71,.086,2.55,.44,wood);
   for(let n=0;n<16;n++)box(g,x+w/2-.75,1.56,-3.7+n*.32,.43,2.54,.086,wood);
  }
  if(i===2){
   box(g,x+3,1.56,.4,1.34,2.58,5.54,wood);
   for(let n=0;n<4;n++){
    const xx=x-4+n*2.4;
    box(g,xx,3.17,-.38,1.24,.24,3.3,stone);
    box(g,xx,3.3,-.38,1.08,.035,3.14,0x819d9f);
   }
  }
  box(g,x,2.96,0,w,.24,d,white);
 }
 return building;
}
function splitModel(){
 const gap=Number($('gap').value);
 $('gapN').textContent=gap+'%';
 if(demo)groups.forEach((g,i)=>{g.position.y=i*(3.08+gap*.038)});
 change();
}
function frame(reset=true){
 if(!root)return;
 const bounds=new T.Box3().setFromObject(root,true);
 if(bounds.isEmpty() || !isFinite(bounds.getSize(vec()).length()))throw Error('模型缺少可显示的几何');
 const center=bounds.getCenter(vec()), size=Math.max(.001,bounds.getSize(vec()).length());
 if(reset){
  const [x,y,z]={axon:[1,.67,1.54],front:[0,0,1],side:[1,0,0],top:[0,1,.0001]}[$('angle').value];
  camera.position.copy(center).addScaledVector(vec(x,y,z).normalize(),size*2);
  camera.zoom=1;controls.target.copy(center);
 }
 const a=canvas.clientWidth/Math.max(1,canvas.clientHeight);
 const h=size*.51/Math.min(1,a);
 Object.assign(camera,{left:-h*a,right:h*a,top:h,bottom:-h,near:size/10000,far:size*6});
 camera.updateProjectionMatrix();controls.update();change();
}
function groupList(g){
 let a=g.children.filter(o=>!new T.Box3().setFromObject(o).isEmpty());
 while(a.length===1&&!a[0].isMesh&&a[0].children.length) a=a[0].children.filter(o=>!new T.Box3().setFromObject(o).isEmpty());
 return a.length>1 ? a : [];
}
async function openModel(){
 let parser;
 if(demo)root=pavilion();
 else{
  const raw=atob($('binary').textContent.trim()), buf=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)buf[i]=raw.charCodeAt(i);
  const mgr=new T.LoadingManager();
  mgr.setURLModifier(u=>{if(!/^(blob:|data:)/i.test(u))throw Error('已阻止外部资源');return u});
  const parsed=await new T.GLTFLoader(mgr).parseAsync(buf.buffer,'');
  root=parsed.scene;parser=parsed.parser;
  root.traverse(o=>{if(o.isLight)o.visible=false});
 }
 scene.add(root);
 groups=demo?root.children:groupList(root);
 const names=groups.map((g,i)=>{
  const idx=parser?.associations.get(g)?.nodes;
  const raw=parser?.json.nodes?.[idx]?.name;
  return (typeof raw==='string' && raw.trim()?raw:g.name)||('分组 '+(i+1));
 });
 const counts=new Map();
 names.forEach(name=>counts.set(name,(counts.get(name)||0)+1));
 names.forEach((name,i)=>$('layers').add(new Option(counts.get(name)>1?name+' · '+(i+1):name,String(i))));
 $('layers').disabled=!groups.length;
 $('split').hidden=!demo;
 $('about').textContent=demo?'这是一座虚构的三层展亭。拉开楼层观察各层关系，或单独查看一层。':(groups.length?'按模型中的场景分组查看。保留原始分组顺序。':'模型未分出多个可独立查看的顶层组。');
 scene.add(new T.HemisphereLight(0xfaffff,0xe9e3d8,1.86));
 const sun=new T.DirectionalLight(0xfff6e8,2.23);
 sun.position.set(-9,19,11);sun.castShadow=demo;
 if(demo){
  Object.assign(sun.shadow.camera,{left:-18,right:18,top:20,bottom:-15,near:.1,far:52});
  sun.shadow.mapSize.set(2048,2048);sun.shadow.normalBias=.014;sun.shadow.bias=-.00008;
  const ground=new T.Mesh(new T.PlaneGeometry(300,300),new T.ShadowMaterial({color:0x435353,opacity:.17}));
  ground.rotation.x=-Math.PI/2;ground.position.y=-.35;ground.receiveShadow=true;scene.add(ground);
 }
 scene.add(sun);splitModel();frame();
}
const graphic=new T.Scene(), ortho=new T.OrthographicCamera(-1,1,1,-1,.1,10);
ortho.position.z=2;graphic.background=scene.background;
const U={seed:{value:0},columns:{value:84},phase:{value:0},form:{value:0}};
const shader=new T.ShaderMaterial({uniforms:U,vertexShader:[
 'varying vec2 st;',
 'void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}'
].join('\n'),fragmentShader:[
 'varying vec2 st; uniform float seed,columns,phase,form;',
 'void main(){',
 ' vec2 count=vec2(columns,columns*2.0/3.0);',
 ' vec2 p=vec2(st.x,1.0-st.y)*count;',
 ' vec2 a=(floor(p)+0.5)/count;',
 ' float x=a.x, y=a.y, t=seed*.073+phase;',
 ' float f=form<.5? 14.*y+3.6*sin(5.*x+t)+1.2*cos(8.*x+3.*y-t*.6)+t : 37.*length((a-vec2(.47+.17*sin(t),.51+.13*cos(t)))*vec2(1.5,1.))+t;',
 ' float k=.5+.5*sin(f); float r=.065+.416*k;',
 ' float d=length(fract(p)-.5); float aa=max(fwidth(p.x)*.58,.002);',
 ' vec3 ink=mix(vec3(9.,67.,72.), vec3(191.,77.,34.),step(.935,k));',
 ' gl_FragColor=vec4(mix(vec3(250.,248.,238.),ink,1.-smoothstep(r-aa,r+aa,d))/255.,1.);',
 '}'
].join('\n')});
const quad=new T.Mesh(new T.PlaneGeometry(3,2),shader);graphic.add(quad);
function layout(){
 const w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight);
 renderer.setSize(w,h,false);const a=w/h,v=Math.max(1.3,1.7/a);
 Object.assign(ortho,{left:-a*v,right:a*v,top:v,bottom:-v});ortho.updateProjectionMatrix();
 frame(false);change();
}
function resetPattern(){
 const p=JSON.parse($('params').textContent)||{seed:37,cols:84,form:0,phase:0};
 play(false);time=p.phase;$('shape').value=p.form;$('seed').value=p.seed;$('cols').value=p.cols;sync();
}
function sync(){
 for(const id of ['cols','seed'])$(id+'N').textContent=$(id).value;
 U.seed.value=+$('seed').value;U.columns.value=+$('cols').value;U.form.value=+$('shape').value;U.phase.value=time;change();
}
function download(blob,name){
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
function svg(){
 const cols=U.columns.value,rows=cols*2/3,seed=U.seed.value,form=U.form.value,phase=U.phase.value;
 const t=seed*.073+phase,{sin,cos,hypot}=Math,unit=1500/cols;
 const data=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1500 1000" width="1500" height="1000">',
 '<metadata>'+JSON.stringify({version:1,cols,seed,form,phase})+'</metadata>','<rect width="1500" height="1000" fill="#faf8ee"/><g id="pattern">'];
 for(let i=0;i<rows;i++)for(let j=0;j<cols;j++){
  const x=(j+.5)/cols,y=(i+.5)/rows;
  const f=!form ? 14*y+3.6*sin(5*x+t)+1.2*cos(8*x+3*y-t*.6)+t : 37*hypot((x-.47-.17*sin(t))*1.5,y-.51-.13*cos(t))+t;
  const k=.5+.5*sin(f),r=unit*(.065+.416*k);
  data.push('<circle cx="'+(1500*x).toFixed(4)+'" cy="'+(1000*y).toFixed(4)+'" r="'+r.toFixed(4)+'" fill="'+(k>=.935?'#bf4d22':'#094348')+'"/>');
 }
 data.push('</g></svg>');return new Blob(data,{type:'image/svg+xml;charset=utf-8'});
}
function play(p){playing=p;$('play').textContent=p?'暂停':'播放变化';last=0}
function switchMode(on){
 art=on;controls.enabled=!art;play(false);
 $('modelTab').setAttribute('aria-pressed',String(!on));$('artTab').setAttribute('aria-pressed',String(on));
 $('art').hidden=!on;$('model').hidden=on;
 $('title').textContent=on?(mode==='pattern'?title:'点阵研究'):title;
 canvas.setAttribute('aria-label',on?'点阵图案':'三维建筑模型');
 $('stamp').textContent=on?'生成图形  /  3 ∶ 2':demo?'虚构示例  /  三层展亭':'GLB  /  默认姿态';
 $('tag').textContent=on?'02   /   GLSL':'01   /   THREE.JS';
 $('help').textContent=on?'画面可暂停后导出':'拖动旋转 · 滚轮缩放 · 右键平移';
 $('legend').textContent=on?'用于视觉推敲。圆点尺寸没有对应到实际孔径。':demo?'示例仅演示浏览操作，未使用项目模型。':'分组来自导出模型。光照为查看器预设，尺寸和材质请回源模型核对。';
 $('save').textContent=on?'保存 SVG':'保存 PNG';change();
}
function render(){if(art)renderer.render(graphic,ortho);else renderer.render(scene,camera);dirty=false}
function loop(now){
 if(playing&&!document.hidden){
  if(last)time+=Math.min((now-last)*.00052,.05);last=now;U.phase.value=time;change();
 }
 if(dirty)render();requestAnimationFrame(loop);
}
$('layers').onchange=()=>{groups.forEach((o,i)=>{o.visible=$('layers').value==='all'||String(i)===$('layers').value});change()};
$('angle').onchange=()=>frame();
$('gap').oninput=()=>{splitModel();frame(false);if(root){const center=new T.Box3().setFromObject(root).getCenter(vec());camera.position.add(center.clone().sub(controls.target));controls.target.copy(center)}controls.update()};
$('modelTab').onclick=()=>switchMode(false);$('artTab').onclick=()=>switchMode(true);
for(const id of ['seed','cols','shape'])$(id).oninput=()=>{time=0;sync()};
$('play').onclick=()=>play(!playing);
$('reset').onclick=()=>{
 if(art){resetPattern()}
 else{$('angle').value='axon';$('layers').value='all';$('gap').value=0;$('layers').onchange();splitModel();frame()}
};
$('save').onclick=()=>{
 if(art){play(false);render();download(svg(),'KI-pattern-'+U.seed.value+'.svg')}
 else{render();canvas.toBlob(b=>{if(b)download(b,'KI-view.png')},'image/png')}
};
canvas.addEventListener('webglcontextlost',()=>{$('message').hidden=false;$('message').textContent='图形上下文已丢失，请刷新页面或减小模型。'});
if(mode!=='demo')document.querySelector('nav').hidden=true;
if(mode!=='pattern')await openModel();
switchMode(art);layout();resetPattern();new ResizeObserver(layout).observe($('stage'));requestAnimationFrame(loop);
})().catch(e=>{document.getElementById('message').hidden=false;document.getElementById('message').textContent='无法显示。请检查 WebGL 2 或模型数据。 '+e.message;document.querySelectorAll('button,input,select').forEach(b=>b.disabled=true);console.error(e)});
