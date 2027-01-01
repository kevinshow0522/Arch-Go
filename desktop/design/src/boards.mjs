// 板块首页，和“单独做一件事”的三页。十一个板块分四组，每个板块不建项目也能用。
// 一件事写成：图标、名字、一句话、是否还没接入。
export const BOARDS=[
 [['project','项目','项目管理','home'],['lib','资料','资料库','b-lib']],
 [['talk','沟通','甲方沟通','b-talk'],['bid','投标','投标竞赛','b-bid']],
 [['research','研究','前期研究','b-research'],['city','城市','城市更新','b-city'],['design','设计','建筑设计','b-design'],['show','表达','设计表达','b-show'],['check','校审','设计校审','b-check']],
 [['site','施工','施工配合','b-site'],['office','经营','事务所经营','b-office']]];
const DO={
 lib:['事务所攒下来的东西，都在这里找。',[['cases','案例','按类型、规模、地区找'],['quote','规范和政策','写明现行还是过期'],['cube','材料样本','照片、性能、厂家、用在哪'],['result','做过的成果','从以前的项目里找'],['user','专家方法','大师怎么想、怎么做'],['book','常用模板','任务书、汇报册、函件',1]]],
 talk:['还没立项，或者中途要和甲方谈事。',[['talk','会议纪要','录音文字变成决议和分工'],['bell','会前准备','要问的问题，能让的地方'],['result','需求清单','定了的和没定的分开'],['coin','设计费建议','按阶段、人员和范围算'],['send','往来邮件','看完来信，先写一稿'],['again','范围变更','多做了什么，该加多少',1]]],
 bid:['从读招标文件到交标。',[['search','读招标文件','强制条件、评分、时间'],['quote','应答对照','哪一条还没有回应'],['hist','倒排时间','从交标那天往回排',1],['book','技术标','按评分项排章节',1],['image','展板','按指定尺寸排版',1],['user','资格和业绩','从资料库里挑',1]]],
 research:['设计之前要弄清楚的事。',[['ruler','规划条件','通知书变成一张指标表'],['map','地块核对','面积、重叠和缺项'],['sun','场地日照','太阳路径和影子长度'],['image','踏勘记录','照片配上位置和发现'],['cases','找案例','只借和问题有关的'],['coin','立项测算','投资、收入、差多少'],['result','任务书','目标、规模、每个房间'],['tower','选址比较','几块地放在一起比',1],['diagram','市场对比','周边同类项目怎么样',1]]],
 city:['对象是一个片区，不是一栋楼。',[['scan','城市体检','问题落到图上'],['map','专项规划','目标落到更新单元'],['diagram','片区策划','先做哪些，怎么组合'],['result','实施方案','谁来做，钱和前提'],['coin','资金测算','没到手的钱不算'],['talk','意见答复','意见、依据和怎么改'],['search','快速初判','这一轮能定什么',1],['folder','更新项目库','每个项目走到哪了',1],['quote','申报材料','对着清单看缺什么',1]]],
 design:['从方向到方案。',[['design','概念方向','三个以上，放在一起比'],['push','试体量','退界、限高、容积率'],['cube','建模','做成能改的 SketchUp'],['cad','平面转 CAD','房间表变成 DXF 图'],['over','方案评图','找出站不住的地方'],['image','材料比选','样板、耐久和维护'],['ruler','车位和疏散','数量和宽度够不够',1],['tower','立面比选','同一个角度放着比',1],['result','设计说明','按方案写成文字',1]]],
 show:['把成果说清楚。',[['diagram','分析图','体量、流线、功能'],['book','汇报册','四套版式，能放映能打印'],['cube','模型展示页','甲方自己转着看'],['result','作品集文稿','长短几个版本'],['image','效果图','锁住模型和角度再出',1],['scan','短片','沿着路线走一遍',1]]],
 check:['只指出问题，改不改由你定。',[['ruler','核对面积','图纸和任务书逐项比'],['cad','图纸目录','图号、版次、漏发的'],['talk','批注汇总','PDF 批注变成清单'],['quote','查引用','每个数能不能找到出处'],['book','查规范','适用哪一条，是否现行'],['coin','看造价','口径和漏项'],['sun','碳排放','按工程量和因子算'],['cases','两版对比','新旧图纸差在哪',1],['result','对任务书','方案有没有漏掉要求',1]]],
 site:['方案确认以后，到完工回访。',[['talk','技术答疑','问题编号，写明谁答复'],['image','巡场记录','照片、位置、复查时间'],['check','整改清单','按房间和专业分组打印'],['send','变更和函件','对着合同条款先写一稿'],['cube','材料确认','样品、厂家、谁签的字',1],['cad','看施工图','合作院的图和方案比',1],['user','使用后回访','用的人怎么说']]],
 office:['只有负责人能看，默认不给 GPT 看。',[['hist','工时和盈亏','每个项目花了多少人工'],['coin','合同和收款','到哪个节点，该收多少',1],['user','人员排期','谁有空，谁排满了',1],['folder','业绩库','投标要用的业绩和证明',1],['result','每周小结','各个项目这周的变化',1],['lock','AI 使用规定','哪些资料不能发出去']]]};
