// 生成样稿：node desktop/design/src/build.mjs。结果是 desktop/design/index.html，用浏览器打开就能点。
// 字体不进仓库：装了 @luzixu/mi-sans 和 @fontsource-variable/inter 的目录用 FONTS=… 指给它，会原样复制到 fonts/；没有就用系统字体。
import fs from 'node:fs';import path from 'node:path';import zlib from 'node:zlib';import {pages,DIR} from './pages.mjs';import {ic} from './icons.mjs';import {BOARDS} from './boards.mjs';
const here=import.meta.dirname,out=process.env.OUT??path.join(here,'..');
// 细颗粒：128 像素见方的噪点，黑白两色，很淡
const grain=()=>{const n=128;let s=20270101;const r=()=>{s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};const raw=Buffer.alloc(n*(n*2+1));for(let y=0;y<n;y++)for(let x=0;x<n;x++){const v=r()+r()-1,o=y*(n*2+1)+1+x*2;raw[o]=v>0?255:0;raw[o+1]=Math.round(Math.abs(v)*(v>0?13:6))}
 const crc=b=>{let c=~0;for(const x of b){c^=x;for(let k=0;k<8;k++)c=c>>>1^(c&1?0xedb88320:0)}return ~c>>>0};const ch=(t,d)=>{const b=Buffer.alloc(12+d.length);b.writeUInt32BE(d.length);b.write(t,4);d.copy(b,8);b.writeUInt32BE(crc(b.subarray(4,8+d.length)),8+d.length);return b};
 const h=Buffer.alloc(13);h.writeUInt32BE(n);h.writeUInt32BE(n,4);h[8]=8;h[9]=4;return 'data:image/png;base64,'+Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),ch('IHDR',h),ch('IDAT',zlib.deflateSync(raw,{level:9})),ch('IEND',Buffer.alloc(0))]).toString('base64')};
