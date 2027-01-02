// 主进程和计算进程之间的消息。都是普通数据，能原样复制过去
import type {Json} from '../core/errors.ts';
import type {Files} from './thing.ts';

export type Request =
  | {type: 'setup'}
  | {type: 'look' | 'run'; id: number; module_id: string; files: Files; setup: Record<string, Json>};

// message 是给人看的；trouble 是意料外的错，只写进日志。name 是哪一种，进程没了、算得太久的也记
export type Trouble = {name: string; code?: unknown; stack?: string};
export type Answer =
  | {type: 'ready'}
  | {type: 'done'; id: number; value: any}
  | {type: 'failed'; id: number; message: string | null; trouble?: Trouble};
