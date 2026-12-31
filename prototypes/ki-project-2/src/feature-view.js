
const getPage=()=>product==='Project'?tabs[tab][1]:activeFeature()[1];
function areaTasks(related,heading,cta=false){
 return `<section class="card">${head(heading,related.length,cta?btn('新建工作包','areaNew','','add','sm'):'')}${related.length?`<div class="rows">${related.map(trow).join('')}</div>`:empty(heading==='校审队列'?'目前没有待检查或待复核的草稿。':heading==='变更复核'?'暂无受变更影响的工作包。':heading==='资料缺口'?'当前没有等待资料的工作包。':'当前项目还没有这类工作包。',cta?link('创建第一项任务','areaNew'):'')}</section>`
}
function relatedDocs(p){
 return `<section class="card">${head('可引用资料',p.docs.length,link('管理资料','docs'))}${p.docs.length?`<div class="rows">${p.docs.slice(0,6).map(docrow).join('')}</div>`:empty('还没有登记资料',btn('新增资料','doc','','add','sm'))}</section>`
}
function areaView(){
 const [group,name,icon,w,description,items,out]=activeFeature(),p=P(),rows=areaRows();
 const work=btn('新建工作包','areaNew','','add','main');
 const banner=()=>pt(name,description,work);
 const checkedItems=p.featureChecks?.[product+':'+name]||[];
 const toCheck=items.split('|');
 const points=`<section class="card">${head('本轮核对',checkedItems.length+' / '+toCheck.length)}<div class="rows featureCheck">${toCheck.map((v,i)=>`<label class="pick item"><input type="checkbox" data-index="${i}" class="groupCheck" ${checkedItems.includes(i)?'checked':''}><span>${v}</span></label>`).join('')}</div></section>`;
 const rn=`<div class="flow">${points}${relatedDocs(p)}</div>`;
 const lay=(a,b=rn)=>`<div class="cols productCols"><div class="flow">${a}</div>${b}</div>`;
 const target=`<section class="card pad moduleBrief"><div class="row"><div class="flex"><span class="featureGlyph">${glyph(icon)}</span><div><div class="label">本轮成果</div><h2>${out}</h2></div></div>${code(w)}</div><div class="mission"><b>参考工作包</b><span>${titleOf(w)}</span></div>${product==='Urban'?`<div class="actions">${btn('发起研究任务','areaResearch','','search')}${btn('查看更新项目库','feature',7,'folder','flat')}</div>`:''}</section>`;
 const panel=areaTasks(rows,'相关工作包',name==='资金测算'||name==='概念方向'&&rows.some(t=>status(t)==='decide'));
 if(name==='概念方向'&&p.example){
   const first=rows.find(t=>t.id==='i')||rows[0];
   return pt(name,description,first&&status(first)==='decide'?btn('选择概念方向','decide',first.id,'branch','main'):work)+`<section class="card pad"><div class="half">${Object.entries(choices).map(([k,[n,d]])=>`<button class="option ${p.direction===k?'on':''}" ${act('areaOption',k)}><div class="miniart">${art(k)}</div><div class="row"><b>${k}　${n}</b>${p.direction===k?tag('当前方向','hot'):linkText(status(first)==='decide'?'比较方向':'查看记录')}</div><p>${d}</p></button>`).join('')}</div></section><div class="space">${panel}</div>`;
 }
 if(name==='确认版预览')return gallery().replace('成果展示','确认版预览');
 if(name==='归档清单')return pt(name,description,btn('导出交接单','export','','export','main'))+lay(areaTasks(tasks().filter(t=>t.approved&&status(t)==='done'),'当前确认版',false)+areaTasks(pending(),'交付前待处理',false));
 if(name==='指标核对')return pt(name,description,work)+lay(`<section class="card">${head('控制指标　v'+p.metricV,'',link('查看主线与指标','tab',3))}<div class="pad">${p.metrics.map(([l,v,u])=>fact(E(l),`<b>${E(v)} ${E(u)}</b>`)).join('')||empty('暂无已录入的控制值')}</div></section>`+panel);
 if(name==='复查记录')return pt(name,description)+`<section class="card pad">${events(p.logs.filter(l=>/复核|退回|检查|撤回/.test(l.name)))}</section>`;
 if(['校审队列','变更复核','资料缺口'].includes(name)){
  const isreview=product==='Review';
  return pt(name,description,isreview?btn('新建校核任务','areaNew','','add','main'):btn('登记资料','doc','','add','main'))+lay(areaTasks(rows,name,false),`<div class="flow">${isreview?`<div class="card">${head('最近检查')}${events(p.logs.filter(l=>/复核|退回|检查|撤回/.test(l.name)).slice(0,4))}</div>`:relatedDocs(p)}</div>`);
 }
 if(name==='证据索引')return pt(name,description,btn('新增资料','doc','','add','main'))+`<div class="gallery">${p.docs.map(d=>`<article class="card pad"><div class="row">${tag('v'+d.versions.length)}<small>${impacted(d.id).length} 个关联工作包</small></div><h3 class="space">${E(d.name)}</h3><p class="space pre">${E(cut(d.versions.at(-1).text,120))}</p><div class="row space"><small class="cut">${E(d.versions.at(-1).source)}</small>${link('查看原记录','doc',d.id)}</div></article>`).join('')||empty('暂无依据')}</div>`;
 if(name==='更新项目库')return banner()+areaTasks(rows,'更新任务',false);
 if(name==='资金测算'){
   const fields=['本轮支出','已落实资金','意向资金'];
   return pt(name,description)+lay(`<section class="card pad"><div class="row"><h2>资金缺口试算</h2>${tag('万元')}</div><div class="grid3 space">${fields.map((n,i)=>field('fund'+i,n,p.funds?.[i]??'','待补',0,18)).join('')}</div><div class="inset space"><div class="row"><b>本轮尚缺</b><span id="fundGap" class="focus">${gapResult(p.funds||[])}</span></div><p class="desc">意向资金单列。未填金额按待补处理，试算值不写入正式指标。</p></div>${actions(btn('保存试算','saveFunds','','save'))}</section>${panel}`)
 }
 return banner()+lay(target+panel);
}
function gapResult(values){
 if(values.some(v=>v&&!/^\d{1,9}(\.\d{1,2})?$/.test(v)))return '请输入非负金额，最多两位小数';
 if(!values[0]||!values[1])return '待补支出与落实额';
 return (Math.max(0,Math.round(+values[0]*100)-Math.round(+values[1]*100))/100).toLocaleString('zh-CN',{maximumFractionDigits:2})+' 万元';
}
function linkText(s){return `<span class="link">${s}${ic('right')}</span>`}
function openAreaTask(research=false){
 const [,name,,pkg,goal,,out]=activeFeature();
 newTask(research?'W1.1':pkg,(research?'研究依据 · ':'')+out);
 $('goal').value=(research?'为「'+name+'」整理依据、来源与缺项。':'')+goal;
 $('dialogTitle').textContent='KI '+product+' · '+(research?'委托 Research':'新建工作包');
 $('dialog').dataset.research=research?'yes':'no';
}
document.addEventListener('change',e=>{
 if(!e.target.classList.contains('groupCheck'))return;
 if(stale()){e.target.checked=!e.target.checked;return toast('其他窗口已更新，请刷新。')}
 const p=P();p.featureChecks??={};
 p.featureChecks[product+':'+getPage()]=Array.from(document.querySelectorAll('.groupCheck:checked'),n=>Number(n.dataset.index));
 persist();$('content').innerHTML=areaView();
});
document.addEventListener('input',e=>{if(/^fund[0-2]$/.test(e.target.id))$('fundGap').textContent=gapResult([0,1,2].map(i=>val('fund'+i)))});

