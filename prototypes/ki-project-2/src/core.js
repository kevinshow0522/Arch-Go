
const icons={
 home:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 task:'M9 4H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-4M9 2h6v5H9z M8 14l3 3 5-6',
 folder:'M3 7V5a1 1 0 0 1 1-1h6l2 3h8a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M3 10h18',
 metric:'M3 3v18h18 M7 16v-5m5 5V6m5 10V9',
 history:'M3 5v5h5 M3.5 9a9 9 0 1 1 .5 7M12 7v5l3 2',
 search:'M18 10.5a7.5 7.5 0 1 0-15 0 7.5 7.5 0 1 0 15 0M16.5 16.5 22 22',
 moon:'M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14z',
 sun:'M17 12a5 5 0 1 0-10 0 5 5 0 1 0 10 0M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
 bell:'M5 10a7 7 0 0 1 14 0v4l2 4H3l2-4ZM10 21q2 2 4 0',
 check:'M5 12l4 4 10-10',arr:'M4 12h16m-6-6 6 6-6 6',right:'m9 5 7 7-7 7',down:'m5 9 7 7 7-7',back:'M20 12H4m7-7-7 7 7 7',
 add:'M12 4v16M4 12h16',x:'M6 6l12 12M6 18 18 6',file:'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6M9 17h4',
 upload:'M12 16V3m-5 5 5-5 5 5M3 16v5h18v-5',export:'M12 3v13m-5-5 5 5 5-5M3 16v5h18v-5',
 branch:'M5 20V7m0 8q12 0 12-9M2 6l3-3 3 3m6 0 3-3 3 3',
 edit:'m4 16 13-13 4 4-13 13-5 1zM14 6l4 4',
 layer:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
 switch:'M2 7h18l-4-4m6 14H4l4 4',undo:'M3 11l5-5m-5 5 5 5M3 11h11q7 0 7 8',clock:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2',
 ai:'M11 3l2.3 6.7L20 12l-6.7 2.3L11 21l-2.3-6.7L2 12l6.7-2.3zM20 2v5m-2.5-2.5h5',plan:'M3 3h18v18H3zM12 3v9h9M3 15h5m0-3v9',
 more:'M5 12h.01M12 12h.01M19 12h.01',eye:'M2 12q10-16 20 0-10 16-20 0M15 12a3 3 0 1 0-6 0 3 3 0 0 0 6 0',
 box:'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
 save:'M5 3h12l4 4v14H3V3zM7 3v6h9V3M7 21v-7h10v7'
};
const $=id=>document.getElementById(id),val=id=>$(id)?.value.trim()||'',E=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const ic=(i,c='')=>`<svg viewBox="0 0 24 24" class="icon ${c}" aria-hidden="true"><path d="${icons[i]||icons.file}"/></svg>`;
const act=(o,id='')=>`data-op="${o}" data-id="${E(id)}"`;
const btn=(l,o,id='',icon='',c='')=>`<button type="button" ${act(o,id)} class="btn ${c}">${icon?ic(icon):''}${l}</button>`;
const tool=(l,o,i)=>`<button type="button" class="iconbtn" aria-label="${l}" title="${l}" ${act(o)}>${ic(i)}</button>`;
const link=(l,o,id='',i='right')=>`<button type="button" class="link" ${act(o,id)}>${l}${i?ic(i):''}</button>`;
const tag=(s,c='')=>`<span class="tag ${c}">${E(s)}</span>`, code=s=>`<span class="code">${E(s)}</span>`;
const head=(s,n='',right='',hot=false)=>`<div class="head"><h2>${s}${n!==''?`<span class="n ${hot?'priority':''}">${n}</span>`:''}</h2>${right}</div>`;
const fact=(l,v)=>`<div class="fact"><span>${l}</span><div>${v}</div></div>`;
const empty=(s,extra='')=>`<div class="empty">${ic('layer')}<p>${s}</p>${extra}</div>`;
const notice=(s,c='notice')=>`<div class="${c} space">${s}</div>`;
const actions=(...a)=>`<div class="actions">${a.join('')}</div>`;
const field=(id,title,v='',ph='',rows=0,max=500)=>`<label for="${id}">${title}${rows?`<textarea id="${id}" rows="${rows}" maxlength="${max}" placeholder="${E(ph)}">${E(v)}</textarea>`:`<input id="${id}" maxlength="${max}" value="${E(v)}" placeholder="${E(ph)}">`}</label>`;
const opts=(items,v)=>items.map(({0:id,1:l})=>`<option value="${E(id)}" ${String(id)===String(v)?'selected':''}>${E(l)}</option>`).join('');
const select=(id,label,items,v)=>`<label for="${id}">${label}<select id="${id}">${opts(items,v)}</select></label>`;
const ownerNames=['我','GPT','Claude','设计师','项目负责人'],models=['GPT','Claude','Gemini','DeepSeek','通义千问','本地模型'];
const who=n=>`<span class="person"><span class="avatar c${ownerNames.indexOf(n)}">${E(n.slice(0,1))}</span>${E(n)}</span>`;
const tabs=[['home','项目总览'],['task','工作包'],['folder','项目目录'],['metric','主线与指标'],['history','交接记录']];
const stages=['立项与任务书','场地与案例','概念方案','方案深化','展示与交付'],shorts=['立项','研究','概念','深化','展示'];
const depths=['项目启动','项目策划','概念方案','方案设计'];
const S={ready:'待授权',work:'进行中',wait:'待补资料',review:'待检查',done:'已完成',recheck:'待复核',decide:'待确认',locked:'待上游'};
const key='KI_Project_demo_v2.0_001',uid=()=>crypto.randomUUID(),now=()=>new Date().toLocaleString('zh-CN',{hour12:false,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
const wp=id=>packs.find(w=>w.id===id), stg=w=>[0,0,0,1,1,2,3,4,4][Number(w[1])];
const names={'W1.1':'资料入库与底稿','W1.2':'项目机会判断','W2.1':'需求与投入测算','W2.3':'设计任务书','W3.1':'区位与场地概况','W3.2':'场地条件分析','W3.4':'场地综合判断','W4.1':'案例借鉴结论','W4.2':'案例平面深拆','W5.1':'概念方向比选','W5.2':'总平面与体量推演','W5.3':'功能与流线','W5.4':'立面与重点空间','W5.5':'方案比选与定向','W6.5':'综合校核与测算','W7.1':'分章出图','W7.2':'汇报合成','W7.3':'交互展示','W7.4':'效果图与影片','W8.1':'交付与归档'};
const titleOf=w=>names[w]||wp(w).title.split('（')[0];
const choices={A:['围合庭院','沿内院布置阅览区，入口集中在南侧。优先验证内院采光与开放时间。'],B:['开放街巷','用贯通街巷串联两座书楼，首层分区开放。优先验证雨天通行与门禁。']};
const stageOf=p=>stages[p.stage],cut=(s,n=45)=>s.length>n?s.slice(0,n)+'…':s;
const draft=t=>t.drafts.find(d=>d.v===t.version);
function createTask(id,w,title,owner,goal,refs=[],docs=[]){
 return {id,w,title,owner,goal,refs,docs,version:0,drafts:[],status:'ready',approved:0,history:[],auth:false,model:owner==='Claude'?'Claude':'GPT',reason:'',choice:'',gate:wp(w).chapter_end||w==='W5.1',reasons:[]};
}
function emptyProject(name,goal,depth,stage){
 return {id:uid(),name,goal,depth,stage,example:false,tasks:[],docs:[],logs:[],direction:'',main:[],metrics:[],mainV:0,metricV:0};
}
function sample(){
 const p=emptyProject('溪湾社区图书馆','让滨水步道穿过首层，为社区留一座安静的阅读庭院。',2,2);
 p.example=true;p.mainV=2;p.metricV=1;
 p.metrics=[['场地面积','6,200','㎡'],['地上建筑面积','4,800','㎡'],['建筑高度上限','18','m'],['阅览座席','360','席']];
 p.main=['保留滨水通道，让日常通行与安静阅读互不干扰。','地上建筑面积控制在 4,800 ㎡，高度不超过 18 m。','主入口朝向南侧广场，滨水一侧保留连续慢行空间。','内院组织与开放街巷均可借鉴，需进一步比较夜间管理。'];
 p.docs=[['d1','设计任务书','建议阅读座席 360 席，首层的公共功能可独立开放。','委托方需求汇总'],['d2','场地条件底图','南侧为主要到达面，东侧为滨水步道，需保持步行连续。','场地踏勘记录'],['d3','参考案例摘录','比较围合内院和开放街巷的入口、门禁与夜间使用。','研究组整理'],['d4','指标控制表','地上建筑面积 4,800 ㎡，限高 18 m。','内部控制值']].map(([id,name,text,source])=>({id,name,versions:[{text,source,time:'示例初始版本'}]}));
 function add(id,w,title,owner,status,goal,refs=[],docs=[],body='',gate=false){
 const t=createTask(id,w,title||titleOf(w),owner,goal,refs,docs);
 t.status=status;t.auth=status!=='ready';t.gate=gate||t.gate;
 if(body){t.version=1;t.drafts=[{v:1,text:body,by:owner,time:'示例初始版本'}]}
 if(status==='done'){t.checked='已核对本轮范围及所用依据。';if(t.gate)t.approved=1;}
 p.tasks.push(t);return t;
 }
 const done=(id,w,owner,txt,refs,docs)=>add(id,w,null,owner,'done',titleOf(w),refs,docs,txt);
 done('a','W1.1','GPT','已整理场地、需求与参考资料，明确本次工作边界。',[],['d1']);
 done('b','W1.2','项目负责人','以社区公共阅读和滨水空间衔接为核心目标。',['a']);
 done('c','W2.1','Claude','核对面积控制、座席和首层独立开放需求。',['b'],['d4']);
 done('d','W2.3','GPT','保留滨水公共通道，组织阅览、共享活动和后勤分区。',['c'],['d1']);
 done('e','W3.1','GPT','南接公共广场，东侧滨水。核对人行到达关系。',['d']);
 done('f','W3.2','Claude','南侧到达，东侧保留步行通道。早晚人流应与阅览区分开。',['e'],['d2']);
 done('g','W3.4','GPT',p.main[2],['e','f']);
 done('h','W4.1','Claude',p.main[3],['d'],['d3']);
 const concept=done('i','W5.1','GPT','优先明确建筑围合方式。本轮保留两个方向，下一轮再计算各方向的面积、采光和交通效率。',['g','h']);concept.approved=0;concept.goal='选择进入总平面与体量推演的方向，正式定向留到 05.9。';
 add('j','W5.2',null,'GPT','ready','依据已选方向推演场地布局、首层和体量关系。',['i'],['d4']);
 add('k','W5.3',null,'设计师','ready','比较读者、后勤和闭馆后公共通行路线。',['j']);
 add('l','W5.4',null,'设计师','ready','细化入口雨棚、首层通廊和立面开口。',['j']);
 add('m','W5.5',null,'项目负责人','ready','对照指标与估算，确定正式方案和主线。',['k','l']);
 add('n','W7.1','场地研判分析图','Claude','work','依据 03.8 的结论绘制到达关系和滨水界面分析图。',['g'],[],'主图保留场地范围和南侧到达路径，辅图表达沿河步行连续性。');
 add('o','W7.1','案例对照图','设计师','ready','按统一比例比较内院和街巷的空间组织。',['h']);
 const t=add('p','W4.2','参考案例首层平面核读','Claude','wait','补充核对闭馆后独立通行条件。',['h']);t.reason='需要首层入口与门禁示意资料。';
 add('q','W7.2','概念汇报编排','设计师','ready','仅选用已复核的同版指标与图纸。',['m','n','o']);
 const ev=(id,time,name,text,next)=>({id,time,name,text,next,actor:p.tasks.find(x=>x.id===id).owner,v:1});
 p.logs=[ev('i','示例 · 16:20','检查与交接','已比较两个方向的空间关系、入口与运营条件。','选择概念方向后启动 W5.2。'),ev('n','示例 · 15:10','开工授权','按已确认的场地分析制作图稿。','提交场地图草稿。'),ev('g','示例 · 14:35','成果确认','已采纳场地启示并更新主线卡。','分章出图可并行进行。'),ev('h','示例 · 11:10','检查与交接','案例比较完成，保留两种组织方式。','交给概念方案组。')];
 return p;
}
let db,local=true,tab=0,stage=-1,filter='active',hero='A',dialogState='',choice='',timer,busy=false,logFilter='全部',selectedRev=0;
function seed(){const p=sample();return {projects:[p],current:p.id,theme:'light',rev:0}}
try{db=JSON.parse(localStorage.getItem(key))||seed()}catch{db=seed();local=false}
const P=()=>db.projects.find(p=>p.id===db.current),tasks=()=>P().tasks,T=id=>tasks().find(t=>t.id===id),D=id=>P().docs.find(d=>d.id===id);
const blockers=t=>t.refs.map(T).filter(x=>x.status!=='done'||(x.gate&&x.approved!==x.version));
const status=t=>t.status==='recheck'?'recheck':t.status==='done'&&t.gate&&!t.approved?'decide':blockers(t).length?'locked':t.status;
const pill=t=>`<span class="status s_${status(t)}">${S[status(t)]}</span>`;
const need=t=>!blockers(t).length&&['decide','recheck','review','wait','ready'].includes(status(t));
function pending(){return tasks().filter(need).sort((a,b)=>['decide','recheck','review','wait','ready'].indexOf(status(a))-['decide','recheck','review','wait','ready'].indexOf(status(b)))}
function down(id){
 const ids=new Set([id]);let changed;
 do{changed=false;tasks().forEach(t=>{if(!ids.has(t.id)&&t.refs.some(r=>ids.has(r))){ids.add(t.id);changed=true}})}while(changed);return tasks().filter(t=>t.id!==id&&ids.has(t.id));
}
function impacted(docId){const ts=tasks().filter(t=>t.docs.includes(docId));return Array.from(new Set(ts.flatMap(t=>[t,...down(t.id)])))}
function event(t,name,text,next=''){P().logs.unshift({id:t?.id||'',actor:t?.owner||'我',v:t?.version||0,time:now(),name,text,next})}
function mark(list,reason){
 for(const t of list){
 if(t.status!=='recheck'){t.previous=t.status;t.status='recheck'}
 if(!t.reasons.includes(reason))t.reasons.push(reason);
 if(t.approved){t.approved=0;if(t.w==='W5.1')P().direction=''}
 }
}
function addDraft(t,text,by){
 t.version++;t.drafts.unshift({v:t.version,text,by,time:now(),evidence:evidence(t)});t.approved=0;t.status='review';t.checked='';t.reasons=[];
 mark(down(t.id).filter(x=>x.version||x.auth),t.title+' 已更新为 v'+t.version);event(t,'保存草稿',by+' · '+cut(text),'核对依据后完成交接。')
}
function toast(s){let x=$('toast');($('dialog').open?$('dialog'):document.body).appendChild(x);x.hidden=false;x.textContent=s;clearTimeout(timer);timer=setTimeout(()=>{x.hidden=true},3100)}
function persist(){
 if(local){try{db.rev++;localStorage.setItem(key,JSON.stringify(db))}catch{local=false}}
}
function stale(){if(!local)return false;try{const saved=JSON.parse(localStorage.getItem(key));return !!saved&&saved.rev!==db.rev}catch{return false}}

