// Excel：一张工作表一页，写表里显示的值。一行一行读，几万行也不会都放进内存
import type {FoundPage} from './common.ts';
import {MAX_TEXT, REASONS, Unreadable} from './common.ts';
import {builtInFormat, numberFormat} from './number-format.ts';
import type {Show} from './number-format.ts';
import {attr, child, descendants, kidsOf, nameOf, relationId, textOf, withPackage} from './office.ts';
import type {Package, XmlNode} from './office.ts';

const LAST_COLUMN = 16_384;
const NO_RESULT = '（没有算出结果）';
const GENERAL = numberFormat('General', false);

// 一格里的换行和制表符会打乱行列；_x000D_ 是 Excel 存特殊字符的写法
const oneLine = (text: string) => text.replace(/_x([0-9a-f]{4})_/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
  .replace(/[\r\n\t]+/g, ' ').trim();

// 一段文字可能分成几截，各有各的字体；拼音不要
function richText(node: XmlNode): string {
  let text = '';
  for (const kid of kidsOf(node)) {
    if (nameOf(kid) === 't') text += textOf(kid);
    else if (nameOf(kid) === 'r') text += richText(kid);
  }
  return text;
}

async function readShared(parts: Package, part: string | undefined): Promise<string[]> {
  const shared: string[] = [];
  if (part) for await (const node of parts.elements(part, ['si'])) shared.push(oneLine(richText(node)));
  return shared;
}

// 每种格子样式怎么写数字
async function readFormats(parts: Package, part: string | undefined, date1904: boolean): Promise<Show[]> {
  if (!part) return [];
  const tree = await parts.tree(part);
  const codes = new Map<number, string>();
  for (const node of descendants(tree, 'numFmt')) codes.set(Number(attr(node, 'numFmtId')), attr(node, 'formatCode') ?? '');
  const shows = new Map<number, Show>();
  const [list] = descendants(tree, 'cellXfs');
  return kidsOf(list ?? {}).filter(node => nameOf(node) === 'xf').map(node => {
    const id = Number(attr(node, 'numFmtId') ?? 0);
    if (!shows.has(id)) shows.set(id, numberFormat(codes.get(id) ?? builtInFormat(id), date1904));
    return shows.get(id)!;
  });
}

function columnOf(reference: string | undefined, next: number): number {
  const letters = /^[A-Z]{1,3}/i.exec(reference ?? '')?.[0];
  if (!letters) return next;
  let column = 0;
  for (const letter of letters.toUpperCase()) column = column * 26 + letter.charCodeAt(0) - 64;
  return column <= LAST_COLUMN ? column - 1 : next;
}

type Book = {shared: string[]; formats: Show[]};

// ISO 写法的日期，时间是零点就只写日期
const isoDate = (text: string) => text.replace(/T00:00(:00(\.0+)?)?Z?$/, '').replace('T', ' ');

function showCell(cell: XmlNode, book: Book): string {
  const type = attr(cell, 't') ?? 'n';
  if (type === 'inlineStr') return oneLine(richText(child(cell, 'is') ?? {}));
  const node = child(cell, 'v');
  const value = node ? textOf(node) : '';
  // 公式算出来是空文字的，存成有类型的空值，和没算过不一样
  if (value.trim() === '') return child(cell, 'f') && !(type === 'str' && node) ? NO_RESULT : '';
  switch (type) {
    case 's': return book.shared[Number(value)] ?? '';
    case 'b': return value.trim() === '1' || value.trim() === 'true' ? 'TRUE' : 'FALSE';
    case 'd': return isoDate(value);
    case 'n': {
      const number = Number(value);
      return Number.isFinite(number) ? oneLine((book.formats[Number(attr(cell, 's') ?? 0)] ?? GENERAL)(number)) : value;
    }
    default: return oneLine(value); // 文字结果和 #DIV/0! 之类
  }
}

function showRow(row: XmlNode, book: Book): string {
  const cells: string[] = [];
  let next = 0;
  for (const cell of kidsOf(row)) {
    if (nameOf(cell) !== 'c') continue;
    const column = columnOf(attr(cell, 'r'), next);
    next = column + 1;
    const text = showCell(cell, book);
    if (!text) continue;
    while (cells.length < column) cells.push('');
    cells[column] = text;
  }
  return cells.join('\t');
}

// 每行前面写上行号：空行不写，光数行数对不上表里的位置
async function readSheet(parts: Package, part: string, book: Book): Promise<string> {
  const lines: string[] = [];
  let size = 0;
  let number = 0;
  for await (const row of parts.elements(part, ['row'])) {
    number = Number(attr(row, 'r')) || number + 1;
    const text = showRow(row, book);
    if (!text) continue;
    const line = `第${number}行\t${text}`;
    size += line.length;
    if (size > MAX_TEXT) throw new Unreadable(REASONS.tooLong);
    lines.push(line);
  }
  return lines.join('\n');
}

export const readXlsx = (file: string): AsyncGenerator<FoundPage> => withPackage(file, 'workbook', async function* (parts, main) {
  const relations = await parts.relations(main);
  const targets = new Map(relations.map(item => [item.id, item.target]));
  const partOf = (type: string) => relations.find(item => item.type === type)?.target;
  const tree = await parts.tree(main);
  const [props] = descendants(tree, 'workbookPr');
  const date1904 = ['1', 'true'].includes(attr(props, 'date1904') ?? '');
  const book = {shared: await readShared(parts, partOf('sharedStrings')), formats: await readFormats(parts, partOf('styles'), date1904)};
  for (const sheet of descendants(tree, 'sheet')) {
    const part = targets.get(relationId(sheet) ?? '');
    const hidden = (attr(sheet, 'state') ?? 'visible') !== 'visible';
    const label = `工作表 ${attr(sheet, 'name') ?? ''}${hidden ? '（隐藏）' : ''}`;
    if (part && parts.has(part)) yield {label, text: await readSheet(parts, part, book), scanned: false};
    else yield {label, text: '', scanned: false, failed: true};
  }
});
