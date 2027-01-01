// Excel：一张工作表一页，写表里显示的值。一行一行读，几万行也不会都放进内存
import type {FoundPage} from './common.ts';
import {isOnlyThisPart, MAX_TEXT, optional, REASONS, Unreadable} from './common.ts';
import {embeddedName, isPageNumber, relatedText, shapeLines} from './drawing.ts';
import {between, shiftNamed} from './math.ts';
import type {Shift} from './math.ts';
import {builtInFormat, numberFormat} from './number-format.ts';
import type {Show} from './number-format.ts';
import {attr, child, descendants, kidsOf, nameOf, relationId, textOf, withPackage} from './office.ts';
import type {Package, Relation, XmlNode} from './office.ts';
import {readFont} from './symbols.ts';

const LAST_COLUMN = 16_384;
const NO_RESULT = '（没有算出结果）';
const GENERAL = numberFormat('General', false);

// 一格里的换行和制表符会打乱行列；_x000D_ 是 Excel 存特殊字符的写法
const oneLine = (text: string) => text.replace(/_x([0-9a-f]{4})_/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
  .replace(/[\r\n\t]+/g, ' ').trim();

// 一段文字可能分成几截，各有各的字体；拼音不要
function richText(node: XmlNode): string {
  let text = '';
  let last: Shift = '';
  for (const kid of kidsOf(node)) {
    if (nameOf(kid) === 't') text += textOf(kid);
    if (nameOf(kid) !== 'r') continue;
    const props = child(kid, 'rPr');
    const piece = readFont(richText(kid), attr(child(props, 'rFont'), 'val'));
    const shift = shiftNamed(attr(child(props, 'vertAlign'), 'val'));
    text += between(text, piece, shift, last) + piece;
    last = shift;
  }
  return text;
}

// plain 是没有分截的，字体看格子的样式；分了截的，每截自己写明了字体
type Text = {text: string; plain: boolean};
const readText = (node: XmlNode): Text => ({text: oneLine(richText(node)), plain: !child(node, 'r')});

async function readShared(parts: Package, part: string | undefined): Promise<Text[]> {
  const shared: Text[] = [];
  if (part) for await (const node of parts.elements(part, ['si'])) shared.push(readText(node));
  return shared;
}

// 一种格子样式：怎么写数字，用什么字体
type Format = {show: Show; font: string | undefined};

async function readFormats(parts: Package, part: string | undefined, date1904: boolean): Promise<Format[]> {
  if (!part) return [];
  const tree = await parts.tree(part);
  const [fontList] = descendants(tree, 'fonts');
  const fonts = kidsOf(fontList ?? {}).filter(node => nameOf(node) === 'font').map(node => attr(child(node, 'name'), 'val'));
  const codes = new Map<number, string>();
  for (const node of descendants(tree, 'numFmt')) codes.set(Number(attr(node, 'numFmtId')), attr(node, 'formatCode') ?? '');
  const shows = new Map<number, Show>();
  const [list] = descendants(tree, 'cellXfs');
  return kidsOf(list ?? {}).filter(node => nameOf(node) === 'xf').map(node => {
    const id = Number(attr(node, 'numFmtId') ?? 0);
    if (!shows.has(id)) shows.set(id, numberFormat(codes.get(id) ?? builtInFormat(id), date1904));
    return {show: shows.get(id)!, font: fonts[Number(attr(node, 'fontId') ?? 0)]};
  });
}

function columnOf(reference: string | undefined, next: number): number {
  const letters = /^[A-Z]{1,3}/i.exec(reference ?? '')?.[0];
  if (!letters) return next;
  let column = 0;
  for (const letter of letters.toUpperCase()) column = column * 26 + letter.charCodeAt(0) - 64;
  return column <= LAST_COLUMN ? column - 1 : next;
}

type Book = {shared: Text[]; formats: Format[]};

// ISO 写法的日期，时间是零点就只写日期
const isoDate = (text: string) => text.replace(/T00:00(:00(\.0+)?)?Z?$/, '').replace('T', ' ');

function showCell(cell: XmlNode, book: Book): string {
  const type = attr(cell, 't') ?? 'n';
  const format = book.formats[Number(attr(cell, 's') ?? 0)];
  const withFont = ({text, plain}: Text) => (plain ? readFont(text, format?.font) : text);
  if (type === 'inlineStr') return withFont(readText(child(cell, 'is') ?? {}));
  const node = child(cell, 'v');
  const value = node ? textOf(node) : '';
  // 公式算出来是空文字的，存成有类型的空值，和没算过不一样
  if (value.trim() === '') return child(cell, 'f') && !(type === 'str' && node) ? NO_RESULT : '';
  switch (type) {
    case 's': return withFont(book.shared[Number(value)] ?? {text: '', plain: true});
    case 'b': return value.trim() === '1' || value.trim() === 'true' ? 'TRUE' : 'FALSE';
    case 'd': return isoDate(value);
    case 'n': {
      const number = Number(value);
      return Number.isFinite(number) ? oneLine((format?.show ?? GENERAL)(number)) : value;
    }
    default: return withFont({text: oneLine(value), plain: true}); // 文字结果和 #DIV/0! 之类
  }
}

// used 记下有内容的列
function showRow(row: XmlNode, book: Book, used: Set<number>): string {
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
    used.add(column);
  }
  return cells.join('\t');
}

function columnName(column: number): string {
  const rest = Math.floor(column / 26);
  return (rest ? columnName(rest - 1) : '') + String.fromCharCode(65 + column % 26);
}

