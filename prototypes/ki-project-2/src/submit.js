
function evidence(t){return [...t.docs.map(id=>D(id).name+' v'+D(id).versions.length),...t.refs.map(id=>T(id).w+' v'+T(id).version+(T(id).choice?' · '+T(id).choice:''))].join('，')}
function submit(t,op){
 const p=P(),id=t.id,n=val('notes'),next=val('next');
 if(!['auth','delivery'].includes(op)&&!n)return warn('请填写本次操作说明。');
 if(['verify','assign'].includes(op)&&!next)return warn('请填写下一步和接手安排。');
 if(blockers(t).length)return warn('请先处理上游工作包。');
 let msg='';
 switch(op){
 case 'auth':
 t.auth=true;t.status=t.reason?'wait':'work';msg='已授权开工';event(t,'开工授权',t.goal+'　'+evidence(t),'准备草稿');break;
 case 'delivery':
 if(t.approved!==t.version||!t.version)return warn('仅限已确认版本。');
 logExport(t);event(t,'导出本地副本','确认版 v'+t.version+'，没有对外发送。');msg='已导出本地副本';break;
 case 'assign':{
 const a=t.owner;t.owner=val('newowner');msg='已分派给'+t.owner;event(t,'执行交接',a+' → '+t.owner+'　'+n,next);if(t.auth){t.auth=false;t.status='ready';}break}
 case 'verify':
 if(!t.version||!editable(t)||isDirty(t)||t.returned===t.version)return warn('请先授权、保存最新修改并核对上游，再交接。');
 t.checked=n;t.status='done';event(t,'检查与交接',n+'　'+evidence(t),next);msg=t.gate?'已完成检查，等待用户确认':'已结案并保存交接';break;
 case 'resolve':
 t.status=t.version?'review':(t.previous==='wait'?'wait':t.auth?'work':'ready');t.checked='';t.reasons=[];event(t,'变更复核',n,t.version?'请重新检查并交接。':'按当前依据继续。');msg='已记录变更处理结果';break;
 case 'wait':
 t.status='wait';t.reason=n;event(t,'缺项交接',n,'补充资料后继续。');msg='已登记资料缺项';break;
 case 'supplement':{
 const name=val('src');if(!name)return warn('请填写资料名称和来源。');
 const doc={id:uid(),name,versions:[{time:now(),source:name,text:n}]};p.docs.push(doc);t.docs.push(doc.id);t.status='work';t.reason='';msg='已补充资料';event(t,'补充资料',name,'继续工作');break}
 case 'reject':case 'revoke':{
 const revoke=op==='revoke';
 t.approved=0;if(t.w==='W5.1'){p.direction='';t.choice=''}
 if(!revoke){t.status='work';t.checked='';t.returned=t.version}
 msg=revoke?'已撤回确认':'已退回修改';
 mark(down(id).filter(q=>q.auth),t.title+msg);event(t,revoke?'撤回确认':'退回修改',n,revoke?'等待重新确认。':'请提交修订版。');break}
 }
 done(msg,id)
}
document.addEventListener('click',e=>{
 const b=e.target.closest('button[data-op]');if(!b)return;
 const {op,id=''}=b.dataset;
 if(op==='reload')return location.reload();
 handle(op,id);
});
document.addEventListener('change',e=>{
 if(e.target.id==='pkg')updatePackage(true);
 if(e.target.id==='stagefilter'){stage=Number(e.target.value);render()}
 if(e.target.id==='model'&&draftSource){$('origin').textContent='切换模型后可重新生成预览。原稿未改变。'}
});
document.addEventListener('input',e=>{if(e.target.id==='find')search();if(e.target.id==='drafttext'&&draftSource){$('origin').textContent='已手动编辑 '+draftSource+' 的模板预览。'}});
document.addEventListener('keydown',e=>{if(!dialog.open&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();handle('search','')}});
dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const b=dialog.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)close()});
dialog.addEventListener('close',()=>{if(!dialog.open){document.body.appendChild($('toast'));$('dialogInner').innerHTML=''}});
hero=P().direction==='B'?'B':'A';

