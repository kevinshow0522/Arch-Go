// 写 Excel 表格：一行标题，下面是内容。只写文字、数字、日期和公式，别的都不要
import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {strToU8, zipSync} from 'fflate';
import {ApiError} from '../core/errors.ts';
import {patiently} from './patiently.ts';

type Kind = '文字' | '数字' | '日期';
export type Cell = string | number | null | {formula: string; value: number};
// 日期写成 2026-01-31；写不成日期的当文字。数字列里的数显示两位小数，文字列里的数照原样。note 写在表的下面
export type Sheet = {name: string; columns: {title: string; width: number; kind: Kind}[]; rows: Cell[][]; note?: string};

const FONT = '微软雅黑';
const MAX_CELL = 32_767; // 一格最多这么多字，再多 Excel 会说文件坏了
const MAX_NAME = 31;
const DAY = 86_400_000;
const FIRST_DAY = Date.UTC(1899, 11, 30);
const FIRST_GOOD = Date.UTC(1900, 2, 1); // Excel 以为 1900 年 2 月有 29 日，再往前的日子会差一天

// 在 STYLES 的 cellXfs 里排第几
const STYLE = {标题: 1, 文字: 2, 数字: 3, 日期: 4, 原样: 5, 附注: 6};
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RELATIONS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const font = (bold: string) => `<font>${bold}<sz val="11"/><name val="${FONT}"/><family val="2"/><charset val="134"/></font>`;
const xf = (format: number, fontId = 0, align = ' vertical="top"') =>
  `<xf numFmtId="${format}" fontId="${fontId}" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyAlignment="1"><alignment${align}/></xf>`;
