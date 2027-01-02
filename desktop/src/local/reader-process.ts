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
const CLOSE_MS = 2000; // 关闭时最多等进程这么久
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

export type Ending = '超时' | '退出' | '没启动' | '关了' | '停了';
type Message = {type: string; id?: number};
type Job<A> = {request: {id: number; [key: string]: unknown}; timeoutMs: number; answer(message: A): void; end(why: Ending): void};
type Running = {child: ReaderChild; ready: boolean};

const CLOSED = () => new ApiError('blocked', '读文件的程序已经关了。');
const NOT_STARTED = () => new ApiError('blocked', '读文件的程序没有启动。请重新打开应用；还不行就重新安装。');

// 一个进程，一次做一件，其余排队。setup 是进程开起来以后先告诉它的，它准备好了回 ready。
// 每一件要有一个回答；回 pages 是还有下文。计算也用它，见 calculator.ts
export function openLane<A extends Message>(start: () => ReaderChild, setup: unknown, idleMs = IDLE_MS) {
  const queue: Job<A>[] = [];
  const exits = new Set<Promise<void>>(); // 还没退出的进程，包括已经不要的
  let job: Job<A> | null = null;
  let running: Running | null = null;
  let timer: NodeJS.Timeout | undefined;
  let closed = false;

  // 不要这个进程了。不等它退出，有的怎么都关不掉
  function drop(): void {
    const old = running;
    running = null;
    old?.child.kill();
  }

  function finish(done: (job: Job<A>) => void): void {
    const current = job;
    clearTimeout(timer);
    job = null;
    if (current) done(current);
    next();
  }

  function giveUp(why: Ending): void {
    drop();
    finish(current => current.end(why));
  }

  function launch(): void {
    let child: ReaderChild;
    try {
      child = start();
    } catch {
      return giveUp('没启动');
    }
    const own: Running = {child, ready: false};
    running = own;
    const exit = Promise.withResolvers<void>();
    exits.add(exit.promise);
    child.onExit(() => {
      exits.delete(exit.promise);
      exit.resolve();
      if (running !== own) return;
      if (job) giveUp(own.ready ? '退出' : '没启动');
      else running = null;
    });
    child.onMessage(message => {
      if (running !== own) return;
      const answer = message as A;
      if (answer.type === 'ready') {
        own.ready = true;
        clearTimeout(timer);
        if (job) send(own, job);
      } else if (job && job.request.id === answer.id) {
        job.answer(answer);
        if (answer.type !== 'pages') finish(() => {});
      }
    });
    timer = setTimeout(() => giveUp('没启动'), START_MS);
    child.send(setup);
  }

  function send(target: Running, current: Job<A>): void {
    timer = setTimeout(() => giveUp('超时'), current.timeoutMs);
    target.child.send(current.request);
  }

  function next(): void {
    if (job || closed) return;
    clearTimeout(timer);
    job = queue.shift() ?? null;
    if (job) {
      if (running) send(running, job);
      else launch();
    } else if (running) {
      timer = setTimeout(drop, idleMs);
      timer.unref();
    }
  }

  return {
    // 返回的函数是中途不要了：正在做的连进程一起停，还在排队的不做了，做完了的没有影响
    add(added: Job<A>): () => void {
      if (closed) added.end('关了');
      else queue.push(added);
      next();
      return () => {
        if (job === added) return giveUp('停了');
        const at = queue.indexOf(added);
        if (at >= 0) queue.splice(at, 1)[0]!.end('停了');
      };
    },
    async close(): Promise<void> {
      closed = true;
      clearTimeout(timer);
      const waiting = [...(job ? [job] : []), ...queue.splice(0)];
      job = null;
      for (const item of waiting) item.end('关了');
      drop();
      const limit = Promise.withResolvers<void>();
      const wait = setTimeout(limit.resolve, CLOSE_MS);
      await Promise.race([Promise.all(exits), limit.promise]);
      clearTimeout(wait);
    },
  };
}

export function startReader(options: ReaderOptions = {}): Reader {
  const script = options.script ?? fileURLToPath(new URL('./extract/child.ts', import.meta.url));
  const start = () => (options.start ?? startChild)(script);
  const lane = () => openLane<Answer>(start, {type: 'setup', pdfData: options.pdfData ?? null} satisfies Request, options.idleMs);
  const [forText, forPictures] = [lane(), lane()];
  let lastId = 0;

  return {
    extract: (path, name) => new Promise((resolve, reject) => {
      const pages: Page[] = [];
      const cannot = (reason: string) => resolve({state: '读不了', unit: null, pages: [], reason, retry: true});
      forText.add({request: {type: 'extract', id: ++lastId, path, name} satisfies Request, timeoutMs: options.timeoutMs ?? EXTRACT_MS,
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
      forPictures.add({request: {type: 'render', id: ++lastId, path, name, page, maxSide} satisfies Request,
        timeoutMs: Math.min(options.timeoutMs ?? RENDER_MS, RENDER_MS),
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
