// Word 文件里没有真实页码，按标题分段；没有标题就每 1500 字左右一段
import {optional} from './common.ts';
import type {FoundPage} from './common.ts';
import {embeddedName, isPageNumber, relatedText} from './drawing.ts';
import {addMath, between, mathText, shiftNamed} from './math.ts';
import type {Shift} from './math.ts';
import {readNumbering} from './numbering.ts';
import type {Numbering} from './numbering.ts';
import {attr, child, chooseAlternative, descendants, kidsOf, nameOf, relationId, textOf, withPackage} from './office.ts';
import type {Package, Relation, XmlNode} from './office.ts';
import {readFont, readSymbol} from './symbols.ts';

const PART_SIZE = 1500;
const HEADED_SIZE = 3000; // 有标题的一节也不能太长，否则引用时说不清在哪里
const LABEL_SIZE = 30;

// 段落样式和字符样式放在一起，编号不会重
type Style = {name: string; base: string | undefined; outline: string | undefined; list: string | undefined; level: string | undefined;
  low: string | undefined; high: string | undefined; align: string | undefined}; // 英文数字用的字体、³ £ 这些用的字体、是不是上下标
type NoteKind = 'footnote' | 'endnote' | 'comment';
type Context = {styles: Map<string, Style>; numbering: Numbering;
  notes: Map<string, string>; noteCount: {注: number; 批注: number};
  related: Map<string, string[]>; // 图表和 SmartArt 的文字，按关系编号找
  missed: Set<string>; picture: boolean;
  isHeader: boolean}; // 在读页眉页脚，里面的页码不要
// 读一段时边走边记的：文字、里面的文本框、提到的注、段落样式、还没结束的域；
// low、high 是这一截用的字体，shift 是前一截的高低
type Line = {text: string; boxes: string[]; notes: string[]; style: string | undefined; fields: Field[];
  low: string | undefined; high: string | undefined; shift: Shift};
type Field = {code: string; isResult: boolean};
const newLine = (style: string | undefined): Line =>
  ({text: '', boxes: [], notes: [], style, fields: [], low: undefined, high: undefined, shift: ''});

// ── 样式 ────────────────────────────────────────────

// 标明按中文显示的 ³ ± 这些字，用的是中文字体
function fontsOf(props: XmlNode | undefined): {low: string | undefined; high: string | undefined} {
  const fonts = child(props, 'rFonts');
  return {low: attr(fonts, 'ascii'), high: attr(fonts, 'hint') === 'eastAsia' ? attr(fonts, 'eastAsia') ?? '' : attr(fonts, 'hAnsi')};
}

function readStyles(tree: XmlNode[]): Map<string, Style> {
  const styles = new Map<string, Style>();
  for (const node of descendants(tree, 'style')) {
    if (!['paragraph', 'character'].includes(attr(node, 'type') ?? 'paragraph')) continue;
    const props = child(node, 'pPr');
    const letters = child(node, 'rPr');
    const list = child(props, 'numPr');
    styles.set(attr(node, 'styleId') ?? '', {name: attr(child(node, 'name'), 'val') ?? '', base: attr(child(node, 'basedOn'), 'val'),
      outline: attr(child(props, 'outlineLvl'), 'val'), list: attr(child(list, 'numId'), 'val'), level: attr(child(list, 'ilvl'), 'val'),
      ...fontsOf(letters), align: attr(child(letters, 'vertAlign'), 'val')});
  }
  return styles;
}

// 从这个样式往上找，第一个有结果的算数
function inherited<T>(styles: Map<string, Style>, id: string | undefined, pick: (style: Style) => T | undefined): T | undefined {
  const seen = new Set<string>();
  while (id !== undefined && !seen.has(id)) {
    seen.add(id);
    const style = styles.get(id);
    if (!style) return undefined;
    const found = pick(style);
    if (found !== undefined) return found;
    id = style.base;
  }
  return undefined;
}

const HEADING = /^(heading|标题|標題|見出し|제목|titre|überschrift|título|titolo|заголовок|kop|nagłówek)\s*[1-9一二三四五六七八九]$|^[1-9一二三四五六七八九]级标题$/i;

