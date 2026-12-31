
function scopeKey(){return currentT()?'t:'+currentT().id:product+'|'+getPage()}
function chats(){
 const k=scopeKey();return mem().threads[k]??={current:0,list:[{messages:[],model:'GPT',ask:'',refs:[]}]}
}
function thread(){const a=chats();return a.list[a.current]}
const msgAt=i=>thread().messages[i];
function exchange(question){return performRequest(question)}
function renderMsg(m,i){
 const has=m.proposal&&m.mode&&m.mode!=='talk';
 return `<div class="turn"><div class="userMsg">${m.quote?`<div class="refQuote">${E(cut(m.quote,85))}</div>`:''}<div class="pre">${E(m.ask)}</div></div>
 <div class="aiMsg"><div class="modelName">${gi('auto')}${E(m.agent)}<small>${E(workModes[m.mode]?.[0]||"历史")} · 演示</small></div><div class="pre">${E(m.text)}</div>
 ${m.refs.length?`<div class="note refQuote">附带　${E(m.refs.join('、'))}</div>`:''}
 ${has?`<div class="proposal"><b>${m.kind}</b><div class="pre">${E(cut(m.proposal,350))}</div><div class="row wrap">${m.applied?tag('曾采纳至编辑区','good'):`<button class="btn main sm" ${act('chatDiff',i)}>${gi('diff')}对照并采纳</button>`}${iBtn('复制候选稿','copy','chatCopy',i)}</div></div>`:''}
 ${effectReceipt(m,i)}${m.action&&m.mode&&m.mode!=='talk'?btn(m.action,'chatCta',i,'right','sm smgap'):''}</div></div>`
}
function startChat(){return chatIntro()}
function paintChat(bottom=false){
 const a=$('copilot'),t=currentT(),pool=thread();a.hidden=!ws.chat;
 if(!ws.chat)return;
 const last=$('threadBody')?.scrollTop||0;
 const pane=ws.side==='history'?`<div class="chatMenu"><h3>此处的对话</h3>${chats().list.map((c,i)=>`<button class="item ${chats().current===i?'focus':''}" ${act('useThread',i)}>${gi('chat')}<span class="flex1 cut">${E(c.messages[0]?.ask||'新对话')}</span><small>${c.messages.length} 轮</small></button>`).join('')}</div>`:
 ws.side==='refs'?`<div class="chatMenu"><h3>引用项目资料</h3><p class="note bspace">仅本机模拟，引用不改变工作包的正式依据。</p>${P().docs.map(d=>`<button class="item" ${act('attachRef',d.id)}>${gi('attach')}<span class="flex1">${E(d.name)}</span>${pool.refs.includes(d.id)?gi('check'):tag('v'+d.versions.length)}</button>`).join('')||empty('当前暂无可引用资料')}</div>`:
 ws.side==='models'?`<div class="chatMenu"><h3>选择模型</h3><p class="note bspace">切换仅改变本轮演示标识，不会调用服务或切换执行者。</p>${models.map(n=>`<button class="item" ${act('chatModel',n)}>${gi('bot')}<span class="flex1">${E(n)}</span>${n===pool.model?gi('check'):''}</button>`).join('')}</div>`:
 pool.messages.length?pool.messages.map(renderMsg).join(''):startChat();
 a.innerHTML=`<div id="splitHandle" role="separator" tabindex="0" aria-label="调整对话宽度" aria-orientation="vertical"></div><header class="chatTop"><button class="flex modelChooser" ${act('chatMenu','models')}>${E(pool.model)} ${gi('arrowD')}</button>${tag('本地演示','demo')}<div class="flex chatUtils">${iBtn('新对话','plus','chatAdd')}${iBtn('历史对话','threads','chatMenu','history')}${iBtn('收起对话','collapse','chatClose')}</div></header>
 <div class="bindRow"><button class="boundObj" ${act('wsPick')}>${gi(t?'draft':'folder1')}<span class="cut">${E(t?t.w+'　'+t.title:getPage())}</span>${t?`<small>${isDirty(t)?'暂存':'v'+t.version}</small>`:''}${gi('arrowD')}</button></div>
 <div class="threadBody" id="threadBody" aria-live="polite">${ws.side!=='thread'?`<button class="link bspace" ${act('chatMenu','thread')}>${gi('back')}返回对话</button>`:''}${pane}</div>
 <div class="composerArea">${modeBar()}<div id="selectionLine"></div><div class="composer">${pool.refs.length?`<div class="refChips">${pool.refs.map(id=>D(id)?`<button ${act('attachRef',id)}>${E(D(id).name)} ${ic('x')}</button>`:'').join('')}</div>`:''}
 <textarea rows="2" id="ask" maxlength="1800" placeholder="${E(workModes[modeNow()][1])}…" aria-label="输入对话">${E(pool.ask)}</textarea><div class="row"><div class="flex">${iBtn('引用资料','add','chatMenu','refs')}<button class="link" ${act('wsPick')}>${gi('context')} 工作包</button></div><button aria-label="发送" class="sendMsg" ${act('sendMsg')} ${pool.ask.trim()?'':'disabled'}>${gi('send')}</button></div></div><div class="localNotice">本地交互演示 · 不会调用模型或外发</div></div>`;
 showSelection();$('threadBody').scrollTop=bottom?$('threadBody').scrollHeight:last;
}
function showSelection(){
 if(!$('selectionLine'))return;
 const x=chosen(),label=x?(x.caption+' · '+x.name+(x.kind==='metric'?'　'+x.value+' '+x.unit:'')):ws.sel?'选段 · '+ws.sel.text.length+' 字　'+ws.sel.text:'';
 $('selectionLine').innerHTML=label?`<div class="selectQuote row"><span class="cut">${E(label)}</span>${iBtn('取消引用','close','targetClear')}</div>`:'';
}

