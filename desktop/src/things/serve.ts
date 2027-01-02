// 计算的进程里跑的：收到要算什么，算好了送回去
import {ApiError} from '../core/errors.ts';
import {listen, send} from '../local/child-port.ts';
import {MATERIALS} from '../local/workspace.ts';
import type {Answer, Request} from './messages.ts';
import type {Files, Thing} from './thing.ts';

// 同一个位置有几种写法：斜杠朝哪边、写几个，Windows 上大小写也不分
const spelled = (value: unknown) => (JSON.stringify(value) ?? '').replace(/(?:\\\\|\/)+/g, '/').toLowerCase();

// 本机位置不能出现在结果、问题和报错里。文件都在项目文件夹的“项目资料”里，所以看有没有带着这个项目文件夹。
// 项目文件夹就是一个盘的，只看“项目资料”：光一个“d:”，平常的字里也会有
export function carriesPlace(value: unknown, files: Files): boolean {
  const shown = spelled(value);
  return Object.values(files).flat().some(file => {
    const place = spelled(file.path).slice(1, -1);
    const [, project] = new RegExp(`^(.+?/.+?)/${MATERIALS}/`).exec(place) ?? [];
    return shown.includes(project ?? place.slice(0, place.lastIndexOf('/')));
  });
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