function isHeading(props: XmlNode | undefined, styles: Map<string, Style>): boolean {
  const outline = attr(child(props, 'outlineLvl'), 'val')
    ?? inherited(styles, attr(child(props, 'pStyle'), 'val'), style => style.outline ?? (HEADING.test(style.name) ? '0' : undefined));
  return outline !== undefined && Number(outline) < 9; // 9 是正文
}

function numberOf(props: XmlNode | undefined, context: Context): string {
  const own = child(props, 'numPr');
  const style = attr(child(props, 'pStyle'), 'val');
  const list = attr(child(own, 'numId'), 'val') ?? inherited(context.styles, style, item => item.list);
  if (list === undefined || list === '0') return '';
  const level = attr(child(own, 'ilvl'), 'val') ?? inherited(context.styles, style, item => item.level);
  return context.numbering.next(list, level === undefined ? null : Number(level), style);
}

// ── 段落 ────────────────────────────────────────────

const SKIPPED = new Set(['pPr', 'rPr', 'del', 'moveFrom', 'rt', 'sectPr', 'tblPr', 'tcPr', 'trPr']);

const isPageField = (code: string | undefined) => /^\s*(PAGE|NUMPAGES|SECTIONPAGES)\b/i.test(code ?? '');

// 域是算出来的字：先是代码，separate 后面是结果，到 end 为止；可以套着
function readFieldMark(node: XmlNode, {fields}: Line): void {
  const type = attr(node, 'fldCharType');
  if (type === 'begin') fields.push({code: '', isResult: false});
  else if (type === 'end') fields.pop();
  else if (fields.length) fields.at(-1)!.isResult = true;
}

function readInline(nodes: XmlNode[], line: Line, context: Context): void {
  for (const node of nodes) {
    const name = nameOf(node);
    if (SKIPPED.has(name)) continue;
    switch (name) {
      case 'r': readRun(node, line, context); break;
      case 't':
        if (context.isHeader && line.fields.some(field => field.isResult && isPageField(field.code))) break;
        line.text += readFont(textOf(node), line.low, line.high);
        break;
      case 'fldChar': readFieldMark(node, line); break;
      case 'instrText': if (line.fields.length) line.fields.at(-1)!.code += textOf(node); break;
      case 'fldSimple': if (!context.isHeader || !isPageField(attr(node, 'instr'))) readInline(kidsOf(node), line, context); break;
      case 'sym': line.text += readSymbol(parseInt(attr(node, 'char') ?? '', 16), attr(node, 'font') ?? ''); break;
      case 'tab': case 'ptab': line.text += '\t'; break;
      case 'br': case 'cr': line.text += '\n'; break;
      case 'noBreakHyphen': line.text += '-'; break;
      case 'footnoteReference': readNoteMark(node, 'footnote', line, context); break;
      case 'endnoteReference': readNoteMark(node, 'endnote', line, context); break;
      case 'commentReference': readNoteMark(node, 'comment', line, context); break;
      case 'AlternateContent':
        readInline(chooseAlternative(node, nodes => !descendants(nodes, 't').next().done), line, context);
        break;
      case 'txbxContent': line.boxes.push(...readBlocks(kidsOf(node), context).map(block => block.text)); break;
      case 'chart': line.boxes.push(...context.related.get(relationId(node) ?? '') ?? []); break;
      case 'relIds': line.boxes.push(...context.related.get(attr(node, 'dm') ?? '') ?? []); break;
      case 'textpath': line.boxes.push(attr(node, 'string') ?? ''); break; // 老式艺术字，水印也是
      case 'OLEObject': context.missed.add(embeddedName(attr(node, 'ProgID'))); break;
      case 'blip': case 'imagedata': context.picture = true; break;
      default: {
        const math = mathText(node, nodes => {
          const inside: Line = {...line, text: '', shift: ''};
          readInline(nodes, inside, context);
          return inside.text;
        });
        if (math === null) {
          readInline(kidsOf(node), line, context);
        } else {
          line.text = addMath(line.text, math, node, line.shift);
          line.shift = '式子';
        }
      }
    }
  }
}

