// 单独的读文件进程里跑的代码，由 reader-process.ts 启动，不要在别处引用。
// 第一句要在载入 pdf.js 之前：Electron 的进程带着 type，pdf.js 会以为自己在网页里
Object.defineProperty(process, 'type', {value: undefined, configurable: true});

import {ApiError} from '../../core/errors.ts';
import {extractPages, renderPage} from './index.ts';
import type {Page} from './index.ts';
import type {Answer, Request} from './messages.ts';
import {checkPdfTools, usePdfData} from './pdf.ts';

const BATCH = 1_000_000; // 攒到这么多字发一次

// Electron 的 utilityProcess 用 parentPort，普通子进程用 process.send，消息内容一样
type Port = {on(event: 'message', listener: (event: {data: unknown}) => void): void; postMessage(message: unknown): void};
const port = (process as unknown as {parentPort?: Port}).parentPort;

function send(answer: Answer): void {
  if (port) port.postMessage(answer);
  else process.send!(answer);
}

async function extract(id: number, file: string, name: string): Promise<void> {
  let pages: Page[] = [];
  let size = 0;
  const flush = () => {
    if (pages.length) send({type: 'pages', id, pages});
    pages = [];
    size = 0;
  };
  const result = await extractPages(file, name, page => {
    pages.push(page);
    size += page.text.length;
    if (size >= BATCH) flush();
  });
  flush();
  send({type: 'extracted', id, result});
}

async function render(id: number, file: string, name: string, page: number, maxSide: number): Promise<void> {
  try {
    send({type: 'rendered', id, picture: await renderPage(file, name, page, maxSide)});
  } catch (error) {
    send({type: 'failed', id, message: error instanceof ApiError ? error.message : '这一页显示不出来。'});
  }
}

async function answer(request: Request): Promise<void> {
  if (request.type === 'setup') {
    if (request.pdfData !== null) usePdfData(request.pdfData);
    await checkPdfTools();
    send({type: 'ready'});
  } else if (request.type === 'extract') {
    await extract(request.id, request.path, request.name);
  } else {
    await render(request.id, request.path, request.name, request.page, request.maxSide);
  }
}

// pdf.js 读坏了的 PDF 时，有的错没人接。不管它，别的页还能读出来
process.on('unhandledRejection', () => {});

// 准备不成、或者出了意料外的错，就退出，由主进程处理
const receive = (request: unknown) => {
  answer(request as Request).catch(() => process.exit(1));
};
if (port) {
  port.on('message', event => receive(event.data));
} else {
  process.on('message', receive);
  process.on('disconnect', () => process.exit());
}
