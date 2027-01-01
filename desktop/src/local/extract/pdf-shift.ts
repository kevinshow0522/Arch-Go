// 认出 PDF 里的上标和下标。PDF 只记着每截字画在哪里、多大，不说哪个是上标；不认的话 10⁴ 会读成 104
import type {TextContent, TextItem} from 'pdfjs-dist/types/src/display/api.js';
import {between} from './math.ts';
import type {Shift} from './math.ts';

// 都按旁边那截字的字高算
const SMALLER = [0.48, 0.9] as const; // 上标、下标是旁边的一半到九成大；再小的是大数字旁边的说明
const LEVEL = 0.05; // 高低差在这以内算齐平
const RAISED = [0.2, 0.8] as const;
const LOWERED = 0.5; // 最多低这么多
const NEAR = 0.3; // 隔得比这远的，不是挨着的上标

const isWithin = (value: number, [from, to]: readonly [number, number]) => value >= from && value <= to;
const DIGITS = /^[-−+]?\d{1,3}$/;

// 垂直于行的方向量字高，斜体、转过方向的图纸都一样算
const sizeOf = ({transform: [a, b, c, d]}: TextItem): number => Math.abs(a * d - b * c) / Math.hypot(a, b);

// item 在 base 的什么位置：从 base 的开头、结尾各隔多远，高出多少，大小是几倍。方向不一样就没法比
function place(item: TextItem, base: TextItem): {start: number; gap: number; rise: number; ratio: number} | null {
  const [a, b, c, d, x, y] = base.transform as number[] as [number, number, number, number, number, number];
  const [a2, b2, , , x2, y2] = item.transform as number[] as [number, number, number, number, number, number];
  const length = Math.hypot(a, b);
  const size = sizeOf(base);
  const ratio = sizeOf(item) / size;
  if (!(size > 0 && ratio > 0) || a * a2 + b * b2 < 0.99 * length * Math.hypot(a2, b2)) return null;
  const start = ((x2 - x) * a + (y2 - y) * b) / length / size;
  const rise = ((y2 - y) * a - (x2 - x) * b) / length / size * Math.sign(a * d - b * c);
  return {start, gap: start - base.width / size, rise, ratio};
}

// 看不准就返回 null
function shiftOf(item: TextItem, base: TextItem): Shift | null {
  const at = place(item, base);
  if (!at) return null;
  if (Math.abs(at.rise) <= LEVEL) return '';
  if (!isWithin(at.ratio, SMALLER)) return null;
  if (isWithin(at.rise, RAISED)) return '上';
  return at.rise < 0 && at.rise >= -LOWERED ? '下' : null;
}

// 有字的一截；line 是第几行，isJoined 是和前一截之间没有空格
type Piece = {item: TextItem; text: string; line: number; isJoined: boolean};

function piecesOf(items: TextItem[]): Piece[] {
  const pieces: Piece[] = [];
  let line = 0;
  let isJoined = false;
  for (const item of items) {
    const text = item.str.trim();
    if (text) pieces.push({item, text, line, isJoined: isJoined && !/^\s/.test(item.str)});
    isJoined = text ? !/\s$/.test(item.str) : isJoined && !item.str;
    if (!item.hasEOL) continue;
    line++;
    isJoined = false;
  }
  return pieces;
}

// 上下叠着的，是分数或者上下标都有，写成一行说不清
function isStacked(item: TextItem, next: TextItem | undefined): boolean {
  const at = next && place(next, item);
  return Boolean(at) && isWithin(at!.start, [-1, item.width / sizeOf(item) / 2]) && isWithin(Math.abs(at!.rise), [0.4, 1.4]);
}

// 有的程序最后才画上标，和它的底数不挨着，只能看出哪里有个小一号、高一截的数字
function hasLooseDigits(all: Piece[], loose: Piece[]): boolean {
  const rows = new Map<string, TextItem[]>();
  const rowOf = ({transform: [a, b, , , x, y]}: TextItem) => {
    const length = Math.hypot(a, b);
    return {direction: Math.round(Math.atan2(b, a) * 20), row: Math.floor((y * a - x * b) / length / 10)};
  };
  if (!loose.length) return false;
  for (const {item, text} of all) {
    if (!/\d/.test(text)) continue;
    const {direction, row} = rowOf(item);
    const key = `${direction}/${row}`;
    if (!rows.has(key)) rows.set(key, []);
    rows.get(key)!.push(item);
  }
  return loose.some(({item}) => {
    const {direction, row} = rowOf(item);
    const reach = Math.ceil(sizeOf(item) * 2 / 10); // 底数最多是上标的两倍大，上标最多高出八成
    for (let offset = -reach; offset <= reach; offset++) {
      for (const base of rows.get(`${direction}/${row + offset}`) ?? []) {
        const at = shiftOf(item, base) === '上' && place(item, base);
        if (at && at.start > NEAR && at.gap < NEAR) return true;
      }
    }
    return false;
  });
}

// 给上标、下标的数字补上记号，写法和 Word 里的一样。看不准的不动，isUnsure 说明这一页有这样的数字
export function markShifts(items: TextItem[], styles: TextContent['styles']): {items: TextItem[]; isUnsure: boolean} {
  const pieces = piecesOf(items.filter(item => !styles[item.fontName]?.vertical));
  const marks = new Map<TextItem, string>();
  const loose: Piece[] = [];
  let isUnsure = false;
  let base: TextItem | null = null; // 最近一截不高不低的
  let last: Shift = '';
  for (const [index, piece] of pieces.entries()) {
    const {item, text, line, isJoined} = piece;
    const previous = pieces[index - 1]?.line === line ? pieces[index - 1] : undefined;
    const next = pieces[index + 1];
    const gap = previous ? place(item, previous.item)?.gap ?? Infinity : Infinity;
    if (Math.abs(gap) > 1) {
      // 重新开始的一截：行首的“²³⁵U”要看后面那截才知道是上标
      const isLeading = next?.line === line && Math.abs(place(next.item, item)?.gap ?? Infinity) < 1 && shiftOf(item, next.item);
      base = isLeading ? next!.item : item;
      last = '';
    }
    const shift: Shift | null = base === item ? '' : shiftOf(item, base!);
    const near = Math.abs(gap) <= NEAR;
    if (DIGITS.test(text) && !near) loose.push(piece);
    // 两边都是数字才有记号。看不准的也问一下，好知道是不是数字挨着数字
    const mark = between(previous?.text ?? '', text, shift ?? '上', shift === null ? '' : last);
    if (mark && (shift === null || !near)) isUnsure ||= isJoined;
    else if (mark && shift === '上' && isFraction(pieces, index, base!)) marks.set(item, isJoined ? ' ' : '');
    else if (mark && shift && (!isJoined || isStacked(item, next?.item))) isUnsure = true;
    else if (mark && isJoined) marks.set(item, mark);
    if (!shift) base = item;
    last = shift ?? '';
  }
  return {items: marks.size ? items.map(item => (marks.has(item) ? {...item, str: marks.get(item) + item.str} : item)) : items,
    isUnsure: isUnsure || hasLooseDigits(pieces, loose)};
}

// 3 后面跟着上标 1、斜线、下标 2，是 3½
function isFraction(pieces: Piece[], index: number, base: TextItem): boolean {
  const [slash, bottom] = [pieces[index + 1], pieces[index + 2]];
  return Boolean(slash && bottom && /^[/⁄∕]$/.test(slash.text) && bottom.isJoined && DIGITS.test(bottom.text) && shiftOf(bottom.item, base) === '下');
}
