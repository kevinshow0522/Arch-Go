// PDF：用 pdf.js 取字和出图。用到哪里读哪里，文件内容在内存里最多只有一份
import fs from 'node:fs/promises';
import type {FileHandle} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import type {PDFDocumentProxy} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {isFileError, MAX_PAGES, REASONS, Unreadable} from './common.ts';
import type {FoundPage} from './common.ts';
import type {Picture} from './image.ts';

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
  const tail = await handle.read(Buffer.alloc(TAIL), 0, TAIL, Math.max(0, size - TAIL));
  if (!tail.buffer.includes('%%EOF')) throw new Unreadable(REASONS.cut);
}

type OpenPdf = {document: PDFDocumentProxy;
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
      verbosity: pdfjs.VerbosityLevel.ERRORS});
    task = loading;
    const document = await wait(loading.promise).catch(error => {
      throw error?.name === 'PasswordException' ? new Unreadable(REASONS.locked) : error;
    });
    return {document, wait, close};
  } catch (error) {
    await close();
    throw error;
  }
}

async function pageText(pdf: OpenPdf, number: number): Promise<string> {
  const page = await pdf.wait(pdf.document.getPage(number));
  try {
    const {items} = await pdf.wait(page.getTextContent());
    let text = '';
    for (const item of items) if ('str' in item) text += item.str + (item.hasEOL ? '\n' : '');
    return text.trim();
  } finally {
    page.cleanup();
  }
}

export async function* readPdf(file: string): AsyncGenerator<FoundPage> {
  const pdf = await openPdf(file);
  try {
    const count = pdf.document.numPages;
    if (count > MAX_PAGES) throw new Unreadable(REASONS.tooLong);
    for (let number = 1; number <= count; number++) {
      const label = `第 ${number} 页`;
      try {
        const text = await pageText(pdf, number);
        yield {label, text, scanned: text.replace(/\s/g, '').length < FEWEST_LETTERS};
      } catch (error) {
        if (isFileError(error) || error instanceof Unreadable) throw error;
        yield {label, text: '', scanned: true, failed: true};
      }
    }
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
