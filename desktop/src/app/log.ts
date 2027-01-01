// 日志：一天一个文件，留 7 天。报错的原文可能带着资料内容，不写；只写是哪一种错、出在代码的哪里
import {appendFileSync, mkdirSync, readdirSync, rmSync} from 'node:fs';
import path from 'node:path';
import {ApiError} from '../core/errors.ts';

const KEEP_DAYS = 7;
const DAY_MS = 24 * 60 * 60_000;

export type Log = {note(text: string): void; error(what: string, error: unknown): void};

// 位置里可能有空格，分不清到哪里为止，所以一直去到这一行或引号的末尾
const PLACE = /(?:file:\/\/|[A-Za-z]:[\\/]|\\\\|(?<![\w.])\/(?=[^\s/]))[^\n"'“”]*/g;
const SECRET = /[\w+/=~.-]{24,}/g;
export const clean = (text: string) => text.replace(PLACE, '[位置]').replace(SECRET, '[略]');

// 自己写的说明照写；别的只写哪一种错，加上它经过的几处代码。代码的位置只留文件名和行号
function traceOf(error: unknown): string {
  if (error instanceof ApiError) return `${error.code} ${error.message}`;
  const {name, code, stack} = (error ?? {}) as {name?: unknown; code?: unknown; stack?: unknown};
  const lines = String(stack ?? '').split('\n').flatMap(line => /^\s+at .*?([\w.-]+:\d+):\d+\)?$/.exec(line)?.[1] ?? []);
  return [name ?? typeof error, code, lines.slice(0, 8).join(' < ')].filter(Boolean).join(' ');
}

// sv-SE 的写法是 2026-01-06 09:30:05
const localTime = (now: Date) => now.toLocaleString('sv-SE');
const dayOf = (now: Date) => localTime(now).slice(0, 10);

export function openLog(folder: string, now = () => new Date()): Log {
  let today = '';

  function clearOld(): void {
    mkdirSync(folder, {recursive: true});
    const oldest = dayOf(new Date(now().getTime() - (KEEP_DAYS - 1) * DAY_MS));
    for (const name of readdirSync(folder)) {
      if (/^\d{4}-\d{2}-\d{2}\.log$/.test(name) && name.slice(0, 10) < oldest) rmSync(path.join(folder, name), {force: true});
    }
  }

  function note(text: string): void {
    const at = now();
    try {
      if (today !== dayOf(at)) {
        today = dayOf(at);
        clearOld();
      }
      appendFileSync(path.join(folder, `${today}.log`), `${localTime(at)} ${clean(text)}\n`);
    } catch {
      // 写不了日志，不耽误用
    }
  }

  return {note, error: (what, error) => note(`${what}：${traceOf(error)}`)};
}
