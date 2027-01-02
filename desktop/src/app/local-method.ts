// 本机方法的写法：要填什么、做什么，和几个本机方法文件都用的东西
import {z} from 'zod';
import {ApiError} from '../core/errors.ts';
import type {Client} from '../core/service.ts';
import type {Importer} from '../local/import.ts';
import type {Library} from '../local/library.ts';

// 用户写过名字、看过说明以后才有
export type Desk = {userId: string; client: Client; library: Library; importer: Importer};

// 要 Electron 做的事。测试里换成假的
export type Desktop = {
  chooseFolder(): Promise<string | null>;
  chooseFiles(what: '文件' | '文件夹'): Promise<string[]>;
  open(file: string): Promise<boolean>; // 用本机程序打开，返回打开了没有
  showInFolder(file: string): void;
  saveFile(name: string): Promise<string | null>; // 问存在哪里，name 是建议的名字。返回选的位置，取消了是 null
};

export const text = z.string().trim().min(1);
export const project = {project_id: text};

export type Def = {input: z.ZodType; early: boolean; holds: boolean; run(input: any): Promise<unknown> | unknown};
// early：还没写名字也能用。holds：做的时候开着用户的原文，或者正在写东西，关应用要等它
export const method = <T extends z.ZodRawShape>(shape: T, run: (input: z.infer<z.ZodObject<T, z.core.$strict>>) => Promise<unknown> | unknown,
  {early = false, holds = false} = {}): Def => ({input: z.strictObject(shape), run, early, holds});

export function readInput(def: Def, input: unknown): unknown {
  const parsed = def.input.safeParse(input);
  if (parsed.success) return parsed.data;
  const own = parsed.error.issues.find(issue => /^[\u4e00-\u9fff].*。$/.test(issue.message)); // 自己写的说明，不是默认的英文
  throw new ApiError('invalid', own?.message ?? '填写的内容不对，请检查后再试。',
    {fields: [...new Set(parsed.error.issues.map(issue => issue.path.join('.')))].filter(Boolean)});
}
