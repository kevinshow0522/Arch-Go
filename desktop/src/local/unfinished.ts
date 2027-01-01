// 没导完的清单。一批开始前先把整批存下来，做完一份记一行，有了结果就删掉；应用中途没了，清单还在。
// 存在应用数据里，不进项目库：里面有文件在本机的位置
import {randomUUID} from 'node:crypto';
import {appendFileSync, mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {readdir, readFile, rename} from 'node:fs/promises';
import path from 'node:path';
import {z} from 'zod';
import {ApiError} from '../core/errors.ts';
import type {ImportItem} from './import.ts';
import {patiently} from './patiently.ts';
import {isLeftover} from './workspace.ts';

const copyShape = z.object({rel_path: z.string(), sha256: z.string()});
const placedShape = copyShape.extend({name: z.string(), version: z.int()});
const itemShape = z.object({path: z.string(), size: z.number(), modified: z.number(),
  existing: z.string().nullable(), as: z.enum(['新的', '新版', '另一份'])});
const headShape = z.object({project_id: z.string(), versions: z.record(z.string(), z.int()), items: z.array(itemShape)});
const lineShape = z.union([z.object({done: z.int()}), z.object({copy: placedShape, of: z.int()}), z.object({dropped: z.literal(true)})]);

export type Copy = z.infer<typeof copyShape>;
// name 是要登记成哪份资料，version 是放的时候它最新是第几版，还没有就是 0
export type Placed = z.infer<typeof placedShape>;
type Line = z.infer<typeof lineShape>;
type Head = {project_id: string; items: ImportItem[]; versions: Record<string, number>};

export type Batch = {
  project_id: string;
  resumed: boolean; // 是上次留下的
  versions: Record<string, number>; // 开始时，要出新版的资料各自最新是第几版。名字是 sameName 的写法，没有的就是还没有这份资料
  puts: Placed[]; // 这一批放进“项目资料”的，做完了的也在，用来认哪几版是自己加的
  left: Map<number, ImportItem>; // 还没做完的，和它是第几份
  temps: Set<string>; // 复制时用过的临时文件，都可以删
  placed: Map<number, Placed>; // 第几份放进了“项目资料”、叫什么，不知道登记了没有。可能还没有放，也可能被用户动过
  copying(of: number, copy: Placed): void; // 放进去以前先记下
  done(index: number): void;
  drop(): void; // 不导了，只等把临时文件清掉
  remove(): void;
};

function openBatch(file: string, {project_id, versions, items}: Head, lines: Line[], resumed: boolean): Batch {
  const puts: Placed[] = [];
  const left = new Map(items.entries());
  const temps = new Set<string>();
  const placed = new Map<number, Placed>();

  function take(line: Line): void {
    if ('dropped' in line) left.clear();
    else if ('done' in line) {
      left.delete(line.done);
      placed.delete(line.done);
    } else if (isLeftover(path.posix.basename(line.copy.rel_path))) temps.add(line.copy.rel_path);
    else {
      puts.push(line.copy);
      placed.set(line.of, line.copy);
    }
  }
  lines.forEach(take);

  function add(line: Line): void {
    take(line);
    appendFileSync(file, `\n${JSON.stringify(line)}`); // 换行在前：前一行只写了一半，也不连累这一行
  }
  // 记不下也不要紧：做过的再做一次，会认出是“已有”
  function tryAdd(line: Line): void {
    try {
      add(line);
    } catch {
      // 同上
    }
  }
  return {
    project_id, resumed, versions, puts, left, temps, placed,
    copying: (of, copy) => add({copy, of}),
    done: index => tryAdd({done: index}),
    drop: () => tryAdd({dropped: true}),
    remove: () => rmSync(file, {force: true}),
  };
}

// 写到一半没了的、格式不对的，都当没有
function parse<T>(shape: z.ZodType<T>, text: string): T | null {
  try {
    return shape.parse(JSON.parse(text));
  } catch {
    return null;
  }
}

const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT';

export type Unfinished = ReturnType<typeof openUnfinished>;

// note 写进日志
export function openUnfinished(dataDir: string, note: (text: string) => void) {
  const folder = path.join(dataDir, 'importing');
  let last = 0; // 上一批是什么时候开始的

  return {
    start(project_id: string, items: ImportItem[], versions: Batch['versions']): Batch {
      last = Math.max(Date.now(), last + 1); // 同一刻开始的也分先后，重开后按这个排
      const file = path.join(folder, `${last}-${randomUUID()}.jsonl`);
      const head: Head = {project_id, items, versions};
      try {
        mkdirSync(folder, {recursive: true});
        writeFileSync(file, JSON.stringify(head), {flush: true});
      } catch {
        throw new ApiError('invalid', '没有开始导入：要导入的清单存不下来。请检查磁盘是不是满了，再试一次。');
      }
      return openBatch(file, head, [], false);
    },

    // 上次留下的，先开始的在前。现在读不出来的留着，下次再读；开头坏了的换个名字，以后不再读
    async read(): Promise<Batch[]> {
      let [unread, broken] = [0, 0];
      const attempt = <T>(work: () => Promise<T>): Promise<T | null> => patiently(work).catch(error => {
        if (!missing(error)) unread++;
        return null;
      });
      const names = (await attempt(() => readdir(folder)) ?? []).filter(name => name.endsWith('.jsonl')).sort();
      const found = await Promise.all(names.map(async name => {
        const file = path.join(folder, name);
        const text = await attempt(() => readFile(file, 'utf8'));
        if (text === null) return null;
        const [head = '', ...lines] = text.split('\n');
        const batch = parse(headShape, head);
        if (batch) return openBatch(file, batch, lines.flatMap(line => parse(lineShape, line) ?? []), true);
        broken++;
        await patiently(() => rename(file, `${file}.坏了`)).catch(() => {}); // 换不了，下次再换
        return null;
      }));
      if (unread) note(`有 ${unread} 份没导完的清单现在读不出来，下次打开再读`);
      if (broken) note(`有 ${broken} 份没导完的清单坏了，读不懂，放在一边`);
      return found.filter(batch => batch !== null);
    },
  };
}