const rail=`<nav class="rail" aria-label="板块"><div class="slab"><div class="lg">${ic('logo',24,1.8)}</div><div class="ords">${BOARDS.map(l=>l.map(([k,,n,g])=>`<button data-k="${k}" data-go="${g}" aria-label="${n}">${ic(k,23)}</button>`).join('')).join('<i class="gp"></i>')}</div><button class="plus" aria-label="加减板块">${ic('plus',18)}</button></div><div class="slab"><button data-k="gear" data-go="setup" aria-label="设置">${ic('gear',23)}</button></div></nav>`;
const win=`<div class="win" aria-hidden="true">${['min','max','close'].map(k=>`<i>${ic(k,15)}</i>`).join('')}</div>`;
const IC=[['project','项目','屋顶抬一下'],['lib','资料库','抽屉拉一下'],['room','室内','靠背抬一下'],['office','经营管理','提手提一下'],['city','城市','楼一栋栋长起来'],['research','研究','翻一页'],['design','设计','圆规张开画弧'],['show','表达','太阳升起来'],['check','校审','打上勾'],['gear','设置','滑块对调'],['over','总览','方块落位'],['result','成果','写出两行字'],['hist','记录','指针倒转一圈'],['bell','等你处理','铃晃几下'],['again','需要重看','转半圈'],['plus','新建','转四分之一圈'],['search','搜索','左右找一找'],['open','文件夹','掀开一点'],['tower','建筑项目','灯一层层亮'],['map','片区','地图折一下'],['sun','场地日照','光芒转动'],['cases','找案例','抽出一张'],['push','试体量','往上推'],['cube','建模','顶面抬起'],['cad','CAD 图纸','画出两条线'],['ruler','指标和面积','刻度画出来'],['coin','造价','翻个面'],['diagram','分析图','柱子长高'],['book','汇报册','左右翻开'],['talk','甲方沟通','三个点说话'],['lock','有密码','锁扣一下'],['disk','数据','灯闪一下'],['send','发送','飞出去']];
const html=`<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>KI Arch 界面样稿</title>
<meta name="claude:search" content="KI Arch 桌面应用的界面样稿，能点。十个板块：项目、资料、沟通、研究、城市、设计、室内、表达、校审、经营，每个都能单独用，共 ${pages.length} 页。浅色拟物、极简，按钮凸起，选中的压下去，图标碰到时动一次。下面有全部图标的动效和页面目录。项目、数字和文件都是虚构的。">
${process.env.FONTS?'<link rel="stylesheet" href="fonts/inter/opsz.css"><link rel="stylesheet" href="fonts/misans/index.css">':''}
<style>
${fs.readFileSync(path.join(here,'style.css'),'utf8')}
/* 样稿外面的部分 */
:root{--grain:url(${grain()})}
html{color-scheme:light;-webkit-text-size-adjust:100%;text-size-adjust:100%}body{background:var(--base);color:var(--ink);font:400 14px/1.6 "Inter Variable","MiSans VF","PingFang SC","Microsoft YaHei UI",sans-serif;-webkit-font-smoothing:antialiased}
#fit{overflow-x:auto;overflow-y:hidden}#box{overflow:hidden}#app{transform-origin:0 0}#full,#desk{position:absolute;inset:0}[hidden]{display:none!important}
.board{max-width:1320px;margin:0 auto;padding:56px 28px 0}.board h2{font-size:20px;line-height:30px;display:flex;align-items:center;gap:16px}.board>p{color:#5f5c60}
.board .btn{font-size:14px}#icons{display:grid;grid-template-columns:repeat(auto-fill,minmax(132px,1fr));gap:16px;margin-top:20px}#icons button{border-radius:var(--r2);padding:22px 8px 14px;display:flex;flex-direction:column;align-items:center;color:#4b494e;min-width:0;--k:#f8f6f2;transition:box-shadow .14s}#icons button:hover{color:var(--ortx)}#icons button:active{box-shadow:var(--dip)}#icons b{font-size:14px;font-weight:600;margin-top:14px;color:var(--ink)}#icons small{font-size:12px;color:var(--soft)}
#list{display:flex;flex-wrap:wrap;gap:10px 12px;margin-top:18px;padding-bottom:60px}#list a{color:var(--ink);text-decoration:none;padding:7px 14px;border-radius:var(--r3);background:linear-gradient(168deg,#fff,#f3f0eb);box-shadow:var(--key)}#list a.on{color:var(--ortx);font-weight:600;background:var(--well);box-shadow:var(--welld)}
</style></head><body><div class="wrap">
<div id="fit"><div id="box"><div class="app" id="app"><div id="desk">${rail}<div class="shell"><aside></aside><div class="plate">${win}<div class="main"></div><div class="chat" hidden></div></div></div></div><div id="full" hidden></div></div></div></div>
<section class="board"><h2>图标的动效<button class="btn key" id="all">一起动一遍</button></h2><p>碰到或选中时动一次，然后停住。没有一直在晃的东西，只有 GPT 正在做的时候灯会慢慢呼吸。</p><div id="icons">${IC.map(([k,n,d])=>`<button class="key">${ic(k,34,2)}<b>${n}</b><small>${d}</small></button>`).join('')}</div></section>
<section class="board"><h2>全部页面</h2><p>共 ${pages.length} 页，内容都是虚构的。第一版只做项目管理和前期研究的前两章，其余是以后的样子。字体用了 MiSans 和 Inter。</p><div id="list">${pages.map(p=>`<a href="#${p.id}">${p.name}</a>`).join('')}</div></section></div>
<script>
const PAGES=${JSON.stringify(pages).replaceAll('</','<\\/')};
const DIR=${JSON.stringify(DIR)},TICK=${JSON.stringify(ic('tick',16,1.8)).replaceAll('</','<\\/')};
</script><script>
${fs.readFileSync(path.join(here,'app.js'),'utf8')}</script><script>
${fs.readFileSync(path.join(here,'rail.js'),'utf8')}</script></body></html>`;
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'index.html'),html);
if(process.env.FONTS){const f=process.env.FONTS,put=(a,b)=>fs.cpSync(path.join(f,a),path.join(out,'fonts',b),{recursive:true});
 for(const[a,b]of[['luzixu-mi-sans-0.1.2/package/index.css','misans/index.css'],['luzixu-mi-sans-0.1.2/package/files','misans/files'],['luzixu-mi-sans-0.1.2/package/LICENSE','misans/LICENSE.txt'],['fontsource-variable-inter-6.0.2/package/opsz.css','inter/opsz.css'],['fontsource-variable-inter-6.0.2/package/LICENSE','inter/LICENSE.txt']])put(a,b);
 for(const s of['latin','latin-ext'])put(`fontsource-variable-inter-6.0.2/package/files/inter-${s}-opsz-normal.woff2`,`inter/files/inter-${s}-opsz-normal.woff2`)}
console.log(pages.length+' 页',(html.length/1e6).toFixed(2)+' MB');
