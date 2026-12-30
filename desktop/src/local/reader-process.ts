// 在单独的进程里读文件：坏文件、特别大的文件只影响那个进程，应用照常。
// 取字和出图各用一个进程，取字再久，看页面图也不用等
import {fork} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {ApiError} from '../core/errors.ts';
import type {Extraction, Page, Picture} from './extract/index.ts';
import type {Answer, Request} from './extract/messages.ts';

const EXTRACT_MS = 5 * 60_000;
const RENDER_MS = 30_000;
const START_MS = 30_000;
const IDLE_MS = 60_000; // 闲这么久就关掉，把内存还给系统；下次要用时再开

export type Reader = {
  extract(path: string, name: string): Promise<Extraction>;
  render(path: string, name: string, page: number, maxSide: number): Promise<Picture>;
  close(): Promise<void>;
};

// 一个读文件的进程。消息要能原样复制过去（structured clone），不能只支持 JSON
export type ReaderChild = {
  send(message: unknown): void;
  onMessage(listener: (message: unknown) => void): void;
  onExit(listener: () => void): void;
  kill(): void;
};

export type ReaderOptions = {
  timeoutMs?: number;
  idleMs?: number;
  script?: string; // 进程里跑的脚本 extract/child
  pdfData?: string; // 装着 pdf.js 的 cmaps、standard_fonts、wasm 的文件夹
  start?: (script: string) => ReaderChild;
};

export function startChild(script: string, execArgv: string[] = []): ReaderChild {
  const child = fork(script, [], {serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'], execArgv});
  child.on('error', () => {}); // 开不起来或发不出去，后面都会有 exit
  return {
    send: message => { child.send(message as object, () => {}); },
    onMessage: listener => { child.on('message', listener); },
    onExit: listener => { child.once('exit', listener); },
    kill: () => { child.kill('SIGKILL'); },
  };
}

type Ending = '超时' | '退出' | '没启动' | '关了';
type Job = {request: Request; timeoutMs: number; answer(message: Answer): void; end(why: Ending): void};
// job 是已经交给它的那份
type Running = {child: ReaderChild; ready: boolean; job: Job | null; ending: Ending | null; exited: Promise<void>};

const CLOSED = () => new ApiError('blocked', '读文件的程序已经关了。');
const NOT_STARTED = () => new ApiError('blocked', '读文件的程序没有启动。请重新打开应用；还不行就重新安装。');

// 一个进程，一次做一件，其余排队
function openLane(start: () => ReaderChild, pdfData: string | null, idleMs: number) {
  const queue: Job[] = [];
  let job: Job | null = null;
  let running: Running | null = null;
  let timer: NodeJS.Timeout | undefined;
  let closed = false;

  function stop(target: Running, ending: Ending): void {
    target.ending ??= ending;
    target.child.kill();
  }

  function finish(done: (job: Job) => void): void {
    const current = job;
    clearTimeout(timer);
    job = null;
    if (current) done(current);
    next();
  }

  function launch(): void {
    let child: ReaderChild;
    try {
      child = start();
    } catch {
      return finish(current => current.end('没启动'));
    }
    const exit = Promise.withResolvers<void>();
    const own: Running = {child, ready: false, job: null, ending: null, exited: exit.promise};
    running = own;
    child.onMessage(message => {
      if (running !== own || own.ending) return;
      const answer = message as Answer;
      if (answer.type === 'ready') {
        own.ready = true;
        clearTimeout(timer);
        if (job) send(own, job);
      } else if (job && 'id' in job.request && job.request.id === answer.id) {
        job.answer(answer);
        if (answer.type !== 'pages') finish(() => {});
      }
    });
    child.onExit(() => {
      exit.resolve();
      if (running !== own) return;
      running = null;
      if (!job) return;
      if (!own.ready) finish(current => current.end('没启动'));
      else if (own.job === job) finish(current => current.end(own.ending ?? '退出'));
      else launch(); // 闲得久正要关，又来了新的
    });
    timer = setTimeout(() => stop(own, '没启动'), START_MS);
    child.send({type: 'setup', pdfData} satisfies Request);
  }

  function send(target: Running, current: Job): void {
    target.job = current;
    timer = setTimeout(() => stop(target, '超时'), current.timeoutMs);
    target.child.send(current.request);
  }

  function next(): void {
    if (job || closed) return;
    clearTimeout(timer);
    job = queue.shift() ?? null;
    if (job) {
      if (!running) launch();
      else if (running.ending === null) send(running, job); // 正在关的，等它退出再开新的
    } else if (running) {
      const idle = running;
      timer = setTimeout(() => stop(idle, '退出'), idleMs);
      timer.unref();
    }
  }

  return {
    add(added: Job): void {
      if (closed) return added.end('关了');
      queue.push(added);
      next();
    },
    async close(): Promise<void> {
      closed = true;
      clearTimeout(timer);
      const waiting = [...(job ? [job] : []), ...queue.splice(0)];
      job = null;
      for (const item of waiting) item.end('关了');
      if (!running) return;
      stop(running, '关了');
      await running.exited;
    },
  };
}

export function startReader(options: ReaderOptions = {}): Reader {
  const script = options.script ?? fileURLToPath(new URL('./extract/child.ts', import.meta.url));
  const start = () => (options.start ?? startChild)(script);
  const lane = () => openLane(start, options.pdfData ?? null, options.idleMs ?? IDLE_MS);
  const [forText, forPictures] = [lane(), lane()];
  let lastId = 0;

  return {
    extract: (path, name) => new Promise((resolve, reject) => {
      const pages: Page[] = [];
      const cannot = (reason: string) => resolve({state: '读不了', unit: null, pages: [], reason});
      forText.add({request: {type: 'extract', id: ++lastId, path, name}, timeoutMs: options.timeoutMs ?? EXTRACT_MS,
        answer(message) {
          if (message.type === 'pages') for (const page of message.pages) pages.push(page);
          else if (message.type === 'extracted') resolve({...message.result, pages: message.result.unit === null ? [] : pages});
        },
        end(why) {
          if (why === '关了') reject(CLOSED());
          else if (why === '没启动') reject(NOT_STARTED());
          else cannot(why === '超时' ? '读得太久，已经停下。请拆成几份再导入' : '读的时候出了问题，已经跳过');
        }});
    }),
    render: (path, name, page, maxSide) => new Promise((resolve, reject) => {
      forPictures.add({request: {type: 'render', id: ++lastId, path, name, page, maxSide}, timeoutMs: Math.min(options.timeoutMs ?? RENDER_MS, RENDER_MS),
        answer(message) {
          if (message.type === 'rendered') resolve(message.picture);
          else if (message.type === 'failed') reject(new ApiError('invalid', message.message));
        },
        end(why) {
          if (why === '关了') reject(CLOSED());
          else if (why === '没启动') reject(NOT_STARTED());
          else reject(new ApiError('invalid', why === '超时' ? '这一页太复杂，画得太久，已经停下。' : '这一页显示不出来。'));
        }});
    }),
    close: async () => {
      await Promise.all([forText.close(), forPictures.close()]);
    },
  };
}
