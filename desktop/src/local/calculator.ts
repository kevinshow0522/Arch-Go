// 在单独的进程里算：一张 100 MB 的图纸要读很久，不能让窗口跟着卡住。一次算一件，其余排队
import {fileURLToPath} from 'node:url';
import {ApiError} from '../core/errors.ts';
import type {Json} from '../core/errors.ts';
import type {Answer, Request, Trouble} from '../things/messages.ts';
import type {Ask, Files, Run} from '../things/thing.ts';
import {openLane, startChild} from './reader-process.ts';
import type {Ending, ReaderOptions} from './reader-process.ts';

const WORK_MS = 5 * 60_000;

type Choices = Record<string, Json>;
// stop 是中途不要了，报的错是 stopped()
export type Calculator = {
  look(module_id: string, files: Files, setup: Choices, stop?: AbortSignal): Promise<{found: any; asks: Ask[]}>;
  run(module_id: string, files: Files, setup: Choices, stop?: AbortSignal): Promise<Run>;
  close(): Promise<void>;
};

export type CalculatorOptions = Omit<ReaderOptions, 'pdfData'> & {onTrouble?(trouble: Trouble): void}; // onTrouble：没算成是哪一种，写日志用

const NOT_DONE = '没有算成，也没有存结果。请再试一次；还不行，可能是资料里有应用认不出的内容。';
const TROUBLES: Ending[] = ['超时', '退出', '没启动']; // 停了、关了是有意的，不算出事
const WHY: Record<Ending, string> = {
  超时: '算得太久，已经停下，没有存结果。请把资料拆小一点再试。',
  退出: NOT_DONE,
  没启动: '计算的程序没有启动。请重新打开应用；还不行就重新安装。',
  关了: '计算的程序已经关了。',
  停了: '已经停下，这次没有存结果。',
};
// 中途不要了，窗口看 details.stopped 就知道不用当成出错
export const stopped = () => new ApiError('blocked', WHY.停了, {stopped: true});

export function startCalculator({script, start = startChild, timeoutMs = WORK_MS, idleMs, onTrouble}: CalculatorOptions = {}): Calculator {
  const file = script ?? fileURLToPath(new URL('../things/child.ts', import.meta.url));
  const lane = openLane<Answer>(() => start(file), {type: 'setup'} satisfies Request, idleMs);
  let lastId = 0;

  const ask = (type: 'look' | 'run') => (module_id: string, files: Files, setup: Choices, stop?: AbortSignal) => new Promise<any>((resolve, reject) => {
    const end = (why: Ending) => {
      if (TROUBLES.includes(why)) onTrouble?.({name: why});
      reject(why === '停了' ? stopped() : new ApiError('blocked', WHY[why]));
    };
    if (stop?.aborted) return end('停了');
    const cancel = lane.add({request: {type, id: ++lastId, module_id, files, setup} satisfies Request, timeoutMs, end,
      answer(message) {
        if (message.type === 'done') return resolve(message.value);
        if (message.type !== 'failed') return;
        if (message.trouble) onTrouble?.(message.trouble);
        reject(message.message === null ? new ApiError('blocked', NOT_DONE) : new ApiError('invalid', message.message));
      }});
    stop?.addEventListener('abort', cancel, {once: true});
  });

  return {look: ask('look'), run: ask('run'), close: lane.close};
}
