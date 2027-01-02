// 计算的进程里跑的：收到要算什么，算好了送回去
import path from 'node:path';
import {ApiError} from '../core/errors.ts';
import {listen, send} from '../local/child-port.ts';
import type {Answer, Request} from './messages.ts';
import type {Files, Thing} from './thing.ts';

// 本机位置不能出现在结果、问题和报错里。文件都在项目文件夹里，所以看有没有带着它们的文件夹
function carriesPlace(value: unknown, files: Files): boolean {
  const shown = JSON.stringify(value) ?? '';
  return Object.values(files).flat().some(file => shown.includes(JSON.stringify(path.dirname(file.path)).slice(1, -1)));
}

async function work(things: Thing<any, any>[], {type, id, module_id, files, setup}: Exclude<Request, {type: 'setup'}>): Promise<Answer> {
  try {
    const value = await things.find(thing => thing.module_id === module_id)![type](files, setup);
    if (carriesPlace(value, files)) throw new Error('带着本机位置');
    return {type: 'done', id, value};
  } catch (error) {
    if (error instanceof ApiError && !carriesPlace(error.message, files)) return {type: 'failed', id, message: error.message};
    const {name, code, stack} = (error ?? {}) as NodeJS.ErrnoException;
    return {type: 'failed', id, message: null, trouble: {name: name ?? typeof error, code, stack}};
  }
}

export function serve(things: Thing<any, any>[]): void {
  listen(async (request: Request) => send(request.type === 'setup' ? {type: 'ready'} : await work(things, request)));
}
