// 从一份文件里取出每页文字，或者画出一页。只读，不改原文件
import path from 'node:path';
import {ApiError} from '../../core/errors.ts';
import {isFileError, MAX_PAGES, MAX_TEXT, REASONS, Unreadable} from './common.ts';
import type {Extraction, FoundPage, Page, Unit} from './common.ts';
import {readDocx} from './docx.ts';
import {readImage, renderImage} from './image.ts';
import type {Picture} from './image.ts';
import {readPdf, renderPdf} from './pdf.ts';
import {readPlain} from './plain.ts';
import {readPptx} from './pptx.ts';
import {readXlsx} from './xlsx.ts';

export type {Extraction, Page, Picture};

// 取字的规则改了就加 1，存着的文字会重新读
export const EXTRACT_VERSION: number = 1;

type Format = {unit: Unit; read(file: string): AsyncGenerator<FoundPage>;
  render?(file: string, page: number, maxSide: number): Promise<Picture>};

const PDF: Format = {unit: '页', read: readPdf, render: renderPdf};
const IMAGE: Format = {unit: '页', read: readImage, render: renderImage};
const DOCX: Format = {unit: '段', read: readDocx};
const PPTX: Format = {unit: '张', read: readPptx};
const XLSX: Format = {unit: '工作表', read: readXlsx};
const PLAIN: Format = {unit: '段', read: readPlain};

// 带宏的和放映用的，里面是一样的；宏不会运行
const FORMATS: Record<string, Format> = {
  '.pdf': PDF, '.png': IMAGE, '.jpg': IMAGE, '.jpeg': IMAGE, '.webp': IMAGE, '.docx': DOCX, '.docm': DOCX,
  '.pptx': PPTX, '.pptm': PPTX, '.ppsx': PPTX, '.xlsx': XLSX, '.xlsm': XLSX, '.txt': PLAIN, '.md': PLAIN, '.csv': PLAIN,
};
const OLD_FORMATS = ['.doc', '.xls', '.ppt'];

const extensionOf = (name: string) => path.extname(name).toLowerCase();

function reasonFor(error: unknown): string {
  if (error instanceof Unreadable) return error.message;
  return isFileError(error) ? REASONS.gone : REASONS.broken;
}

// 有的 PDF 把常用字存成长得一样的部首字，不换回来就搜不到“停车”“工程”
const RADICALS = '⺠民⻁虎⻄西⻅见⻆角⻉贝⻋车⻑長⻓长⻔门⻘青⻙韦⻚页⻛风⻜飞⻝食⻢马⻣骨⻤鬼⻥鱼⻦鸟⻧卤⻨麦⻩黄⻬齐⻮齿⻰龙⻳龟';
const SAME_LOOK = new Map(Array.from({length: RADICALS.length / 2}, (_, index) => [RADICALS[index * 2]!, RADICALS[index * 2 + 1]!]));

function tidy(text: string): string {
  return text.toWellFormed()
    .replace(/[\u2e80-\u2fdf\uf900-\ufaff]/g, char => SAME_LOOK.get(char) ?? char.normalize('NFKC'))
    .replace(/\r\n?/g, '\n').replace(/[\0-\x08\v\f\x0e-\x1f\x7f\u00ad\u200b\ufeff]/g, '').replaceAll('\u00a0', ' ')
    .split('\n').map(line => line.trimEnd()).join('\n');
}

const notRead = (state: '未读' | '读不了', reason: string) => ({state, unit: null, reason});

function summary(unit: Unit, count: number, scanned: number, failed: number[], hasText: boolean): Omit<Extraction, 'pages'> {
  if (!count) return {state: '已读', unit, reason: '里面没有文字'};
  if (failed.length === count) return notRead('读不了', REASONS.broken);
  const counted = unit === '工作表' ? '张工作表' : unit;
  const list = `${failed.slice(0, 10).join('、')}${failed.length > 10 ? ' 等' : ''}`;
  // PDF 的目录坏在这里时，后面的页连有没有都不知道
  const more = unit === '页' && failed.at(-1) === count ? '，后面可能还缺页' : '';
  const missed = failed.length ? `有 ${failed.length} ${counted}读不出来：第 ${list} ${counted}${more}` : null;
  if (scanned === count) return {state: '扫描件', unit, reason: missed ?? '是图片，搜不到文字'};
  return {state: '已读', unit, reason: missed ?? (hasText ? null : '里面没有文字')};
}

// 读出一页交一页，最后给结论。结论是“读不了”时，前面交出的页都不算
export async function extractPages(file: string, name: string, onPage: (page: Page) => void): Promise<Omit<Extraction, 'pages'>> {
  const extension = extensionOf(name);
  if (OLD_FORMATS.includes(extension)) return notRead('未读', '旧格式，请另存为新格式后再导入');
  const format = FORMATS[extension];
  if (!format) return notRead('未读', '应用不会读这种文件');
  let count = 0;
  let scanned = 0;
  let size = 0;
  let hasText = false;
  const failed: number[] = [];
  try {
    for await (const found of format.read(file)) {
      if (++count > MAX_PAGES) throw new Unreadable(REASONS.tooLong);
      const text = tidy(found.text);
      size += text.length;
      hasText ||= text.trim() !== '';
      if (size > MAX_TEXT) throw new Unreadable(REASONS.tooLong);
      if (found.scanned) scanned++;
      if (found.failed) failed.push(count);
      onPage({n: count, label: tidy(found.label), text, scanned: found.scanned});
    }
  } catch (error) {
    return notRead('读不了', reasonFor(error));
  }
  return summary(format.unit, count, scanned, failed, hasText);
}

export async function extractFile(file: string, name: string): Promise<Extraction> {
  const pages: Page[] = [];
  const result = await extractPages(file, name, page => { pages.push(page); });
  return {...result, pages: result.unit === null ? [] : pages};
}

export async function renderPage(file: string, name: string, page: number, maxSide: number): Promise<Picture> {
  const render = FORMATS[extensionOf(name)]?.render;
  if (!render) throw new ApiError('invalid', '这种文件没有页面图。');
  try {
    return await render(file, page, Math.max(1, Math.floor(maxSide)));
  } catch (error) {
    throw new ApiError('invalid', `这一页显示不出来：${reasonFor(error)}。`);
  }
}
