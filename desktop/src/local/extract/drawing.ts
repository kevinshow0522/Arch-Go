// Word、Excel、PowerPoint 共用的图形：文本框、表格、图表、SmartArt
import {optional} from './common.ts';
import {addMath, between, mathText} from './math.ts';
import type {Shift} from './math.ts';
import {numberFormat} from './number-format.ts';
import {attr, child, chooseAlternative, descendants, kidsOf, nameOf, textOf} from './office.ts';
import type {Package, Relation, XmlNode} from './office.ts';
import {readFont} from './symbols.ts';

// 边走边记的：文字，和前一截的高低
type Line = {text: string; shift: Shift};

function readInline(nodes: XmlNode[], line: Line): void {
  for (const node of nodes) {
    const name = nameOf(node);
    if (name === 'pPr' || name === 'rPr') continue;
    if (name === 'br') line.text += '\n';
    else if (name === 'tab') line.text += '\t';
    else if (name === 't') line.text += textOf(node);
    else if (name === 'r') readRun(node, line);
    else {
      const math = mathText(node, inlineText);
      if (math === null) {
        readInline(kidsOf(node), line);
      } else {
        line.text = addMath(line.text, math, node, line.shift);
        line.shift = '式子';
      }
    }
  }
}

function inlineText(nodes: XmlNode[]): string {
  const line: Line = {text: '', shift: ''};
  readInline(nodes, line);
  return line.text;
}

// 格式一样的一截字
function readRun(node: XmlNode, line: Line): void {
  const props = child(node, 'rPr');
  // 自动更正出来的箭头只记符号字体，后面接着打的英文数字还是原来的字体
  const latin = attr(child(props, 'latin'), 'typeface');
  const text = readFont(inlineText(kidsOf(node)), latin, attr(child(props, 'sym'), 'typeface') ?? latin);
  const offset = Number(attr(props, 'baseline') ?? 0);
  const shift = offset > 0 ? '上' : offset < 0 ? '下' : '';
  line.text += between(line.text, text, shift, line.shift) + text;
  line.shift = shift;
}

export const paragraphs = (nodes: XmlNode[]): string[] =>
  [...descendants(nodes, 'p')].map(node => inlineText(kidsOf(node)).trim()).filter(Boolean);

function tableLines(table: XmlNode): string[] {
  return [...descendants(kidsOf(table), 'tr')].map(row => [...descendants(kidsOf(row), 'tc')]
    .map(cell => paragraphs(kidsOf(cell)).join(' ').replace(/[\n\t]/g, ' ')).join('\t').trimEnd()).filter(Boolean);
}

const placeholder = (shape: XmlNode) => {
  const [found] = descendants(kidsOf(shape).filter(kid => nameOf(kid).startsWith('nv')), 'ph');
  return found && (attr(found, 'type') ?? 'body');
};

// 形状一个个往下读，组合里的也读。wanted 按占位符的种类挑，不是占位符的给它 undefined
export function shapeLines(nodes: XmlNode[], wanted: (type: string | undefined) => boolean = () => true): string[] {
  return nodes.flatMap(node => {
    const name = nameOf(node);
    if (name === 'AlternateContent') return shapeLines(chooseAlternative(node, kids => shapeLines(kids, wanted).length > 0), wanted);
    if (name === 'tbl') return tableLines(node);
    if (name === 'sp') return wanted(placeholder(node)) ? paragraphs(kidsOf(node)) : [];
    return shapeLines(kidsOf(node), wanted);
  });
}

// ── 图表 ────────────────────────────────────────────

