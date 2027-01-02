// 一件由软件自己算的事：放什么进来、认不准的问什么、怎么算、导出什么表。
// 只管算：文件在哪里、选了什么进来，普通数据出去。不碰界面、数据库、Electron 和网络
import type {Json} from '../core/errors.ts';
import type {Result} from '../core/result-schema.ts';
import type {Sheet} from '../local/xlsx-write.ts';

export type LocalFile = {material_id: string; version: number; name: string; path: string}; // path 只用来打开，不能写进任何结果
export type Files = Record<string, LocalFile[]>; // 按放在哪一格分，没放的格是空的
export type Slot = {id: string; title: string; hint: string; extensions: string[]; required: boolean}; // extensions 写成 .xlsx 这样，小写
// 认不准、要问人的。suggested 是建议选哪个，没有就是 null
export type Ask = {id: string; question: string; why: string; options: {value: string; label: string; hint?: string}[]; suggested: string | null};
export type Run = {headline: string; result: Result; view: Json};

// Setup 是问题的回答：每个 Ask 的 id 对着选的 value。只有现在算数的：run 收到的，正好是这次 look 问的那些
export type Thing<Setup, Found> = {
  module_id: string;
  engine: {name: string; version: string}; // 算法改了，版本要跟着改
  slots: Slot[];
  // 一个问题的回答管哪几格：这几格里换了文件，就要重新问。[] 是换什么都还算数。没写的、返回 undefined 的、说了一个没有的格的，管所有的格。
  // 只看问题的编号，不看文件：重开应用以后，还没认就要用
  about?(ask: string): string[] | undefined;
  // 先认一遍，认不准的列成要问的。已经答了的照样列出来，用户还能改
  look(files: Files, setup: Partial<Setup>): Promise<{found: Found; asks: Ask[]}>;
  run(files: Files, setup: Setup): Promise<Run>;
  sheets(run: Run): Sheet[]; // 在主进程里跑。旧的几版也用现在这一份来导出，所以要认得以前的 view
};
