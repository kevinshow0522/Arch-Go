
let popupType='',draftSource='',savedUI={},newForm={},pendingData=null;
const dialog=$('dialog');
function open(title,html,size='',back='',id=''){
 popupType=size;dialog.className=size;
 $('dialogInner').innerHTML=`<div class="sticky"><div class="flex">${back?`<button class="iconbtn" aria-label="返回" ${act(back,id)}>${ic('back')}</button>`:''}<h2 id="dialogTitle">${E(title)}</h2></div>${tool('关闭','close','x')}</div><div class="dialogBody">${html}<div class="err" id="error" role="alert"></div></div>`;
 if(!dialog.open)dialog.showModal();
 dialog.scrollTop=0;
}
const checkrow=(field,id,label,checked=false)=>`<label class="pick"><input type="checkbox" name="${field}" value="${E(id)}" ${checked?'checked':''}>${E(label)}</label>`;
const picks=(field,items)=>items.length?`<div class="picks">${items.map(([id,l,ck])=>checkrow(field,id,l,ck)).join('')}</div>`:'<div class="note">暂无可选项</div>';
const incoming=t=>t.refs.length?`<div class="rows" style="padding:0">${t.refs.map(T).map(q=>`<button class="item" ${act('task',q.id)}>${code(q.w)}<b class="flex1 cut">${E(q.title)}</b>${pill(q)}${ic('right','chev')}</button>`).join('')}</div>`:'<small>没有前置工作包</small>';
function affected(list){
 return list.length?`<div class="quote">${list.map(q=>`<div class="row" style="padding:6px 0">${code(q.w)}<span class="flex1 cut">${E(q.title)}</span>${pill(q)}</div>`).join('')}</div>`:empty('没有其他工作包受影响');
}
function taskPanel(id,revision=0){
 const t=T(id),s=status(t),idv=t.version,v=revision||idv,version=t.drafts.find(x=>x.v===v),blocked=blockers(t),refs=down(id);
 let controls='';
 if(blocked.length)controls=notice('先处理上游的 '+blocked.map(x=>x.w).join('、')+'。仍可查看这份任务和已有草稿。');
 else if(s==='decide')controls=notice('工作包已检查并交接，成果尚待负责人确认。','inset')+actions(btn(t.w==='W5.1'?'选择概念方向':'预览确认影响','decide',id,'branch','main'),btn('退回修改','reject',id,'undo'));
 else if(s==='ready')controls=actions(btn('查看范围并授权','auth',id,'task','main'),btn('重新分派','assign',id,'switch'));
 else if(s==='wait')controls=notice(E(t.reason))+actions(btn('补充依据','supplement',id,'add','main'),btn('交接给其他人','assign',id,'switch'));
 else if(s==='work'||s==='review')controls=actions(btn('起草与修订','draft',id,'edit',s==='work'?'main':''),idv&&t.returned!==idv?btn('检查与交接','verify',id,'check','main'):'',btn('等待资料','wait',id),btn('变更执行者','assign',id,'switch','flat'));
 else if(s==='done')controls=actions(t.approved?btn('预览撤回影响','revoke',id,'undo'):btn('修订成果','reject',id,'edit'),btn('查看交接','tasklog',id,'history'),t.approved?btn('导出确认版','delivery',id,'export','main'):'');
 else if(s==='recheck')controls=notice(t.reasons.map(E).join('；').replaceAll('；','。'))+actions(btn('复核变更','resolve',id,'check','main'));
 const artpair=P().example&&t.w==='W5.1'?`<div class="half options space">${['A','B'].map(k=>`<div class="option ${t.choice===k?'on':''}"><div class="miniart">${art(k)}</div><b>${k}　${choices[k][0]}</b></div>`).join('')}</div>`:'';
 const picked=t.choice&&t.approved?tag('推演方向 '+t.choice,'hot'):'';
 const history=t.drafts.length?`<h3 class="row">成果版本 ${tag(idv+' 版')}</h3>${chips(t.drafts.map(a=>[a.v,'v'+a.v+(t.approved===a.v?' 已确认':a.v===idv?' 当前':'')]),v,'revision')}<div class="quote smgap"><div class="row note"><b>${E(version.by)}</b><span>${E(version.time)}</span></div><p class="pre smgap">${E(version.text)}</p>${version.evidence?`<div class="desc">采用依据　${E(version.evidence)}</div>`:''}</div>`:'';
 selectedRev=id;
 open(t.w+'　工作包详情',`<div class="flex wrap">${pill(t)}${t.product&&t.product!=='Project'?tag('KI '+t.product+' · '+t.feature,'blue'):''}${t.status==='done'?tag('已检查交接','good'):''}${picked}</div><h2 class="smgap">${E(t.title)}</h2><p class="space pre">${E(t.goal)}</p><div class="flex wrap space">${who(t.owner)}<span class="divider"></span><small>${stages[stg(t.w)]}</small><span class="divider"></span><small>${t.auth?'已授权':'未授权'}</small>${t.gate?tag('确认点'):''}</div>
 ${actions(btn('在工作台打开','openDesk',id,'edit','sm'))}${controls}${artpair}${history}
 ${t.checked?`<details class="space"><summary>查看检查依据</summary><p class="pre smgap">${E(t.checked)}</p></details>`:''}
 <h3>上游工作包　${t.refs.length}</h3>${incoming(t)}
 <h3>引用资料　${t.docs.length}</h3>${t.docs.length?t.docs.map(d=>docrow(D(d))).join(''):'<small>尚未直接引用资料</small>'}
 <details class="space"><summary>关联下游　${refs.length}</summary>${affected(refs)}</details>
 <div class="sep row">${link('本包交接记录','tasklog',id)}${link('返回工作包列表','tab',1)}</div>`);
}
function decide(id,k=''){
 const t=T(id),a=P().example&&t.w==='W5.1',refs=tasks().filter(x=>x.refs.includes(id)),formal=t.w==='W5.5';choice=k;
 const option=a?`<div class="half options space">${Object.entries(choices).map(([key,[name,d]])=>`<button class="option ${k===key?'on':''}" ${act('choose',key)} aria-pressed="${k===key}"><div class="miniart">${art(key)}</div><div class="row"><b>${key}　${name}</b><span class="circle">${k===key?ic('check'):''}</span></div><p class="smgap">${d}</p></button>`).join('')}</div>`:'';
 dialogState=id;
 open(a?'选择概念方向':'确认成果',`<div class="row wrap">${code(t.w)}<b class="flex1">${E(t.title)}</b>${tag('v'+t.version+' · 已检查','good')}</div>
 <p class="space pre">${E(draft(t).text)}</p>${option}
 ${t.w==='W5.1'?notice('05.1 仅选定后续推演方向。主线卡暂不升版，待 05.9 方案定向后再更新。','inset'):formal?notice('确认 05.9 将采用本版定向结论，并更新设计主线卡。'):''}
 <h3>确认影响　${refs.length} 个直接下游</h3>${refs.length?`<div class="quote">${refs.map(q=>`<div class="row wrap">${code(q.w)}<span class="flex1">${E(q.title)}</span><small>${blockers(q).some(z=>z.id!==id)?'仍有其他前置条件':q.status==='ready'?'可申请开工':'继续处理'}</small></div>`).join('')}</div>`:'<p class="note">没有直接关联的下游任务。</p>'}
 ${field('reason','确认意见（可选）','','记录取舍依据或后续要求',2)}
 ${actions(btn('退回修改','reject',id,'undo'),btn(a?'确认方向 '+k:'确认 v'+t.version,'approve',id,'check','main'))}`,(a?'wide':''),'task',id);
}
function docPanel(id){
 const d=D(id),entry=d?.versions.at(-1);
 open(d?'资料详情与修订':'登记一份资料',`<div class="row"><b>${d?'当前版本 v'+d.versions.length:'资料登记'}</b>${tag('本机演练')}</div>
 ${d?`<h2 class="smgap">${E(d.name)}</h2>`:field('docname','资料名称','','如设计任务书')}
 ${field('source','来源与日期',entry?.source,'提供方或原文位置')}
 ${field('text','与本轮工作有关的内容',entry?.text,'登记摘要或待核条件。请勿输入敏感资料。',5,3000)}
 ${d?`<h3>版本记录</h3>${d.versions.map((v,i)=>`<details class="record"><summary>v${i+1}　${E(v.time)}</summary><div class="desc">${E(v.source)}</div><p class="pre">${E(v.text)}</p></details>`).reverse().join('')}`:''}
 ${actions(btn(d?'预览变更影响':'保存资料',d?'docPreview':'docSave',id||'','right','main'))}`,'','docs');
}
function newTask(w='',item=''){
 dialog.dataset.research='no';
 const pkg=wp(w)||packs.find(x=>stg(x.id)===P().stage)||packs[0];
 const p=P(),ref=p.tasks.filter(x=>x.w==='W5.1'&&pkg.id==='W5.2').map(x=>x.id);
 open('新建工作包',`${select('pkg','选择工作包',packs.map(t=>[t.id,t.id+'　'+titleOf(t.id)]),pkg.id)}
 <div class="desc" id="method"></div>
 ${field('name','本次任务名称',item||titleOf(pkg.id),'',0,65)}${field('goal','要解决的问题与预期成果','','说明交付内容、核对要求和本次不做的事项。',3)}
 <div class="half space">${select('owner','执行者',ownerNames.map(n=>[n,n]),'我')}${select('gate','成果确认',[[0,'检查交接后结案'],[1,'作为用户确认点']],0)}</div>
 <h3>上游工作包　<small>可多选</small></h3>${picks('deps',p.tasks.map(x=>[x.id,x.w+'　'+x.title+'　·　'+S[status(x)],ref.includes(x.id)]))}
 <h3>引用的资料</h3>${picks('docs',p.docs.map(x=>[x.id,x.name+'　v'+x.versions.length]))}
 ${actions(btn('创建并分派','createTask','','add','main'))}<p class="desc">分派只记录在当前原型，开工需另行授权。</p>`);
 updatePackage(false);
}
function updatePackage(rename){
 const w=wp(val('pkg')),g=w.chapter_end||w.id==='W5.1';$('gate').disabled=g;$('gate').value=g?'1':'0';
 $('method').textContent='第 '+w.chapter+' 章　/　'+w.items.join('、')+'　·　'+w.stage_note;
 if(rename)$('name').value=titleOf(w.id);
}
function newProject(){
 open('新建项目',`${field('name','项目名称','','输入一个演练项目名称',0,48)}${field('goal','当前目标','','这轮最需要解决什么？',2,150)}
 <div class="half space">${select('depth','服务深度',depths.map((l,i)=>[i,l]),2)}${select('phase','从哪一段开始',stages.map((l,i)=>[i,l]),0)}</div>
 ${field('prior','中途进入时已有的材料（可选）','','记录来源与版本，已有成果先登记为待核资料。',3)}
 ${notice('本次建立独立的原型档案。可从任一阶段开始，不会自行补齐上游结论。','inset')}${actions(btn('建立项目','createProject','','add','main'))}`,'popup','projects');
}
function submitInfo(t,op){
 const id=t.id,p=P(),list=down(id),start=t.status==='ready',v=t.version;
 const specs={
 auth:['开工授权',fact('工作范围',E(t.goal))+fact('执行者',E(t.owner))+fact('资料',t.docs.map(i=>E(D(i).name)+' v'+D(i).versions.length).join('、')||'无直接引用')+fact('上游',t.refs.map(i=>E(T(i).title)+' v'+T(i).version).join('、')||'无')+notice('本次只授权起草、内部检查与交接。不会替你确认成果或对外发送。','inset'),'授权并开工'],
 assign:[start?'重新分派':'交接执行权',select('newowner','新执行者',ownerNames.filter(n=>n!==t.owner).map(n=>[n,n]))+field('notes',start?'分派说明':'已完成的内容与交接原因','','简述本次交接。',2)+field('next','下一步','','接手人接下来要做什么？',2),start?'保存分派':'记录交接'],
 wait:['等待补充资料',field('notes','缺少哪些资料？','','缺项、提供方和影响',3),'登记缺项'],
 supplement:['补充依据',notice(E(t.reason),'inset')+field('src','资料名称与来源','','例如：案例资料补充 · 讨论版')+field('notes','补充内容','','注明能解决的问题及限制。',4),'登记并继续'],
 verify:['检查完成与交接',`<div class="quote pre">${E(draft(t)?.text)}</div>`+field('notes','检查依据','','复核了什么？结论在哪一版？',3)+field('next','交给谁，下一步做什么？','','写明接手人、下一步和待决事项。',3)+notice(t.gate?'检查完成后本包结案，成果进入待确认。':'交接后本包结案。未执行对外发布。','inset'),'完成检查并交接'],
 reject:['退回修订',field('notes','修订原因','','指出需修改的位置与要求。',3)+`<h3>需同步复核的已启动任务</h3>${affected(list.filter(q=>q.auth))}`,'退回并留存原版'],
 revoke:['撤回确认',notice('撤回本次用户确认，保留原成果和确认历史。已启动的下游需重新核对，尚未开工的任务等待上游。')+`<h3>受影响的工作包　${list.length}</h3>${affected(list)}`+field('notes','撤回理由','','说明需要回到哪一步。',2),'撤回 v'+v+' 确认'],
 resolve:['复核上游变更',notice(t.reasons.map(E).join('。'))+`<h3>当前依据</h3>${incoming(t)}${t.docs.map(d=>docrow(D(d))).join('')}`+field('notes','处理说明','','说明哪些内容受影响，如何处理。',3)+notice('核对后仍保留旧版。已起草的工作包需重新提交检查，其他任务恢复到原步骤。','inset'),'记录复核并继续'],
 delivery:['导出确认版',notice('仅下载本地文本副本。导出不会代替对外发布或正式交付。','inset')+fact('确认版本','v'+v)+fact('范围','本次选中的一份成果')+`<div class="quote pre">${E(draft(t)?.text)}</div>`,'下载确认版']
 };
 const [heading,body,cta]=specs[op];
 open(heading,`<div class="flex bspace">${code(t.w)}<b class="flex1">${E(t.title)}</b>${pill(t)}</div>${body}${actions(btn(cta,'do-'+op,id,'check','main'),btn('返回','task',id))}`,'','task',id);
}
function drafting(t){
 open('起草与修订',`<div class="row">${code(t.w)}<b class="flex1">${E(t.title)}</b>${who(t.owner)}</div><p class="space">${E(t.goal)}</p>
 ${select('model','候选稿模型（仅演练）',models.map(x=>[x,x]),t.model)}
 <p class="desc">选模型只影响下一份候选稿，执行者保持不变。原型使用本地模板，不向模型发送数据。</p>
 ${actions(btn('生成示例候选稿','exampleDraft',t.id,'ai'),btn('手动编辑','draftFocus',t.id,'edit','flat'))}
 ${field('drafttext','成果草稿',draft(t)?.text||'','填写草案内容、依据、推断和待核事项。',8,6000)}
 <p class="desc" id="origin">当前为手动修订。另存 v${t.version+1}，旧稿保留。</p>
 ${actions(btn('保存草稿 v'+(t.version+1),'saveDraft',t.id,'save','main'),btn('返回','task',t.id))}`,'','task',t.id);
 draftSource='';
}