// 页眉页脚里夹着字体、字号、页码、日期这些代码，只留写上去的字
function headerLine(node: XmlNode): string {
  const texts = kidsOf(node).map(kid => textOf(kid)
    .replace(/&(?:"[^"]*"|K(?:[0-9A-F]{6}|\d\d[+-]\d{3})|\d{1,3}|([^]))/gi, (_, code) => (code === '&' ? '&' : ' ')).replace(/\s+/g, ' ').trim());
  const found = [...new Set(texts)].filter(text => text && !isPageNumber(text));
  return found.length ? `页眉页脚：${found.join('；')}` : '';
}

async function commentsOf(parts: Package, relations: Relation[]): Promise<string[]> {
  const found = new Map<string, string[]>();
  // 能回复的新批注另存一份，旧的那份里只有给旧版本看的说明，所以有新的就不用旧的
  for (const [type, name] of [['comments', 'comment'], ['threadedComment', 'threadedComment']] as const) {
    const fresh = new Map<string, string[]>();
    for (const {target} of relations.filter(relation => relation.type === type)) {
      for await (const node of parts.elements(target, [name])) {
        const text = child(node, 'text');
        const place = attr(node, 'ref') ?? '';
        if (text) fresh.set(place, [...fresh.get(place) ?? [], oneLine(richText(text) || textOf(text))]);
      }
    }
    for (const [place, texts] of fresh) found.set(place, texts);
  }
  return [...found].map(([place, texts]) => `批注 ${place}：${texts.join('；')}`);
}

async function drawingsOf(parts: Package, part: string, missed: Set<string>): Promise<string[]> {
  const lines = shapeLines(await parts.tree(part));
  for (const relation of await parts.relations(part)) lines.push(...await relatedText(parts, relation, missed));
  return lines;
}

// 表格以外的：批注、文本框、图表
async function besideCells(parts: Package, part: string, missed: Set<string>): Promise<string[]> {
  const relations = await optional(parts.relations(part), '批注和图形', missed) ?? [];
  const lines = await optional(commentsOf(parts, relations), '批注', missed) ?? [];
  for (const {target} of relations.filter(relation => relation.type === 'drawing')) {
    lines.push(...await optional(drawingsOf(parts, target, missed), '图形', missed) ?? []);
  }
  return lines;
}

const isOn = (value: string | undefined) => value === '1' || value === 'true';
type SheetText = {text: string; note: string};

// 每行前面写上行号：空行不写，光数行数对不上表里的位置。隐藏的行列照样写，但要说明，note 是给标签用的
async function readSheet(parts: Package, part: string, book: Book, missed: Set<string>): Promise<SheetText> {
  const lines: string[] = [];
  const tail: string[] = [];
  const hidden: [from: number, to: number][] = [];
  const used = new Set<number>();
  let hiddenRows = false;
  let size = 0;
  let number = 0;
  for await (const node of parts.elements(part, ['col', 'row', 'headerFooter', 'oleObject'])) {
    const name = nameOf(node);
    if (name === 'col' && isOn(attr(node, 'hidden'))) hidden.push([Number(attr(node, 'min')) - 1, Number(attr(node, 'max')) - 1]);
    if (name === 'headerFooter') tail.push(headerLine(node));
    if (name === 'oleObject') missed.add(embeddedName(attr(node, 'progId')));
    if (name !== 'row') continue;
    number = Number(attr(node, 'r')) || number + 1;
    const text = showRow(node, book, used);
    if (!text) continue;
    const isHidden = isOn(attr(node, 'hidden'));
    hiddenRows ||= isHidden;
    const line = `第${number}行${isHidden ? '（隐藏）' : ''}\t${text}`;
    size += line.length;
    if (size > MAX_TEXT) throw new Unreadable(REASONS.tooLong);
    lines.push(line);
  }
  const columns = [...used].filter(column => hidden.some(([from, to]) => from <= column && column <= to)).sort((a, b) => a - b).map(columnName);
  if (columns.length) lines.push(`隐藏的列：${columns.join('、')}`);
  lines.push(...await besideCells(parts, part, missed), ...tail);
  const kinds = [hiddenRows && '行', columns.length > 0 && '列'].filter(Boolean).join('和');
  return {text: lines.filter(Boolean).join('\n'), note: kinds && `（有隐藏的${kinds}）`};
}

export const readXlsx = (file: string, missed: Set<string>): AsyncGenerator<FoundPage> => withPackage(file, 'workbook', async function* (parts, main) {
  const relations = await parts.relations(main);
  const targets = new Map(relations.map(item => [item.id, item.target]));
  const partOf = (type: string) => relations.find(item => item.type === type)?.target;
  const tree = await parts.tree(main);
  const [props] = descendants(tree, 'workbookPr');
  const book = {shared: await readShared(parts, partOf('sharedStrings')),
    formats: await readFormats(parts, partOf('styles'), isOn(attr(props, 'date1904')))};
  for (const sheet of descendants(tree, 'sheet')) {
    const part = targets.get(relationId(sheet) ?? '');
    const isHidden = (attr(sheet, 'state') ?? 'visible') !== 'visible';
    const label = `工作表 ${attr(sheet, 'name') ?? ''}${isHidden ? '（隐藏）' : ''}`;
    try {
      if (!part || !parts.has(part)) throw new Unreadable(REASONS.broken);
      const {text, note} = await readSheet(parts, part, book, missed);
      yield {label: label + note, text, scanned: false};
    } catch (error) {
      if (!isOnlyThisPart(error)) throw error;
      yield {label, text: '', scanned: false, failed: true};
    }
  }
});
