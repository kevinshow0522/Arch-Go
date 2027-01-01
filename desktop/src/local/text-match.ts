// 搜索怎么算对得上：把文字和要搜的词变成统一的写法再比，再从原文里取出摘录、标出位置。
// 统一的写法不分全角半角和大小写，去掉所有空白和换行
const SLICE = 4000; // 很长的一页分段处理，每段大约这么多字
const [BEFORE, AFTER] = [30, 90]; // 摘录里，找到的词前后各留多少字
const TO_END = 1_000_000_000; // 取到这一页的末尾

// marks 是摘录里要标出来的几段 [从第几个字, 到第几个字之前]
export type Excerpt = {snippet: string; marks: [number, number][]};
// 一段从哪里开始：[原文的第几个字, 统一写法后的第几个字]。从 0 数，和 SQLite 一样，😀 也算一个字
export type Start = [number, number];

// 一小块一小块地变：常见的字连成一块，变了也还是原样；其余的字连同它的附加符号单独一块
const PIECES = /[!-@[-~\u4e00-\u9fff、。《》]+(?!\p{M})|\P{M}\p{M}*|\p{M}+/gu;
const BLANKS = /[\s\u00ad\u200b-\u200d\u2060]+/gu;

const fold = (piece: string) => piece.normalize('NFKC').toLowerCase().replace(BLANKS, '');

export function normalize(text: string): string {
  let norm = '';
  for (const [piece] of text.matchAll(PIECES)) norm += fold(piece);
  return norm;
}

// 用空格隔开的几个词
export const wordsOf = (query: string) => [...new Set(query.split(/\s+/).map(normalize))].filter(word => word !== '');

const countChars = (text: string) => text.length - (text.match(/[\ud800-\udbff][\udc00-\udfff]/g)?.length ?? 0);

// 不从一个字的中间切开：不在 😀 的两半之间，也不在字和它的附加符号之间
const isLow = (code: number) => code >= 0xdc00 && code <= 0xdfff;
const insideChar = (text: string, at: number) =>
  isLow(text.charCodeAt(at)) || /^\p{M}/u.test(String.fromCodePoint(text.codePointAt(at)!));
function edge(text: string, at: number, step: 1 | -1): number {
  let place = Math.min(Math.max(at, 0), text.length);
  while (place > 0 && place < text.length && insideChar(text, place)) place += step;
  return place;
}

// 分段变成统一的写法，接起来和整页一起变的一样。调用的人可以在两段之间停一下
export function* foldSlices(text: string, size = SLICE): Generator<{norm: string; start: Start}> {
  let start: Start = [0, 0];
  let from = 0;
  do {
    const to = edge(text, from + size, 1);
    const slice = text.slice(from, to);
    const norm = normalize(slice);
    yield {norm, start};
    start = [start[0] + countChars(slice), start[1] + countChars(norm)];
    from = to;
  } while (from < text.length);
}

// word 在统一写法里从第 at 个字开始。做摘录要用原文的哪一截：从第 from 个字起取 count 个。
// 取的是这个词所在的几段，和前后各一段；lead 是这一截的统一写法里，这个词前面有几个字
export function segmentFor(starts: Start[], at: number, word: string): {from: number; count: number; lead: number} {
  const holding = (place: number) => starts.findLastIndex(start => start[1] <= place);
  const first = Math.max(holding(at) - 1, 0);
  const after = starts[holding(at + countChars(word) - 1) + 2];
  const [from, folded] = starts[first]!;
  return {from, count: after ? after[0] - from : TO_END, lead: at - folded};
}

// 统一写法后的第 start 到 end 个字，在原文里是哪一段
function inOriginal(text: string, start: number, end: number): [number, number] {
  let at = 0;
  let from = -1;
  for (const {0: piece, index} of text.matchAll(PIECES)) {
    const folded = fold(piece);
    const next = at + folded.length;
    if (from < 0 && start < next) from = index + (folded === piece ? start - at : 0);
    if (from >= 0 && end <= next) return [from, index + (folded === piece ? end - at : piece.length)];
    at = next;
  }
  return [Math.max(from, 0), text.length];
}

// 第一个词前后的一小段原文，标出里面所有要搜的词。text 和 lead 见 segmentFor
export function excerpt(text: string, lead: number, words: string[]): Excerpt {
  const at = [...normalize(text)].slice(0, lead).join('').length;
  const [start, end] = inOriginal(text, at, at + words[0]!.length);
  const snippet = text.slice(edge(text, start - BEFORE, -1), edge(text, end + AFTER, 1));
  const inside = normalize(snippet);
  const found: [number, number][] = [];
  for (const word of words) {
    for (let i = inside.indexOf(word); i >= 0; i = inside.indexOf(word, i + word.length)) {
      found.push(inOriginal(snippet, i, i + word.length));
    }
  }
  const marks: [number, number][] = [];
  for (const [from, to] of found.sort((a, b) => a[0] - b[0])) {
    const last = marks.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else marks.push([from, to]);
  }
  return {snippet, marks};
}