// 格式一样的一截字
function readRun(node: XmlNode, line: Line, context: Context): void {
  const props = child(node, 'rPr');
  const own = fontsOf(props);
  // 自己没写的看字符样式，再没有看段落样式
  const styled = (key: 'low' | 'high' | 'align') =>
    inherited(context.styles, attr(child(props, 'rStyle'), 'val'), style => style[key]) ?? inherited(context.styles, line.style, style => style[key]);
  const piece: Line = {...line, text: '', low: own.low ?? styled('low'), high: own.high ?? styled('high'), shift: ''};
  readInline(kidsOf(node), piece, context);
  if (!piece.text) return;
  const shift = shiftNamed(attr(child(props, 'vertAlign'), 'val') ?? styled('align'));
  line.text += between(line.text, piece.text, shift, line.shift) + piece.text;
  line.shift = shift;
}

function readNoteMark(node: XmlNode, kind: NoteKind, line: Line, context: Context): void {
  const text = context.notes.get(`${kind}/${attr(node, 'id')}`);
  if (!text) return;
  const name = kind === 'comment' ? '批注' : '注';
  const mark = `[${name}${++context.noteCount[name]}]`;
  line.text += mark;
  line.notes.push(`${mark} ${text}`);
}

type Block = {text: string; heading: string | null};

function readParagraph(node: XmlNode, context: Context): Block {
  const props = child(node, 'pPr');
  const line = newLine(attr(child(props, 'pStyle'), 'val'));
  readInline(kidsOf(node), line, context);
  const text = line.text.trim();
  // 空段落也占一个号，整段删掉的不占
  const number = child(child(props, 'rPr'), 'del') ? '' : numberOf(props, context);
  const full = text && [number, text].filter(Boolean).join(' ');
  return {text: [full, ...line.boxes, ...line.notes].filter(Boolean).join('\n'),
    heading: text && isHeading(props, context.styles) ? full : null};
}

// 行和格子外面可能套着内容控件或修订
function* unwrapped(nodes: XmlNode[], name: string): Generator<XmlNode> {
  for (const node of nodes) {
    const found = nameOf(node);
    if (found === name) yield node;
    else if (['sdt', 'sdtContent', 'customXml', 'ins', 'moveTo'].includes(found)) yield* unwrapped(kidsOf(node), name);
  }
}

function readTable(node: XmlNode, context: Context): string {
  const lines: string[] = [];
  const notes: string[] = [];
  for (const row of unwrapped(kidsOf(node), 'tr')) {
    const rowProps = child(row, 'trPr');
    if (child(rowProps, 'del')) continue;
    // 前面空着几列的，补上空格子
    const before = Number(attr(child(rowProps, 'gridBefore'), 'val') ?? 0);
    const cells: string[] = Array(Math.min(before, 100) || 0).fill('');
    for (const cell of unwrapped(kidsOf(row), 'tc')) {
      const parts: string[] = [];
      for (const text of readBlocks(kidsOf(cell), context).flatMap(block => block.text.split('\n'))) {
        if (/^\[(注|批注)\d+\] /.test(text)) notes.push(text);
        else parts.push(text.replaceAll('\t', ' '));
      }
      cells.push(parts.join(' '));
      // 横着合并的格子占几列就空几列，后面的列才对得上
      const span = Number(attr(child(child(cell, 'tcPr'), 'gridSpan'), 'val') ?? 1);
      for (let extra = 1; extra < Math.min(span, 100); extra++) cells.push('');
    }
    const line = cells.join('\t').trimEnd();
    if (line) lines.push(line);
  }
  return [...lines, ...notes].join('\n');
}

function readBlocks(nodes: XmlNode[], context: Context): Block[] {
  const blocks: Block[] = [];
  for (const node of nodes) {
    const name = nameOf(node);
    if (name === 'p') blocks.push(readParagraph(node, context));
    else if (name === 'tbl') blocks.push({text: readTable(node, context), heading: null});
    else if (!SKIPPED.has(name)) blocks.push(...readBlocks(kidsOf(node), context));
  }
  return blocks.filter(block => block.text);
}

