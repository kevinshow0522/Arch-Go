// 图标。统一画在 24 格上，线宽按显示尺寸折算，任何大小看起来都一样粗。
// 带 class 的部分会动，动法在 style.css 的“图标动效”一节；平时不动。
const L=Array.from({length:8},(_,i)=>{const a=i*Math.PI/4,c=Math.cos(a),s=Math.sin(a),f=n=>n.toFixed(2);return `M${f(12+c*6.7)} ${f(12+s*6.7)}L${f(12+c*8.5)} ${f(12+s*8.5)}`}).join('');
export const ICONS={
 // 板块
 project:'<path class="lift" d="M3.5 11.2 12 4.2l8.500 7"/><path d="M5.700 9.800V18a1.800 1.800 0 0 0 1.800 1.800h9a1.800 1.800 0 0 0 1.800-1.800V9.800"/><path class="grow" d="M10 19.800v-5.300h4v5.300"/>',
 city:'<path class="grow d1" d="M4.500 19.800v-7.300h4.600"/><path class="grow" d="M9.100 19.800V5.200a1 1 0 0 1 1-1h3.800a1 1 0 0 1 1 1v14.600"/><path class="grow d2" d="M14.900 9.700h4.600v10.100"/><path d="M3 19.800h18"/>',
 research:'<path d="M12 7.300C10.300 5.900 7.800 5.300 4 5.300v12.600c3.800 0 6.300.6 8 2 1.700-1.400 4.200-2 8-2V5.300c-3.800 0-6.300.6-8 2z"/><path d="M12 7.300v12.600"/><path class="flip" d="M12 7.300c1.700-1.400 4.200-2 8-2v12.600c-3.800 0-6.300.6-8 2"/>',
 design:'<path class="legl" d="M11.100 6.900 6.300 20"/><path class="legr" d="M12.900 6.900 17.700 20"/><circle cx="12" cy="5" r="1.900"/><path class="draw" pathLength="1" d="M7.700 14.800c2.700 1.500 5.900 1.500 8.600 0"/>',
 show:'<rect x="3.500" y="4.700" width="17" height="14.600" rx="2.200"/><circle class="rise" cx="15.700" cy="9.300" r="1.500"/><path class="draw" pathLength="1" d="m3.900 16.300 4.400-4.300 3.700 3.600 2.500-2.400 5.600 5"/>',
 check:'<path d="M12 3.700 19 6.300v5.400c0 4.300-2.800 7.200-7 8.600-4.200-1.400-7-4.300-7-8.600V6.300z"/><path class="draw" pathLength="1" d="m8.900 11.900 2.200 2.200 4.100-4.300"/>',
 lib:'<rect x="4.500" y="4" width="15" height="16" rx="2.200"/><path d="M4.500 12h15"/><path class="lift" d="M10.300 8h3.400"/><path class="lift d1" d="M10.300 16h3.400"/>',
 bid:'<path d="M6 20.200V4.300"/><path class="fold" d="M6 5.200c2.500-1.300 4.700-1 6.600 0s3.900 1.200 6.100.2v8.300c-2.200 1-4.200.8-6.100-.2s-4.100-1.300-6.600 0"/>',
 site:'<path d="M3.200 17.900h17.600"/><path class="lift" d="M5 17.900v-3a7 7 0 0 1 14 0v3M9.700 12.600V6.800a1.100 1.100 0 0 1 1.100-1.100h2.400a1.100 1.100 0 0 1 1.100 1.100v5.800"/>',
 office:'<path class="lift" d="M8.700 8V6.700A1.700 1.700 0 0 1 10.400 5h3.200a1.700 1.700 0 0 1 1.700 1.700V8"/><rect x="3.700" y="8" width="16.600" height="11.300" rx="2.200"/><path d="M3.700 13h16.600M12 12.100v1.800"/>',
 gear:'<path d="M4 8h16M4 16h16"/><circle class="knob" cx="15.500" cy="8" r="2.500"/><circle class="knob two" cx="8.500" cy="16" r="2.500"/>',
 // 第二栏
 over:'<rect class="pop" x="4" y="4" width="6.700" height="8.700" rx="1.600"/><rect class="pop d1" x="13.300" y="4" width="6.700" height="4.700" rx="1.600"/><rect class="pop d2" x="13.300" y="11.300" width="6.700" height="8.700" rx="1.600"/><rect class="pop d1" x="4" y="15.300" width="6.700" height="4.700" rx="1.600"/>',
 result:'<path d="M6 5.500A1.700 1.700 0 0 1 7.700 3.800h6.100L18 8v10.500a1.700 1.700 0 0 1-1.700 1.700H7.700A1.700 1.700 0 0 1 6 18.500z"/><path d="M13.800 3.800V8H18"/><path class="draw" pathLength="1" d="M9.200 12.300h5.600"/><path class="draw d2" pathLength="1" d="M9.200 15.800h3.400"/>',
 hist:'<g class="back"><path d="M4.300 12a7.700 7.700 0 1 0 2.300-5.500L4.300 8.700"/><path d="M4.300 4.600v4.100h4.100"/></g><path class="hand" d="M12 12V7.800"/><path d="m12 12 2.800 1.700"/>',
 bell:'<g class="swing"><path d="M6.300 16.300c0 0 .4-1.800.4-5.700a5.300 5.300 0 0 1 10.600 0c0 3.900 1.700 5.700 1.700 5.700H5c0 0 .8-.6 1.300-2"/><path class="lag" d="M10.200 19.200c1 .8 2.600.8 3.600 0"/></g>',
 again:'<g class="half"><path d="M19.400 11.300A7.500 7.500 0 0 0 5.900 7.600M4.600 12.700a7.500 7.500 0 0 0 13.500 3.700"/><path d="M5.400 4.100v3.700h3.700M18.600 19.900v-3.700h-3.700"/></g>',
 plus:'<path class="quarter" d="M12 5.500v13M5.500 12h13"/>',
 search:'<g class="look"><circle cx="11" cy="11" r="6.300"/><path d="m19.700 19.700-4.100-4.100"/></g>',
 folder:'<path d="M3.700 7.700A1.700 1.700 0 0 1 5.400 6h3.900l2 2.200h7.300a1.700 1.700 0 0 1 1.700 1.700v6.900a1.700 1.700 0 0 1-1.700 1.700H5.400a1.700 1.700 0 0 1-1.700-1.700z"/>',
 open:'<path d="M3.700 17V7.700A1.700 1.700 0 0 1 5.400 6h3.900l2 2.200h6a1.700 1.700 0 0 1 1.700 1.700v1.200"/><path class="lid" d="M4.100 18.500h13.100a1.700 1.700 0 0 0 1.600-1.100l1.700-5a1 1 0 0 0-.9-1.300H8a1.700 1.700 0 0 0-1.600 1.100L4.100 18.500z"/>',
 tower:'<path d="M6.500 19.800V5.900a1.700 1.700 0 0 1 1.700-1.700h7.600a1.700 1.700 0 0 1 1.700 1.700v13.900M4 19.800h16"/><path class="blink" d="M10 8v.01M14 8v.01"/><path class="blink d2" d="M10 11.700v.01M14 11.700v.01"/><path class="grow" d="M10.500 19.800v-3.900h3v3.900"/>',
 map:'<path class="fold" d="m4 6.700 5.300-2 5.400 2 5.300-2v12.600l-5.300 2-5.400-2-5.300 2zM9.300 4.700v12.600M14.700 6.700v12.600"/>',
 user:'<circle class="lift" cx="12" cy="8.300" r="3.600"/><path d="M5 19.800c.5-3.800 3.200-5.700 7-5.700s6.500 1.900 7 5.700"/>',
 // 单独做的事
 sun:'<circle cx="12" cy="12" r="3.700"/><path class="eighth" d="'+L+'"/>',
 cases:'<path d="M4 8.700v8.600A2.200 2.200 0 0 0 6.200 19.500h10.300"/><rect class="slide" x="7.300" y="4.500" width="12.700" height="11.300" rx="2"/>',
 push:'<path d="m4 15.200 8 4 8-4-8-4z"/><path class="up" d="M12 14.800V4.300M8.900 7.200 12 4.100l3.100 3.100"/>',
 cube:'<path d="M4.700 8v8L12 20.200 19.300 16V8M12 12.200v8"/><path class="lift" d="m4.700 8 7.300 4.200L19.300 8 12 3.800z"/>',
 cad:'<rect x="3.500" y="4.700" width="17" height="14.600" rx="2.200"/><path d="M13.500 19.300v-4.500h7"/><path class="draw" pathLength="1" d="M7 8.500h7.500"/><path class="draw d2" pathLength="1" d="M7 12h4"/>',
 diagram:'<path class="grow" d="M5.500 19.500v-5.300"/><path class="grow d1" d="M12 19.500V9.700"/><path class="grow d2" d="M18.500 19.500V4.700"/><path d="M3.500 19.500h17"/>',
 book:'<path class="pop" d="M4 5.500h7v13H4z"/><path class="pop d1" d="M13 5.500h7v13h-7z"/><path d="M6.300 9h2.400M15.300 9h2.400M15.300 12h2.400"/>',
 ruler:'<path d="m3.900 15.700 11.800-11.800 4.400 4.400L8.300 20.100z"/><path class="draw" pathLength="1" d="m7.600 12 1.700 1.700M10.600 9l1.700 1.700M13.600 6l1.700 1.700"/>',
 quote:'<path d="M5 4.500h11.300A1.700 1.700 0 0 1 18 6.200v13.300H6.700A1.700 1.700 0 0 1 5 17.800z"/><path d="M5 17.300a1.700 1.700 0 0 1 1.700-1.400H18"/><path class="draw" pathLength="1" d="M8.700 8.300h5.600M8.700 11.700h3.500"/>',
 coin:'<g class="spin"><circle cx="12" cy="12" r="8"/><path d="m9 7.800 3 4 3-4M12 11.800v4.700M9.600 12.400h4.800M9.600 14.600h4.800"/></g>',
 // 其他
 talk:'<path d="M4 7.200A2.200 2.200 0 0 1 6.200 5h11.600A2.200 2.200 0 0 1 20 7.200v6.600a2.200 2.200 0 0 1-2.200 2.200h-6.200l-4 3.300V16H6.200A2.200 2.200 0 0 1 4 13.800z"/><path class="blink" d="M8.700 10.500v.01M12 10.500v.01M15.300 10.500v.01"/>',
 lock:'<path class="lift" d="M8.300 10.700V8.200a3.700 3.700 0 0 1 7.400 0v2.500"/><rect x="5.500" y="10.700" width="13" height="9" rx="2.200"/>',
 image:'<rect x="3.500" y="4.700" width="17" height="14.600" rx="2.200"/><path class="draw" pathLength="1" d="m3.900 16.300 4.400-4.300 3.700 3.600 2.500-2.400 5.600 5"/>',
 scan:'<path d="M4 8.200V6.200A2.200 2.200 0 0 1 6.200 4h2M15.800 4h2A2.200 2.200 0 0 1 20 6.200v2M20 15.800v2a2.200 2.200 0 0 1-2.200 2.200h-2M8.200 20h-2A2.200 2.200 0 0 1 4 17.800v-2"/><path class="sweep" d="M6 12h12"/>',
 disk:'<rect x="3.500" y="6" width="17" height="12" rx="2.200"/><path d="M3.500 13.300h17"/><path class="blink" d="M16.700 15.700v.01"/>',
 send:'<path class="fly" d="M20 4.200 10.600 13.600M20 4.200l-5.600 15.600-3.800-6.200-6.200-3.800z"/>',
 newer:'<path d="M5 15.700v2.100A2.200 2.200 0 0 0 7.200 20h9.600a2.200 2.200 0 0 0 2.200-2.200v-2.100"/><path class="up" d="M12 15.300V4.300M8 8.300l4-4 4 4"/>',
 undo:'<path class="nudge" d="M8.500 5.500 4.500 9.500l4 4M5 9.500h8.700a5 5 0 0 1 0 10H9.500"/>',
 pause:'<path d="M9 7v10M15 7v10"/>',
 side:'<rect x="3.500" y="5" width="17" height="14" rx="2.200"/><path class="slide" d="M9.300 5v14"/>',
 up:'<path class="launch" d="M12 18.500V5.800M6.700 11 12 5.700l5.300 5.300"/>',
 down:'<path d="m7.700 10 4.300 4.300 4.300-4.300"/>',left:'<path class="nudge" d="M14 7.700 9.700 12l4.300 4.300"/>',right:'<path d="M10 7.700 14.300 12 10 16.300"/>',
 close:'<path d="m7 7 10 10M17 7 7 17"/>',min:'<path d="M6.500 12h11"/>',max:'<rect x="7" y="7" width="10" height="10" rx="1.300"/>',
 tick:'<path class="draw" pathLength="1" d="m6 12.500 4 4 8-8.700"/>',
 logo:'<path d="M5.500 4v16M5.500 13.500 14 4M9.200 9.600 15 20M19.500 4v16"/>',
};
const clean=s=>s.replace(/(\.\d*?[1-9])0+(?=\D)/g,'$1').replace(/\.0+(?=\D)/g,'');
export const ic=(k,size=20,w)=>{if(!ICONS[k])throw Error('没有这个图标：'+k);const px=w??(size>=30?1.5:size>=18?1.5:1.4);return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" stroke-width="${(px*24/size).toFixed(2)}" aria-hidden="true">${clean(ICONS[k])}</svg>`};