// 图表里存着画图时用的那份数，按序号取出来
function points(node: XmlNode | undefined): Map<number, string> {
  const found = new Map<number, string>();
  if (!node) return found;
  const [code] = descendants([node], 'formatCode');
  const show = numberFormat((code && textOf(code)) || 'General', false);
  const isNumber = !descendants([node], 'numCache').next().done || !descendants([node], 'numLit').next().done;
  for (const point of descendants([node], 'pt')) {
    const value = textOf(child(point, 'v') ?? {});
    const number = Number(value);
    found.set(Number(attr(point, 'idx')), isNumber && value && Number.isFinite(number) ? show(number) : value.replace(/\s+/g, ' '));
  }
  return found;
}

// 分类可以有几层，像“2025年”下面分“一季度、二季度”。外层只在开头写一次，管到下一个为止
function categories(node: XmlNode | undefined, rows: Iterable<number>): Map<number, string> {
  const levels = [...descendants(node ? [node] : [], 'lvl')].map(points).reverse();
  if (levels.length < 2) return points(node);
  const names = new Map<number, string>();
  let current: string[] = [];
  for (const row of [...new Set([...rows, ...levels.flatMap(level => [...level.keys()])])].sort((a, b) => a - b)) {
    // 外层换了，里面几层都重新来；最里面一层每个数各写各的
    const found = levels.findIndex(level => level.has(row));
    const changed = found < 0 ? levels.length - 1 : found;
    current = levels.map((level, depth) => level.get(row) ?? (depth < changed ? current[depth] ?? '' : ''));
    names.set(row, current.filter(Boolean).join(' '));
  }
  return names;
}

function chartLines(tree: XmlNode[]): string[] {
  const series = [...descendants(tree, 'ser')].map(node => {
    const name = child(node, 'tx');
    const values = points(child(node, 'val') ?? child(node, 'yVal'));
    return {name: [...points(name).values()].join(' ') || textOf(child(name, 'v') ?? {}),
      labels: categories(child(node, 'cat') ?? child(node, 'xVal'), values.keys()), values};
  });
  const titles = [...paragraphs(tree), ...[...descendants(tree, 'title')].flatMap(node => [...points(node).values()])];
  if (!titles.length && !series.some(item => item.values.size)) return [];
  const rows = [...new Set(series.flatMap(item => [...item.labels.keys(), ...item.values.keys()]))].sort((a, b) => a - b);
  const table = [['', ...series.map(item => item.name)],
    ...rows.map(row => [series.find(item => item.labels.has(row))?.labels.get(row) ?? '', ...series.map(item => item.values.get(row) ?? '')])];
  return [titles.length ? `图表：${titles.join(' ')}` : '图表', ...table.map(cells => cells.join('\t').trimEnd()).filter(Boolean)];
}

// 一处引用的图表和 SmartArt，文字单独存在别的文件里。读不了的记进 missed
export async function relatedText(parts: Package, relation: Relation, missed: Set<string>): Promise<string[]> {
  if (relation.type === 'chartEx') missed.add('新式图表');
  if (relation.type !== 'chart' && relation.type !== 'diagramData') return [];
  const isChart = relation.type === 'chart';
  const tree = await optional(parts.tree(relation.target), isChart ? '图表' : '示意图', missed);
  if (!tree) return [];
  const lines = isChart ? chartLines(tree) : paragraphs([...descendants(tree, 'pt')]);
  // 有的程序画图表时只写数在哪些格子，不存数
  if (isChart && !lines.length) missed.add('图表');
  return lines;
}

export const embeddedName = (program: string | undefined): string =>
  (/^(equation|mathtype)/i.test(program ?? '') ? '老式公式' : '嵌入的文件');

// 只写着第几页的行：“第 3 页 共 9 页”“- 3 -”，或者去掉页码后剩下的“第 页”“/”。
// 光是数字的不算：“300”“1/100”可能是编号和比例
export const isPageNumber = (text: string): boolean =>
  /^([-–—/|,，、·]*|[-–—]+\d+[-–—]+|[-–—]*(第\d*[页頁]|page\d*)([/|,，、]?([共总總]\d*|第\d*)[页頁]|of\d*)?[-–—]*)$/i.test(text.replace(/\s+/g, ''));
