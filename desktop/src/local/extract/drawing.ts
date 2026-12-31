// Word、Excel、PowerPoint 共用的图形：文本框、表格、图表、SmartArt
import {optional} from './common.ts';
import {addRaised, mathText} from './math.ts';
import {numberFormat} from './number-format.ts';
import {attr, child, chooseAlternative, descendants, kidsOf, nameOf, textOf} from './office.ts';
import type {Package, Relation, XmlNode} from './office.ts';
import {readSymbols} from './symbols.ts';

function inlineText(nodes: XmlNode[]): string {
  let text = '';
  let isRaised = false;
  for (const node of nodes) {
    const name = nameOf(node);
    if (name === 'pPr' || name === 'rPr') continue;
    if (name === 'br') text += '\n';
    else if (name === 'tab') text += '\t';
    else if (name === 't') text += textOf(node);
    else if (name === 'r') {
      const props = child(node, 'rPr');
      const piece = readSymbols(inlineText(kidsOf(node)), attr(child(props, 'sym') ?? child(props, 'latin'), 'typeface'));
      const raised = Number(attr(props, 'baseline') ?? 0) > 0;
      text = raised ? addRaised(text, piece, isRaised) : text + piece;
      isRaised = raised;
    } else {
      text += mathText(node, inlineText) ?? inlineText(kidsOf(node));
    }
  }
  return text;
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

function chartLines(tree: XmlNode[]): string[] {
  const series = [...descendants(tree, 'ser')].map(node => {
    const name = child(node, 'tx');
    return {name: [...points(name).values()].join(' ') || textOf(child(name, 'v') ?? {}),
      labels: points(child(node, 'cat') ?? child(node, 'xVal')), values: points(child(node, 'val') ?? child(node, 'yVal'))};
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

// 只有页码的行，“第 3 页 共 9 页”“- 3 -”。像“2026-018”这样的可能是工程编号
export const isPageNumber = (text: string): boolean =>
  /^[-–—]*(第|page)?\d{0,3}[页頁]?([/,，、|]|of)?[共总第]*\d{0,3}[页頁]?[-–—]*$/i.test(text.replace(/\s+/g, ''));
