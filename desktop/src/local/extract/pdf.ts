// PDF：用 pdf.js 取字和出图。用到哪里读哪里，文件内容在内存里最多只有一份
import fs from 'node:fs/promises';
import type {FileHandle} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import type {PDFDocumentProxy, PDFPageProxy} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {isOnlyThisPart, MAX_PAGES, optional, REASONS, Unreadable} from './common.ts';
import type {FoundPage} from './common.ts';
import type {Picture} from './image.ts';
import {joinItems} from './pdf-text.ts';
import {hasSymbols, readSymbols} from './symbols.ts';

const FEWEST_LETTERS = 10; // 少于这么多字的算扫描页
const TAIL = 4096;

// 装着 cmaps、standard_fonts、wasm 的文件夹：认没内嵌的中文字体、解某些图片要用
let dataFolder: string | null = null;
export function usePdfData(folder: string): void {
  dataFolder = folder;
}

function pdfData(): string {
  dataFolder ??= path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
  return dataFolder;
}

// 用到时才载入：它要先看清自己在什么样的进程里，见 child.ts
async function loadPdfjs() {
  // 先载入这个，pdf.js 就不用自己去找它在哪里
  // @ts-expect-error 这个文件没有类型说明，也用不着它的内容
  await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
  return import('pdfjs-dist/legacy/build/pdf.mjs');
}

// 缺了东西早点报错，不要等读到某份资料时算成资料坏了
export async function checkPdfTools(): Promise<void> {
  await loadPdfjs();
  await import('@napi-rs/canvas');
  for (const name of ['cmaps', 'standard_fonts', 'wasm']) await fs.access(path.join(pdfData(), name));
}

async function checkKind(handle: FileHandle, size: number): Promise<void> {
  if (size === 0) throw new Unreadable(REASONS.empty);
  const {buffer} = await handle.read(Buffer.alloc(1024), 0, 1024, 0);
  if (!buffer.includes('%PDF-')) throw new Unreadable(REASONS.wrongKind);
  // 没下载完的 PDF 也能打开，但后面的页是空的，会被当成扫描页
  const start = Math.max(0, await endOfContent(handle, size) - TAIL);
  const tail = await handle.read(Buffer.alloc(TAIL), 0, TAIL, start);
  if (!tail.buffer.includes('%%EOF')) throw new Unreadable(REASONS.cut);
}

// 有的程序在结尾后面垫很多零字节或空白，从后往前跳过
async function endOfContent(handle: FileHandle, size: number): Promise<number> {
  const block = Buffer.alloc(64 * 1024);
  for (let end = size; end > 0;) {
    const start = Math.max(0, end - block.length);
    const {bytesRead} = await handle.read(block, 0, end - start, start);
    const last = block.subarray(0, bytesRead).findLastIndex(byte => byte > 0x20);
    if (last >= 0) return start + last + 1;
    end = start;
  }
  return 0;
}

type OpenPdf = {document: PDFDocumentProxy;
  fonts: Map<string, string>; // pdf.js 起的编号 → 字体真正的名字，只记查过的
  // 等一件事做完；中途读不到文件（硬盘拔了）就报错，不会一直等
  wait<T>(work: Promise<T>): Promise<T>;
  close(): Promise<void>};

async function openPdf(file: string): Promise<OpenPdf> {
  const handle = await fs.open(file);
  let task: {destroy(): Promise<void>} | undefined;
  const close = async () => {
    await task?.destroy();
    await handle.close();
  };
  try {
    const {size} = await handle.stat();
    await checkKind(handle, size);
    const pdfjs = await loadPdfjs();
    const failure = Promise.withResolvers<never>();
    failure.promise.catch(() => {});
    const wait = <T>(work: Promise<T>) => Promise.race([failure.promise, work]);

    class FileRanges extends pdfjs.PDFDataRangeTransport {
      override requestDataRange(begin: number, end: number): void {
        const bytes = new Uint8Array(end - begin);
        handle.read(bytes, 0, bytes.length, begin).then(({bytesRead}) => {
          if (bytesRead < bytes.length) throw new Unreadable(REASONS.gone); // 读的时候文件变短了
          this.onDataRange(begin, bytes);
        }).catch(failure.reject);
      }
    }

    const data = `${pdfData()}/`;
    const loading = pdfjs.getDocument({range: new FileRanges(size, null), rangeChunkSize: 64 * 1024, disableAutoFetch: true,
      disableStream: true, cMapUrl: `${data}cmaps/`, standardFontDataUrl: `${data}standard_fonts/`, wasmUrl: `${data}wasm/`,
      fontExtraProperties: true, verbosity: pdfjs.VerbosityLevel.ERRORS});
    task = loading;
    const document = await wait(loading.promise).catch(error => {
      throw error?.name === 'PasswordException' ? new Unreadable(REASONS.locked) : error;
    });
    return {document, fonts: new Map(), wait, close};
  } catch (error) {
    await close();
    throw error;
  }
}

