// 把 pdf.js 给的一截截文字接成一页。它按字的位置猜空格，字距拉开时会猜错
import type {TextContent, TextItem} from 'pdfjs-dist/types/src/display/api.js';
import {markShifts} from './pdf-shift.ts';

const CJK = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/;
const TIGHT = 0.2; // 空一个半角空格至少是四分之一个字宽，比这还窄的一定是字距

// 每两个字中间都有空格时，返回这些字
function spacedLetters(text: string): string[] | null {
  const chars = [...text];
  return chars.length > 2 && chars.length % 2 === 1 && chars.every((char, index) => (char === ' ') === (index % 2 === 1))
    ? chars.filter((_, index) => index % 2 === 0) : null;
}

// 平均字距，按字高算。数字和字母的宽度是估的
function gapOf(item: TextItem, letters: string[]): number {
  const solid = letters.reduce((sum, char) => sum + (CJK.test(char) ? 1 : 0.55), 0);
  return (item.width / item.height - solid) / (letters.length - 1);
}

// 个个都隔开的一截，是不是拉开了字距。窄的，三个汉字就能断定；宽的可能真打了空格，
// 要有五个汉字，而且不是“是 否 是 是 否”“一 二 三 四 五”这种一格一个字的表格
function isSpread(item: TextItem, letters: string[]): boolean {
  const chinese = letters.filter(char => CJK.test(char)).join('');
  return chinese.length >= (gapOf(item, letters) < TIGHT ? 3 : 5) && !/^[是否有无一二三四五六七八九十]+$/.test(chinese);
}

// 一行里有一截拉开了字距，整行就都是：汉字之间的空格去掉。
// 数字要小心，“1 2 3”可能真是三个数：带小数点的，或者字距窄得不可能是空格的，才接起来。
// 隔得比大半个字还宽的，pdf.js 会分成几截，和表格里的格子分不清，不动
function closeUp(line: TextItem[]): string {
  const letters = line.map(item => spacedLetters(item.str));
  const spread = line.filter((item, index) => letters[index] && isSpread(item, letters[index]));
  if (!spread.length) return line.map(item => item.str).join('');
  const isTight = spread.some(item => gapOf(item, spacedLetters(item.str)!) < TIGHT);
  return line.map((item, index) => {
    const list = letters[index];
    if (!list) return item.str;
    if (isTight && list.some(char => CJK.test(char)) && gapOf(item, list) < TIGHT) return list.join('');
    return list.reduce((text, char) => text + (CJK.test(text.at(-1)!) && CJK.test(char) ? '' : ' ') + char)
      .replace(/\d(?: \d)* \.(?: \d)+/g, number => number.replaceAll(' ', ''));
  }).join('');
}

// isUnsure 是有的数字高低看不准，可能连错了
export function joinItems(all: TextItem[], styles: TextContent['styles']): {text: string; isUnsure: boolean} {
  const {items, isUnsure} = markShifts(all, styles);
  const lines: string[] = [];
  let line: TextItem[] = [];
  for (const item of items) {
    line.push(item);
    if (!item.hasEOL) continue;
    lines.push(closeUp(line));
    line = [];
  }
  return {text: [...lines, closeUp(line)].join('\n').trim(), isUnsure};
}