// 左边“项目里的”和最近做过的
const IN={talk:[['城南停车楼',3]],bid:[],research:[['城南停车楼','2','research'],['河湾小学扩建','ok']],city:[['老街片区','','urban']],design:[['城南停车楼','1','concept']],show:[['城南停车楼','','visual']],check:[['城南停车楼',4,'review'],['河湾小学扩建','ok']],site:[['北桥办公楼','ok']]};
const PAST={talk:[['会议纪要','滨江展馆，第一次见面','昨天'],['设计费建议','滨江展馆','12 月 28 日']],bid:[['读招标文件','东站广场设计竞赛','12 月 26 日']],research:[['场地日照','河湾小学，冬至和大寒','今天'],['地块核对','滨江三块地','12 月 27 日']],city:[['资金测算','老街片区首期','今天'],['意见答复','老街片区第一次公示','12 月 20 日']],design:[['试体量','滨江展馆，限高 30 米','12 月 29 日'],['平面转 CAD','河湾小学二层','12 月 25 日']],show:[['分析图','北桥办公楼，流线','12 月 21 日'],['作品集文稿','北桥办公楼，三百字','12 月 19 日']],check:[['核对面积','河湾小学平面','今天'],['图纸目录','北桥办公楼，42 张','12 月 22 日']],site:[['巡场记录','北桥办公楼，五层','12 月 23 日'],['整改清单','北桥办公楼，18 条','12 月 23 日']],office:[['工时和盈亏','12 月，5 个项目','今天']],lib:[]};
export function boardPages({add,aside,leaf,head,rows,chip,chev,btn,main1,cho,ic,num,call}){
 const ALL=BOARDS.flat(),find=k=>ALL.find(b=>b[0]===k);
 const side=(k,on,list)=>{const[,,n]=find(k),d=DO[k][1],past=PAST[k],inp=IN[k]??[];return aside({face:k,name:n,sub:k==='lib'?'每个板块都能用':'不用建项目也能做',home:1,on,label:k==='lib'?'最近看过':list?'最近做过':'找以前的',search:k==='lib'?'':'搜做过的',plus:0,find:'b-'+k,
  groups:[[k==='lib'?'分类':'单独做一件事',[['over',k==='lib'?'全部':'能做的事',num(d.length),'b-'+k],...(k==='lib'?[['plus','放进新资料','','']]:[['hist','做过的',num(past.length+4),'']])]],...(inp.length?[['项目里的',inp.map(([p,x,go])=>['tower',p,x==='ok'?`<span style="color:var(--gr)">${ic('tick',16)}</span>`:x?call(x):'',go])]]:[])],
  tree:(list||k==='lib'?past:[]).map(([t,w])=>leaf('result',`${w.split('，')[0]}`,'','t-out')).join('')||(k==='lib'?leaf('cases','河湾小学类似案例','','')+leaf('quote','停车场设计规范','',''):'')})};
 const tile=([i,n,d,off])=>off?`<div class="flat"><i class="chip">${ic(i,20)}</i><div><b>${n}</b><p>${d}</p></div><em>还没接入</em></div>`:`<button class="key" data-go="t-in"><i class="chip key">${ic(i,20)}</i><div><b>${n}</b><p>${d}</p></div></button>`;
 for(const[k,,n]of ALL.slice(1)){const[sub,d]=DO[k],past=PAST[k];
  add('b-'+k,'板块：'+n,k,side(k,k==='lib'?'全部':'能做的事'),head(n,sub)+(k==='lib'?`<div class="field dip big">${ic('search',20)}<span class="soft">写几个字，在所有资料里找</span></div>`:'')+`<div class="tk">${[...d].sort((a,b)=>(a[3]??0)-(b[3]??0)).map(tile).join('')}</div>`+(past.length?`<div class="last"><h2>最近做过</h2>${rows('36px 130px 1fr auto 16px',past.map(([t,w,x])=>[`${chip(d.find(y=>y[1]===t)[0],17)}<b>${t}</b><span>${w}</span><small>${x}</small>${chev}`,'t-out']),{h:54})}</div>`:''))}
 // ---------- 单独做一件事：核对面积 ----------
 const sd=side('check','',1);
 const put=(t,d,i,f,w)=>`<div class="poolx put"><h2>${t}</h2><p>${d}</p><div class="slabx">${chip(i,18)}<div><b>${f}</b><small>${w}</small></div><button aria-label="拿掉">${ic('close',16)}</button></div>${btn(ic('plus',15)+'再放一份',{c:'sm'})}</div>`;
 add('t-in','单独做：放资料','check',sd,head('核对面积','图纸上的面积，和任务书逐项比。')+`<div class="two" style="gap:20px">${put('图纸或面积表','DXF、Excel 都可以。DWG 先另存为 DXF。','cad','河湾小学平面.dxf','3 层，86 个房间')}${put('任务书','Word、PDF、Excel 都可以。','result','河湾小学任务书.docx','第 12 段有房间表')}</div>
<div class="qq"><h2 style="font-size:17px;line-height:26px;margin-bottom:12px">比哪种面积？</h2><div data-group>${cho('使用面积','量到墙的内边，任务书写的是这种',1)}${cho('建筑面积','量到外墙的外边')}</div></div>
<div class="foot">${btn('取消',{go:'b-check'})}${btn('从项目里拿资料')}<span class="r hb"><span class="note">软件自己算，不用 GPT，不联网。</span>${main1('开始核对',{go:'t-out'})}</span></div>`);
 const R=[['多功能厅','300','286.5','少 13.5','一层东侧，少一跨'],['普通教室 203','81','78.6','少 2.4','北墙往里退了'],['二层卫生间','36','39.1','多 3.1','多出一间清洁间'],['值班室','12','没找到','','图上没有这个房间']];
 add('t-out','单独做：看结果','check',sd,head('核对面积','河湾小学平面，86 个房间，82 个对得上，4 个要看。',btn('换一版图纸再比',{go:'t-in'}))+rows('150px 110px 110px 90px 1fr auto',[['<small>房间</small>','<small>任务书</small>','<small>图纸</small>','<small>差</small>','<small>哪里不一样</small>',''],...R.map(([a,b,c,d,e])=>[`<b>${a}</b>`,b,c,`<span style="color:var(--ortx);font-weight:520">${d}</span>`,`<small>${e}</small>`,`<button class="src">看图${ic('right',12)}</button>`])].map(x=>[x.map(y=>`<div>${y}</div>`).join('')]),{h:54,c:'tb'})+`<div style="height:14px"></div>${rows('18px 1fr auto 16px',[[`<span style="color:var(--gr)">${ic('tick',18)}</span><b style="font-weight:400">对得上的 82 个房间</b><small>误差都在百分之二以内</small>${ic('down',16)}`,'t-out']],{h:54})}
<div class="foot"><span class="note">单位是平方米。改完图可以再比一次，旧的结果留着。</span><span class="r hb">${btn('归进项目',{go:'t-join'})}${main1('导出表格',{act:'done:已经导出'})}</span></div>`);
 add('t-join','单独做：归进项目','check',sd,head('归进哪个项目？','归进去以后，和项目里的成果放在一起。')+`<div class="qq" style="margin-top:0"><div data-group>${cho('河湾小学扩建','图纸和任务书里写的都是它',1)}${cho('城南停车楼','建筑项目')}${cho('北桥办公楼','建筑项目')}</div></div>
<div class="poolx jn"><p>${ic('folder',18)}图纸和任务书复制进项目资料，内容一样的不重复放。</p><p>${ic('check',18)}核对结果放进“设计校审”，先算草稿，负责人看过才算数。</p><p>${ic('hist',18)}这里的原样留着，以后还能找到。</p></div>
<div class="foot">${btn('先不归',{go:'t-out'})}<span class="r">${main1('归进去',{act:'done:已经归进 河湾小学扩建'})}</span></div>`);
}
