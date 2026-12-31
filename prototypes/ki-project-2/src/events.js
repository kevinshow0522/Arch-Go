
function close(){dialog.close();document.body.appendChild($('toast'))}
function done(msg,id='',after){
 persist();close();render();if(id)taskPanel(id);if(after)after();toast(local?msg:msg+'，当前浏览器暂不能持久保存');
}
function switchP(id){
 deskOff();ws.show=true;product='Project';feature=0;db.current=id;hero=P().direction==='B'?'B':'A';stage=-1;filter='all';tab=0;logFilter='全部';window.scrollTo(0,0);done('已打开 '+P().name)
}
function toggleChoice(k){
 choice=k;
 dialog.querySelectorAll('[data-op="choose"]').forEach(b=>{const yes=b.dataset.id===k;b.classList.toggle('on',yes);b.setAttribute('aria-pressed',String(yes));b.querySelector('.circle').innerHTML=yes?ic('check'):''});
 dialog.querySelector('[data-op="approve"]').textContent='确认方向 '+k;
}
function handle(op,id){
 const p=P(),t=T(id),d=D(id),text=val('notes'),reason=val('reason');
 if(op==='close')return close();
 if(stale())return open('当前版本有变更',`${notice('其他窗口保存了新版本，请重新载入，避免覆盖。')}${actions(btn('重新载入','reload','','undo','main'))}`,'popup');
 if(ops.has(op)){try{return objectEvent(op,id)}catch(error){return warn(error.message)}}
 if(studioActions.has(op))return handleStudio(op,id);
 if(['tab','stage','feature'].includes(op))deskOff();
 switch(op){
 case 'feature':feature=Number(id);window.scrollTo(0,0);break;
 case 'areaNew':return openAreaTask();
 case 'areaResearch':return openAreaTask(true);
 case 'saveFunds':{
 const v=[0,1,2].map(i=>val('fund'+i));if(gapResult(v).startsWith('请输入'))return toast(gapResult(v));p.funds=v;return done('已保存到当前项目的试算记录')}
 case 'areaOption':{const item=T('i');if(status(item)==='decide')return decide(item.id,id);return taskPanel(item.id)}
 case 'tab':if(product!=='Project'){keepLocation();product='Project';feature=0;}tab=Number(id);filter='all';stage=-1;logFilter='全部';close();window.scrollTo(0,0);break;
 case 'art':hero=id;break;
 case 'stage':tab=1;stage=Number(id);filter='all';window.scrollTo(0,0);break;
 case 'filter':filter=id;break;
 case 'logfilter':logFilter=id;break;
 case 'theme':db.theme=db.theme==='light'?'dark':'light';persist();if(dialog.open)settings();break;
 case 'task':return taskPanel(id);
 case 'revision':return taskPanel(selectedRev,Number(id));
 case 'pending':return open('等我处理　'+pending().length,requests());
 case 'tasklog':return open(t.title+' · 记录',events(p.logs.filter(l=>l.id===id)),'','task',id);
 case 'search':open('搜索当前项目','<input type="search" id="find" placeholder="标题、工作包编号、执行者或资料名"><div id="results"></div>');search();$('find').focus();return;
 case 'settings':return settings();
 case 'help':return objectEvent('tourOps');

 case 'reset':return open('恢复初始示例？',notice('将清除图书馆示例中的试用修改，保留你新建的项目。')+actions(btn('仅重置示例','doReset','','undo','main'),btn('取消','close')),'popup');
 case 'doReset':{const q=sample();db.projects[db.projects.findIndex(a=>a.example)]=q;return switchP(q.id)}
 case 'projects':return open('我的项目',`<div class="rows">${db.projects.map(q=>`<button class="item" ${act('switch',q.id)}><span class="symbol ${p===q?'hot':'blue'}">${ic('folder')}</span><div class="flex1"><b class="cut">${E(q.name)}</b><small>${q.example?'示例项目':'本地演练'}　·　${stageOf(q)}　·　${q.tasks.length} 个工作包</small></div>${p===q?ic('check'):ic('right')}</button>`).join('')}</div>`+actions(btn('新建项目','newProject','','add','main')),'popup');
 case 'switch':return switchP(id);
 case 'phase':{
 const waiting=tasks().filter(q=>stg(q.w)===p.stage&&status(q)!=='done');
 return open('管理项目阶段',select('service','服务深度',depths.map((x,i)=>[i,x]),p.depth)+select('phasenew','当前工作段',stages.map((x,i)=>[i,'0'+(i+1)+'　'+x]),p.stage)+notice('当前段还有 '+waiting.length+' 项未结案或未确认。切换工作重点不会替你确认成果，也不解除上下游限制。','inset')+field('phasewhy','切换说明','','记录中途进场依据或阶段安排。',2)+actions(btn('确认切换','doPhase','','check','main'),btn('取消','close')),'popup')}
 case 'doPhase':{
 const newStage=Number(val('phasenew')),newDepth=Number(val('service'));
 if(p.stage===newStage&&p.depth===newDepth)return warn('请先选择新的服务深度或工作段。');
 if(!val('phasewhy'))return warn('请说明此次切换的原因。');
 const old=depths[p.depth]+' / '+stages[p.stage];p.stage=newStage;p.depth=newDepth;
 event(null,'阶段变更',old+' → '+depths[p.depth]+' / '+stages[p.stage],val('phasewhy'));return done('已更新工作重点，原任务保留')}
 case 'newProject':return newProject();
 case 'createProject':{
 if(!val('name')||!val('goal'))return warn('请填写项目名称和当前目标。');
 const q=emptyProject(val('name'),val('goal'),Number(val('depth')),Number(val('phase')));
 if(val('prior'))q.docs.push({id:uid(),name:'进场资料',versions:[{time:now(),text:val('prior'),source:'已有材料 · 待核'}]});
 db.projects.push(q);return switchP(q.id)}
 case 'new':return newTask(id);
 case 'topic':{
 const x=chapters.flatMap(a=>a.items).find(q=>q.id===id),w=packs.filter(a=>a.items.includes(id)),all=p.tasks.filter(t=>w.some(q=>q.id===t.w));
 return open(id+'　'+x.title,`<p>${E(x.q)}</p><h3>关联工作包</h3>${all.length?all.map(t=>`<button class="item" ${act('task',t.id)}>${code(t.w)}<b class="flex1">${E(t.title)}</b>${pill(t)}</button>`).join(''):empty('本轮尚未分派')}<h3>新建任务</h3>${w.map(k=>`<button class="item" ${act('new',k.id)}>${code(k.id)}<b class="flex1">${E(titleOf(k.id))}</b>${ic('add')}</button>`).join('')}`)}
 case 'createTask':{
 if(!val('name')||!val('goal'))return warn('请填写任务名称、目标和预期成果。');
 const q=createTask(uid(),val('pkg'),val('name'),val('owner'),val('goal'),checked('deps'),checked('docs'));
 q.product=product;q.feature=getPage();if(dialog.dataset.research==='yes'){q.delegate='Research';q.delegateView='研究问题'}
 q.gate=q.gate||val('gate')==='1';p.tasks.unshift(q);event(q,'创建与分派',q.goal,'等待授权');filter='all';stage=-1;return done('已分派给'+q.owner,q.id)}
 case 'docs':return open('项目资料',`<p>每次修订保留原版，并在保存前预览影响。</p><div class="rows space">${p.docs.map(docrow).join('')||empty('尚未登记资料')}</div>${actions(btn('新增资料','doc','','add','main'))}`);
 case 'doc':return docPanel(id);
 case 'docPreview':
 case 'docSave':{
 const entry={text:val('text'),source:val('source'),time:now()};
 if(!entry.source||!entry.text||(!d&&!val('docname')))return warn('名称、来源和内容都需要填写。');
 if(d){if(d.versions.at(-1).text===entry.text&&d.versions.at(-1).source===entry.source)return warn('资料内容未变化。');pendingData={...entry,doc:id,v:d.versions.length};
 const list=impacted(id);return open('资料变更影响',`<b>${E(d.name)}　v${d.versions.length} → v${d.versions.length+1}</b><div class="inset space pre">${E(entry.text)}</div><h3>直接及间接关联　${list.length} 个工作包</h3>${affected(list)}${notice('关联任务转入待复核，未关联的任务继续。已有成果、确认与交接均保留历史。')}${actions(btn('保存新版本','docApply',id,'save','main'),btn('返回编辑','returnEdit',id))}`)}
 const doc={id:uid(),name:val('docname'),versions:[entry]};p.docs.push(doc);event(null,'登记资料',doc.name+' v1');return done('已登记资料','',()=>docPanel(doc.id))}
 case 'returnEdit':docPanel(id);$('source').value=pendingData.source;$('text').value=pendingData.text;return;
 case 'docApply':{
 if(!pendingData||pendingData.doc!==id||pendingData.v!==d.versions.length)return warn('资料版本已变化。');delete pendingData.doc;delete pendingData.v;
 d.versions.push(pendingData);const list=impacted(id);mark(list,d.name+' 更新为 v'+d.versions.length);event(null,'依据变更',d.name+' 更新为 v'+d.versions.length,'复核 '+list.length+' 个关联工作包。');return done('已更新，'+list.length+' 个工作包待复核')}
 case 'main':case 'metricEdit':return mainEdit(op);
 case 'editPreview':return reviewEdit(id);
 case 'editSave':{
 const {affects,reason,change,kind}=pendingData,m=kind==='metricEdit',label=m?'指标表':'主线卡';
 const was=m?p.metrics:p.main;
 if(m){p.metrics=change;p.metricV++;if(p.example)D('d4').versions.push({time:now(),source:reason,text:p.metrics.map(row=>row.join(' ')).join('\n')})}else{p.main=change;p.mainV++}
 mark(affects,label+'修订 · '+reason);event(null,label+'变更',reason+'\n旧版　'+was.map(row=>Array.isArray(row)?row.join(' '):row).join(' / ')+'\n新版　'+change.map(row=>Array.isArray(row)?row.join(' '):row).join(' / '),'复核 '+affects.length+' 个关联任务。');return done(label+'已更新')}
 case 'export':logExport();return toast('交接单已生成，仅供本地查看');
 case 'decide':return decide(id,hero);
 case 'choose':return toggleChoice(id);
 case 'approve':{
 if(isDirty(t))return warn('暂存内容与确认版本不一致，请先核对。');
 if(status(t)!=='decide')return warn('当前成果尚不具备确认条件。');
 t.approved=t.version;
 if(t.w==='W5.1'){t.choice=p.example?choice:'已选';if(p.example){p.direction=choice;hero=choice}}
 if(t.w==='W5.5'){p.main[7]=draft(t).text;p.mainV++;p.direction=''}
 const note=(t.choice?'选定 '+t.choice+'　':'')+(reason||'采纳当前成果版本。');event(t,'成果确认',note,'已记录用户选择，未发布。');
 const next=tasks().find(a=>a.refs.includes(id)&&status(a)==='ready');
 return done('已确认 v'+t.version+(t.choice?' · '+t.choice:''),'',next?()=>open('已确认本版成果',`<div class="soft">${E(note)}</div><h3>可进入下一步</h3>${trow(next)}${actions(btn('查看下一工作包','task',next.id,'arr','main'),btn('返回工作台','close'))}`,'popup'):null)}
 case 'assign':case 'verify':case 'reject':case 'revoke':case 'resolve':case 'wait':case 'supplement':case 'delivery':case 'auth':return submitInfo(t,op);
 case 'draft':if(isDirty(t))return gotoDesk(id);return drafting(t);
 case 'draftFocus':$('drafttext').focus();return;
 case 'exampleDraft':{
 draftSource=val('model');const base=t.w==='W5.2'&&p.direction?choices[p.direction].join('。'):t.goal;
 $('drafttext').value=`【演练草稿】${t.title}\n\n工作目标\n${base}\n\n${['Claude','DeepSeek','本地模型'].includes(draftSource)?'复核重点\\n逐项列出范围、资料时点和缺失条件，先核对输入，再比较不同做法。':'建议做法\\n先对齐上游结论和控制条件，再组织备选方案，保留仍需验证的事项。'}\n\n依据\n${evidence(t)||'待补原始依据'}\n\n待核\n请补入核对结果与出处。`.replaceAll('\\n','\n');
 $('origin').textContent='模板预览 · '+draftSource+'，没有发出模型请求。保存后成为新草稿。';return}
 case 'saveDraft':{
 if(!editable(t)||isDirty(t))return warn('有尚未保存的内容，或当前不可修改。请回工作台核对。');
 const value=val('drafttext');if(!value||value===draft(t)?.text)return warn('请填写新内容或修改原稿。');
 addDraft(t,value,draftSource?draftSource+' 模板演练':'人工编辑');return done('草稿已保存，仍需检查',id)}
 default: if(op.startsWith('do-'))return submit(t,op.slice(3));return;
 }
 render()
}