const STYLES = `${HEAD}<styleSheet xmlns="${MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts>`
  + `<fonts count="2">${font('')}${font('<b/>')}</fonts>`
  + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + `<cellXfs count="7">${xf(0)}${xf(49, 1, ' vertical="center" wrapText="1"')}${xf(49, 0, ' vertical="top" wrapText="1"')}${xf(2)}${xf(164)}${xf(0)}${xf(49)}</cellXfs>`
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
// XML 里不能有的字符去掉
const clean = (text: string) => text.toWellFormed().replace(/\r\n?/g, '\n').replace(/[\0-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '');

function columnName(index: number): string {
  const rest = Math.floor(index / 26);
  return (rest ? columnName(rest - 1) : '') + String.fromCharCode(65 + index % 26);
}

// Excel 里的日期是一个数，从 1900 年数起
function dayNumber(text: string): number | null {
  const time = /^\d{4}-\d\d-\d\d$/.test(text) ? Date.parse(text) : NaN;
  // 2 月 30 日这种，有的会被当成 3 月 2 日
  if (!(time >= FIRST_GOOD) || new Date(time).toISOString().slice(0, 10) !== text) return null;
  return (time - FIRST_DAY) / DAY;
}

function textCell(at: string, style: number, text: string): string {
  // _x000D_ 这种写法 Excel 会当成特殊字符，前面的下划线换个写法，它就照原样显示
  const shown = clean(text).slice(0, MAX_CELL).toWellFormed().replace(/_(?=x[0-9a-f]{4}_)/gi, '_x005F_');
  return `<c r="${at}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escape(shown)}</t></is></c>`;
}

function numberCell(at: string, style: number, value: number, formula = ''): string {
  const f = formula && `<f>${escape(clean(formula.replace(/^=/, '')))}</f>`;
  return Number.isFinite(value) ? `<c r="${at}" s="${style}">${f}<v>${value}</v></c>` : `<c r="${at}" s="${style}" t="e">${f}<v>#NUM!</v></c>`;
}

function cellXml(at: string, kind: Kind, cell: Cell): string {
  const style = kind === '文字' ? STYLE.原样 : STYLE[kind];
  if (cell === null || cell === '') return '';
  if (typeof cell === 'number') return numberCell(at, style, cell);
  if (typeof cell === 'object') return numberCell(at, style, cell.value, cell.formula);
  const day = kind === '日期' ? dayNumber(cell) : null;
  return day === null ? textCell(at, STYLE.文字, cell) : numberCell(at, style, day);
}

const rowXml = (number: number, cells: string[]) => `<row r="${number}">${cells.join('')}</row>`;

function sheetXml({columns, rows, note}: Sheet): string {
  const cols = columns.map(({width}, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('');
  const lines = [
    rowXml(1, columns.map(({title}, index) => textCell(`${columnName(index)}1`, STYLE.标题, title))),
    ...rows.map((row, r) => rowXml(r + 2, columns.map(({kind}, c) => cellXml(`${columnName(c)}${r + 2}`, kind, row[c] ?? null)))),
    ...(note ? clean(note).split('\n') : []).map((text, index) => {
      const number = rows.length + 3 + index;
      return rowXml(number, [textCell(`A${number}`, STYLE.附注, text)]);
    }),
  ];
  return `${HEAD}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0">`
    + '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/>'
    + `</sheetView></sheetViews>${cols && `<cols>${cols}</cols>`}<sheetData>${lines.join('')}</sheetData></worksheet>`;
}

// Excel 不让用的字符换掉；不分大小写也不能重名
function sheetNames(sheets: Sheet[]): string[] {
  const used = new Set<string>();
  return sheets.map(({name}) => {
    const base = clean(name).replace(/[\\/:*?[\]\n\t]/g, '_').replace(/^'+|'+$/g, '').trim() || '表';
    for (let n = 1; ; n++) {
      const tail = n === 1 ? '' : ` (${n})`;
      const found = base.slice(0, MAX_NAME - tail.length).toWellFormed() + tail;
      if (used.has(found.toLowerCase())) continue;
      used.add(found.toLowerCase());
      return found;
    }
  });
}

const relations = (items: [type: string, target: string][]) =>
  `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.map(([type, target], index) =>
    `<Relationship Id="rId${index + 1}" Type="${RELATIONS}/${type}" Target="${target}"/>`).join('')}</Relationships>`;

function pack(sheets: Sheet[]): Uint8Array {
  const files = sheets.map((_, index) => `worksheets/sheet${index + 1}.xml`);
  const type = (part: string, kind: string) =>
    `<Override PartName="/xl/${part}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${kind}+xml"/>`;
  const parts: Record<string, string> = {
    '[Content_Types].xml': `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + `${type('workbook.xml', 'sheet.main')}${type('styles.xml', 'styles')}${files.map(file => type(file, 'worksheet')).join('')}</Types>`,
    '_rels/.rels': relations([['officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${RELATIONS}"><sheets>${sheetNames(sheets).map((name, index) =>
      `<sheet name="${escape(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': relations([...files.map((file): [string, string] => ['worksheet', file]), ['styles', 'styles.xml']]),
    'xl/styles.xml': STYLES,
  };
  files.forEach((file, index) => { parts[`xl/${file}`] = sheetXml(sheets[index]!); });
  return zipSync(Object.fromEntries(Object.entries(parts).map(([name, xml]) => [name, strToU8(xml)])));
}

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException).code ?? '';
const isFile = (file: string) => fs.stat(file).then(stat => stat.isFile(), () => false);
const notExported = (error: unknown, why: string) =>
  new ApiError('blocked', codeOf(error) === 'ENOSPC' ? '硬盘满了，没有导出。请清出一点空间，或者换个地方存。' : why);

// 先写在旁边再改名：写到一半出了事，原来那份还是好的
export async function writeXlsx(file: string, sheets: Sheet[]): Promise<void> {
  const data = pack(sheets);
  const temp = path.join(path.dirname(file), `导出中-${randomUUID()}.tmp`);
  try {
    await fs.writeFile(temp, data, {flag: 'wx', flush: true});
  } catch (error) {
    await discard(temp);
    throw notExported(error, '这个文件夹里写不进东西，没有导出。请换个地方存。');
  }
  try {
    await patiently(() => fs.rename(temp, file));
  } catch (error) {
    await discard(temp);
    const held = ['EBUSY', 'EPERM', 'EACCES'].includes(codeOf(error)) && await isFile(file);
    throw notExported(error, held
      ? '原来的那份换不掉：它可能正在 Excel 里打开着，或者设成了只读。请关掉它再导出，或者换个名字存。原来那份没有动。'
      : '没有导出：表格写好了，但是放不到选的位置。请换个名字，或者换个地方存。');
  }
}

const discard = (temp: string) => patiently(() => fs.rm(temp, {force: true})).catch(() => {});