// ── 整份 ────────────────────────────────────────────

function shorten(heading: string): string {
  const letters = [...heading.replace(/\[(注|批注)\d+\]/g, '').replace(/\s+/g, ' ')];
  return letters.length > LABEL_SIZE ? `${letters.slice(0, LABEL_SIZE).join('')}…` : letters.join('');
}

// 正文、页眉、脚注各有自己的一套关系编号，换一个文件就要换一套
async function contextOf(parts: Package, part: string, base: Context): Promise<Context> {
  const related = new Map<string, string[]>();
  for (const relation of await parts.relations(part)) related.set(relation.id, await relatedText(parts, relation, base.missed));
  return {...base, related};
}

async function readNotes(parts: Package, part: string | undefined, kind: NoteKind, base: Context): Promise<void> {
  if (!part) return;
  const context = await contextOf(parts, part, base);
  for await (const node of parts.elements(part, [kind])) {
    // 分隔线也记在里面，带着 type
    if (attr(node, 'type') && attr(node, 'type') !== 'normal') continue;
    const text = readBlocks(kidsOf(node), context).map(block => block.text.replaceAll('\n', ' ')).join(' ');
    context.notes.set(`${kind}/${attr(node, 'id')}`, text);
  }
}

// 每一节都各存一份页眉页脚，多半一样，只留一份
async function readHeaders(parts: Package, relations: Relation[], base: Context): Promise<string> {
  const lines = new Set<string>();
  for (const {type, target} of relations) {
    if (type !== 'header' && type !== 'footer') continue;
    const context = {...await contextOf(parts, target, base), isHeader: true};
    for (const block of readBlocks(await parts.tree(target), context)) {
      for (const line of block.text.split('\n')) if (!isPageNumber(line)) lines.add(line);
    }
  }
  return [...lines].join('\n');
}

export const readDocx = (file: string, missed: Set<string>): AsyncGenerator<FoundPage> => withPackage(file, 'document', async function* (parts, main) {
  const relations = await parts.relations(main);
  const partOf = (type: string) => relations.find(item => item.type === type)?.target;
  const small = async (type: string) => (partOf(type) ? parts.tree(partOf(type)!) : []);
  const styles = await small('styles');
  const context = await contextOf(parts, main, {styles: readStyles(styles), numbering: readNumbering(await small('numbering')),
    notes: new Map(), noteCount: {注: 0, 批注: 0}, related: new Map(), missed, picture: false, isHeader: false});
  await optional(readNotes(parts, partOf('footnotes'), 'footnote', context), '脚注', missed);
  await optional(readNotes(parts, partOf('endnotes'), 'endnote', context), '尾注', missed);
  await optional(readNotes(parts, partOf('comments'), 'comment', context), '批注', missed);

  let count = 0;
  let heading: string | null = null;
  let continued = false;
  let lines: string[] = [];
  let size = 0;
  const finish = (): FoundPage => {
    const name = heading === null ? '' : ` ${shorten(heading)}${continued ? '（续）' : ''}`;
    const page = {label: `第 ${++count} 段${name}`, text: lines.join('\n'), scanned: false};
    lines = [];
    size = 0;
    return page;
  };
  for await (const node of parts.elements(main, ['p', 'tbl', 'altChunk'])) {
    if (nameOf(node) === 'altChunk') missed.add('插入的整份文档');
    for (const block of readBlocks([node], context)) {
      if (block.heading !== null) {
        if (lines.length) yield finish();
        heading = block.heading;
        continued = false;
      }
      lines.push(block.text);
      size += block.text.length;
      if (size >= (heading === null ? PART_SIZE : HEADED_SIZE)) {
        yield finish();
        continued = true;
      }
    }
  }
  if (lines.length) yield finish();
  const scanned = !count && context.picture; // 正文只有图，有页眉也还是扫描件
  if (!count) yield {label: `第 ${++count} 段`, text: '', scanned};
  const headers = await optional(readHeaders(parts, relations, context), '页眉页脚', missed);
  if (headers) yield {label: `第 ${++count} 段 页眉页脚`, text: headers, scanned};
});
