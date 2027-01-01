// 没导完的清单。一批开始前先把整批存下来，做完一份记一行，有了结果就删掉；应用中途没了，清单还在。
// 存在应用数据里，不进项目库：里面有文件在本机的位置
import {randomUUID} from 'node:crypto';
import {appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {ApiError} from '../core/errors.ts';
import type {ImportItem} from './import.ts';
import {patientlySync} from './patiently.ts';

export type Copy = {rel_path: string; sha256: string};
type Line = {done: number} | {copy: Copy; of: number} | {cleared: true} | {dropped: true};
type Head = {project_id: string; items: ImportItem[]};

export type Batch = {
  project_id: string;
  left: Map<number, ImportItem>; // 还没做完的，和它是第几份
  copies(): Copy[]; // 放进了“项目资料”、不知道登记了没有的
  copying(of: number, copy: Copy): void; // 放进去以前先记下
  done(index: number): void;
  cleared(): void; // copies 都清过了
  drop(): void; // 不导了，只等把 copies 清掉
  remove(): void;
};

function openBatch(file: string, {project_id, items}: Head, lines: Line[]): Batch {
  const left = new Map(items.entries());
  let copies: {copy: Copy; of: number}[] = [];

  function take(line: Line): void {
    if ('copy' in line) copies.push(line);
    else if ('cleared' in line) copies = [];
    else if ('dropped' in line) left.clear();
    else {
      left.delete(line.done);
      copies = copies.filter(({of}) => of !== line.done);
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
    project_id, left,
    copies: () => copies.map(({copy}) => copy),
    copying: (of, copy) => add({copy, of}),
    done: index => tryAdd({done: index}),
    cleared: () => tryAdd({cleared: true}),
    drop: () => tryAdd({dropped: true}),
    remove: () => rmSync(file, {force: true}),
  };
}

// 写到一半没了的，那一行读不懂，就当没有
function parse<T>(text: string): T[] {
  try {
    return [JSON.parse(text)];
  } catch {
    return [];
  }
}

export type Unfinished = ReturnType<typeof openUnfinished>;

export function openUnfinished(dataDir: string) {
  const folder = path.join(dataDir, 'importing');

  return {
    start(project_id: string, items: ImportItem[]): Batch {
      const file = path.join(folder, `${Date.now()}-${randomUUID()}.jsonl`);
      const head: Head = {project_id, items};
      try {
        mkdirSync(folder, {recursive: true});
        writeFileSync(file, JSON.stringify(head), {flush: true});
      } catch {
        throw new ApiError('invalid', '没有开始导入：要导入的清单存不下来。请检查磁盘是不是满了，再试一次。');
      }
      return openBatch(file, head, []);
    },

    // 上次留下的，先开始的在前。现在读不出来的留着，下次再读
    read(): Batch[] {
      const attempt = <T>(work: () => T[]): T[] => {
        try {
          return patientlySync(work);
        } catch {
          return [];
        }
      };
      return attempt(() => readdirSync(folder)).filter(name => name.endsWith('.jsonl')).sort().flatMap(name => {
        const file = path.join(folder, name);
        const [head = '', ...lines] = attempt(() => [readFileSync(file, 'utf8')]).join('').split('\n');
        return parse<Head>(head).map(found => openBatch(file, found, lines.flatMap(line => parse<Line>(line))));
      });
    },
  };
}
