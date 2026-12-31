
function mainEdit(kind){
 const p=P(),m=kind==='metricEdit',titles=['机会与范围','设计任务','场地启示','案例借鉴','设计思路','核心矛盾','回应策略','选定方向','范围限制','指标复核','待核事项'];
 const a=m?[...p.metrics.map((r,i)=>{const obj=objectData('metric',String(i));return obj.changed&&!obj.obsolete?[r[0],obj.value,r[2]]:r}),['','','']].map(([l,n,u],i)=>`<div class="row smgap"><input aria-label="指标名称" id="ml${i}" value="${E(l)}" placeholder="名称"><input aria-label="指标值" id="mn${i}" value="${E(n)}" placeholder="数值"><input aria-label="单位" id="mu${i}" value="${E(u)}" placeholder="单位" style="max-width:75px"></div>`).join(''):titles.map((a,i)=>field('line'+i,a,p.main[i]||'','留空表示尚未形成结论',2)).join('');
 open(m?'修订项目指标':'修订设计主线',`<p>${m?'本表已带入本轮暂存值，核对各行和单位后再提交。空白行可新增一项。':'修订原有结论时注明原因，未确认的栏目可以留空。'}</p>${a}${field('reason','修订依据','','填写变更来源和理由。',2)}<h3>受影响的直接任务</h3><p class="note bspace">可调整范围。下游引用会一并预览。</p>${picks('affected',p.tasks.map(t=>[t.id,t.w+'　'+t.title,m?t.docs.includes('d4'):t.w==='W5.1']))}${actions(btn('预览影响','editPreview',kind,'eye','main'))}`,'');
}
const checked=name=>Array.from(document.querySelectorAll('dialog input[name="'+name+'"]:checked')).map(e=>e.value);
function warn(text){const el=$('error');if(el&&dialog.open){el.textContent=text;el.scrollIntoView({block:'nearest'})}else toast(text)}
function reviewEdit(kind){
 const p=P(),m=kind==='metricEdit';
 const change=m?[...p.metrics,[]].map((x,i)=>[val('ml'+i),val('mn'+i),val('mu'+i)]).filter(x=>x.some(Boolean)):Array.from({length:11},(_,i)=>val('line'+i));
 if(m&&(!change.length||change.some(row=>row.some(a=>!a))))return warn('请补全数值和单位，至少保留一行。');
 if(!m&&!change.some(Boolean))return warn('至少保留一项判断。');
 const old=m?p.metrics:p.main;if(m?JSON.stringify(old)===JSON.stringify(change):change.every((v,i)=>v===(old[i]||'')))return warn('请先修改一项内容。');
 if(!val('reason'))return warn('请填写修订依据。');
 const affects=[...new Set(checked('affected').flatMap(id=>[T(id),...down(id)]))];
 if(m&&p.example&&D('d4'))for(const q of impacted('d4'))if(!affects.includes(q))affects.push(q);
 pendingData={kind,change,affects,reason:val('reason')};
 const detail=change.map((x,i)=>JSON.stringify(x)!==JSON.stringify(old[i]||'')?`${m?(old[i]||[]).join(' '):old[i]||'空白'} → ${m?x.join(' '):x||'留空'}`:'').filter(Boolean).join('\n');
 open('确认修订范围',`<p class="pre">${E(detail||'调整控制项')}</p><h3>将触发复核或更新依据　${affects.length} 项</h3>${affected(affects)}${notice('保留旧版与交接记录，已启动的受影响工作包需要重新核对。')}${actions(btn('确认修订','editSave',kind,'check','main'),btn('取消','close'))}`);
}
function logExport(t=null){
 const p=P(),content=t?[p.name,t.w+'　'+t.title+'　v'+t.version,'已确认　'+(t.choice||''),draft(t).text,'检查依据　'+t.checked]:
 [p.name,'KI Project 2.0 · 本地演练交接单',p.goal,'当前阶段　'+stageOf(p),'','本轮工作包',...tasks().map(t=>[t.w,t.title,t.owner,S[status(t)],'成果 v'+t.version,'已采纳 '+(t.approved?'v'+t.approved:'无'),t.refs.length?'引用 '+t.refs.map(r=>T(r).w+' '+T(r).title).join('、'):'',t.docs.map(d=>D(d).name+' v'+D(d).versions.length).join('、')].filter(Boolean).join('　')),'','待处理',...pending().map(t=>t.w+' '+t.title+'　'+(t.reason||S[status(t)])),'','交接与决定',...p.logs.map(l=>[l.time,l.id?T(l.id).w+' '+T(l.id).title:'项目',l.actor,l.name,l.text,l.next].filter(Boolean).join('　'))];
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+content.join('\r\n')],{type:'text/plain;charset=utf-8'}));a.download='KI_Project_'+(t?t.w+'_v'+t.version:'交接单')+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
function search(){
 const q=val('find').toLowerCase();
 const res=tasks().filter(x=>[x.title,x.owner,x.w,x.goal].some(y=>y.toLowerCase().includes(q))),docs=P().docs.filter(x=>x.name.toLowerCase().includes(q));
 $('results').innerHTML=`<div class="space"><small>${res.length} 个工作包 · ${docs.length} 份资料</small></div>${docs.map(docrow).join('')}${res.map(t=>`<button class="item" ${act('task',t.id)}>${code(t.w)}<b class="flex1">${E(t.title)}</b>${pill(t)}</button>`).join('')}`;
}
function settings(){
 open('原型设置',`<div class="row"><b>界面主题</b>${btn(db.theme==='dark'?'浅色模式':'深色模式','theme','',db.theme==='dark'?'sun':'moon','sm')}</div>${notice('演练模式仅在当前浏览器中保存。不会访问正式项目、调用 AI 或向外发送。建议仅录入虚拟资料。','inset')}<h3>重新演练</h3><p>恢复初始示例只会重置图书馆示例，不影响新建的本地演练项目。</p>${actions(btn('恢复初始示例','reset','','undo'),btn('试用说明','help','','right','flat'))}`,'popup')
}

