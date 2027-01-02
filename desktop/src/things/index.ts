// 软件会算的事。算的进程和主进程用同一份名单，加一件事就在这里加一个
import type {Thing} from './thing.ts';

export const THINGS: Thing<any, any>[] = [];