// 符号字体的字要知道字体名字才认得。查名字要把整页过一遍，所以只在遇到时查，每种字体查一次
async function readFontNames(pdf: OpenPdf, page: PDFPageProxy, wanted: string[]): Promise<void> {
  await pdf.wait(page.getOperatorList().catch(() => {})); // 查不到名字的，字还照样取
  for (const id of wanted) {
    pdf.fonts.set(id, page.commonObjs.has(id) ? page.commonObjs.get(id)?.name ?? '' : '');
  }
}

async function printedText(pdf: OpenPdf, page: PDFPageProxy): Promise<{text: string; isUnsure: boolean}> {
  const content = await pdf.wait(page.getTextContent());
  const items = content.items.filter(item => 'str' in item);
  const unknown = items.filter(item => hasSymbols(item.str) && !pdf.fonts.has(item.fontName)).map(item => item.fontName);
  if (unknown.length) await readFontNames(pdf, page, [...new Set(unknown)]);
  return joinItems(items.map(item => ({...item, str: readSymbols(item.str, pdf.fonts.get(item.fontName))})), content.styles);
}

type Annotation = {subtype?: string; contentsObj?: {str?: string}; textContent?: string[]; password?: boolean;
  fieldType?: string; fieldName?: string; alternativeText?: string; fieldValue?: unknown; checkBox?: boolean; radioButton?: boolean;
  options?: {exportValue: string; displayValue: string}[]};

// 填在表单里的：文字、选中的项；没勾的和密码框不要。
// 下拉框存的是内部的值，要换成页面上显示的字；单选存的只是内部名字，选项的字印在页面上，对不上是哪一项
function fieldText({fieldType, fieldName, alternativeText, fieldValue, password, checkBox, radioButton, options}: Annotation): string {
  if (password || (fieldType === 'Btn' && !checkBox && !radioButton)) return '';
  const shown = (value: string) => options?.find(option => option.exportValue === value)?.displayValue ?? value;
  const value = [fieldValue].flat().filter(item => typeof item === 'string').map(shown).join('、').trim();
  if (!value || (fieldType === 'Btn' && value === 'Off')) return '';
  return `${alternativeText || fieldName || '没有名字的格子'}：${
    checkBox ? '已勾选' : radioButton ? '选了一项，选的是哪项要看原页' : value}`;
}

// 批注和表单不在页面的文字里，单独存着
async function addedText(pdf: OpenPdf, page: PDFPageProxy, missed: Set<string>): Promise<string> {
  const notes: string[] = [];
  const fields: string[] = [];
  for (const item of await pdf.wait(page.getAnnotations()) as Annotation[]) {
    if (item.subtype === 'Link' || item.subtype === 'Popup') continue; // 弹出框里的字和它的批注是同一份
    if (item.subtype === 'FileAttachment') missed.add('附件');
    if (item.subtype === 'Widget') fields.push(fieldText(item));
    else notes.push((item.contentsObj?.str || item.textContent?.join('\n') || '').trim());
  }
  // 一组单选、同一格出现几次的，只写一遍
  const list = (title: string, lines: string[]) => (lines.length ? [title, ...new Set(lines)] : []);
  return [...list('批注：', notes.filter(Boolean)), ...list('表单：', fields.filter(Boolean))].join('\n');
}

export async function* readPdf(file: string, missed: Set<string>): AsyncGenerator<FoundPage> {
  const pdf = await openPdf(file);
  try {
    const count = pdf.document.numPages;
    if (count > MAX_PAGES) throw new Unreadable(REASONS.tooLong);
    for (let number = 1; number <= count; number++) {
      const label = `第 ${number} 页`;
      try {
        const page = await pdf.wait(pdf.document.getPage(number));
        const {text, isUnsure} = await printedText(pdf, page);
        const added = await optional(addedText(pdf, page, missed), '批注', missed) ?? '';
        page.cleanup();
        yield {label, text: [text, added].filter(Boolean).join('\n'), scanned: text.replace(/\s/g, '').length < FEWEST_LETTERS,
          ...(isUnsure && {unsure: true})};
      } catch (error) {
        if (!isOnlyThisPart(error)) throw error;
        yield {label, text: '', scanned: true, failed: true};
      }
    }
    if (await pdf.wait(pdf.document.getAttachments().catch(() => null))) missed.add('附件');
  } finally {
    await pdf.close();
  }
}

export async function renderPdf(file: string, number: number, maxSide: number): Promise<Picture> {
  const pdf = await openPdf(file);
  try {
    if (!Number.isInteger(number) || number < 1 || number > pdf.document.numPages) throw new Unreadable(REASONS.noPage);
    const page = await pdf.wait(pdf.document.getPage(number));
    const full = page.getViewport({scale: 1});
    const viewport = page.getViewport({scale: maxSide / Math.max(full.width, full.height)});
    const width = Math.max(1, Math.min(maxSide, Math.round(viewport.width)));
    const height = Math.max(1, Math.min(maxSide, Math.round(viewport.height)));
    const {createCanvas} = await import('@napi-rs/canvas');
    const canvas = createCanvas(width, height);
    await pdf.wait(page.render({canvas: canvas as unknown as HTMLCanvasElement, viewport}).promise);
    return {png: new Uint8Array(await canvas.encode('png')), width, height};
  } finally {
    await pdf.close();
  }
}
