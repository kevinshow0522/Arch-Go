// 本机的文字库 text.db：每份文件读出的文字、搜索、还没读的资料。
// 里面的东西都能从项目文件夹重新读出来，坏了就重建，不影响项目
import {randomUUID} from 'node:crypto';
import {mkdirSync, rmSync} from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {transaction} from '../core/database.ts';
import {ApiError} from '../core/errors.ts';
import {unitWord} from '../core/pages.ts';
import type {Pages} from '../core/pages.ts';
import type {Client} from '../core/service.ts';
import {REASONS} from './extract/common.ts';
import {EXTRACT_VERSION} from './extract/index.ts';
import type {Extraction, Page} from './extract/index.ts';
import type {Reader} from './reader-process.ts';
import type {Workspace} from './workspace.ts';

const MAX_HITS = 50;
const BATCH = 200_000; // 存文字时，攒到这么多字存一次，中间让窗口先动
const [BEFORE, AFTER] = [30, 90]; // 摘录里，找到的词前后各留多少字

// marks 是摘录里要标出来的几段 [从第几个字, 到第几个字之前]
export type Hit = {sha256: string; page: number; label: string; snippet: string; marks: [number, number][]};
export type FileState = Pages & {reason: string | null};
export type Item = {project_id: string; material_id: string; version: number};
export type Library = {
  pages(sha256: string, from: number, to: number): Page[];
  search(query: string, files: string[]): {hits: Hit[]; more: boolean; unread: string[]}; // 最多 50 条
  // 读成什么样了；还没轮到的是 null，试过但原文打不开的是“未读”和原因。“已读”也可能有原因：有一部分没读出来
  about(sha256: string): FileState | null;
  // 这份资料最近一次是从本机哪个文件夹导入的
  origin(projectId: string, materialId: string): string | null;
  setOrigin(projectId: string, materialId: string, folder: string): void;
  enqueue(item: Item): void;
  // waiting 包括正在读的那份；stopped 是停下来不读了的原因
  status(): {waiting: number; current: string | null; stopped: string | null};
  resume(): void; // 找出所有还没读的，接着读；停下来以后也用它再试
  close(): void;
};

type Registered = Item & {name: string; rel_path: string; sha256: string; pages: Pages | null};
type Row = FileState & {ext: string};

const SCHEMA_VERSION = 1;
// ext 是读的时候用的后缀：同样的内容，后缀不对就读不出来，换个后缀要再试
const SCHEMA = `
CREATE TABLE files (
  sha256 TEXT PRIMARY KEY,
  rule_version INTEGER NOT NULL,
  state TEXT NOT NULL,
  unit TEXT,
  count INTEGER,
  reason TEXT,
  ext TEXT NOT NULL
) STRICT;
CREATE TABLE pages (
  sha256 TEXT NOT NULL,
  n INTEGER NOT NULL,
  label TEXT NOT NULL,
  text TEXT NOT NULL,
  norm TEXT NOT NULL,
  scanned INTEGER NOT NULL,
  PRIMARY KEY (sha256, n)
) STRICT;
CREATE TABLE origins (
  project_id TEXT NOT NULL,
  material_id TEXT NOT NULL,
  folder TEXT NOT NULL,
  PRIMARY KEY (project_id, material_id)
) STRICT;
PRAGMA user_version = ${SCHEMA_VERSION}`;

// 一段段切开：常见的字连成一段，统一写法后不变；其余的字连同它的附加符号单独一段
const PIECES = /[\u4e00-\u9fff0-9a-z、。《》]+(?!\p{M})|\P{M}\p{M}*|\p{M}+/gu;
const BLANKS = /[\s\u00ad\u200b-\u200d\u2060]+/gu;

const fold = (piece: string) => piece.normalize('NFKC').toLowerCase().replace(BLANKS, '');

// 统一全角半角和大小写，去掉所有空白和换行。存的文字和搜的词都这样处理
function normalize(text: string): string {
  let norm = '';
  for (const [piece] of text.matchAll(PIECES)) norm += fold(piece);
  return norm;
}

// 统一写法后的第 start 到 end 个字，在原文里是哪一段
function inOriginal(text: string, start: number, end: number): [number, number] {
  let at = 0;
  let from = -1;
  for (const {0: piece, index} of text.matchAll(PIECES)) {
    const folded = fold(piece);
    const next = at + folded.length;
    if (from < 0 && start < next) from = index + (folded === piece ? start - at : 0);
    if (from >= 0 && end <= next) return [from, index + (folded === piece ? end - at : piece.length)];
    at = next;
  }
  return [Math.max(from, 0), text.length];
}

// 不从一个字的中间切开
const INSIDE = /[\p{M}\udc00-\udfff]/u;
function edge(text: string, at: number, step: 1 | -1): number {
  let place = Math.min(Math.max(at, 0), text.length);
  while (place > 0 && place < text.length && INSIDE.test(text.charAt(place))) place += step;
  return place;
}

function excerpt(text: string, norm: string, words: string[]): Pick<Hit, 'snippet' | 'marks'> {
  const at = norm.indexOf(words[0]!);
  const [start, end] = inOriginal(text, at, at + words[0]!.length);
  const snippet = text.slice(edge(text, start - BEFORE, -1), edge(text, end + AFTER, 1));
  const inside = normalize(snippet);
  const found: [number, number][] = [];
  for (const word of words) {
    for (let i = inside.indexOf(word); i >= 0; i = inside.indexOf(word, i + word.length)) {
      found.push(inOriginal(snippet, i, i + word.length));
    }
  }
  const marks: [number, number][] = [];
  for (const [from, to] of found.sort((a, b) => a[0] - b[0])) {
    const last = marks.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else marks.push([from, to]);
  }
  return {snippet, marks};
}

// 有的页没有文字，要说明是哪几页，不然会以为整份都搜过了
function reasonOf({state, unit, pages, reason}: Extraction): string | null {
  const empty = state === '已读' && unit ? pages.filter(page => page.scanned).map(page => page.n) : [];
  if (!empty.length) return reason;
  const list = `第 ${empty.slice(0, 10).join('、')}${empty.length > 10 ? ' 等' : ''} ${unitWord(unit!)}`;
  const missing = `${list}没有取到文字，搜不到${empty.length > 10 ? `，一共 ${empty.length} ${unitWord(unit!)}` : ''}`;
  return reason ? `${reason}；${missing}` : missing;
}

const extensionOf = (name: string) => path.extname(name).toLowerCase();
const hasContent = (file: Pages) => file.state === '已读' || file.state === '扫描件';
const samePages = (a: Pages, b: Pages | null) => b !== null && a.state === b.state && a.unit === b.unit && a.count === b.count;
const keyOf = ({project_id, material_id, version}: Item) => JSON.stringify([project_id, material_id, version]);

// 不在这个项目里了，或者只能看：不是故障，跳过就行
const noAccess = (error: unknown) => error instanceof ApiError && ['forbidden', 'not_found'].includes(error.code);

// 文件坏了，或者根本不是数据库
const isBroken = (error: unknown) => [11, 26].includes(Number((error as {errcode?: unknown} | null)?.errcode) & 0xff);

function openText(file: string): DatabaseSync {
  const db = new DatabaseSync(file, {timeout: 5000});
  try {
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL');
    const version = Number(db.prepare('PRAGMA user_version').get()!.user_version);
    if (version !== SCHEMA_VERSION) {
      // 别的版本的应用建的，表不一样，也重建
      if (db.prepare('SELECT 1 FROM sqlite_schema').get()) throw Object.assign(new Error('表不一样'), {errcode: 26});
      transaction(db, () => db.exec(SCHEMA));
    }
    transaction(db, () => {
      db.prepare('DELETE FROM files WHERE rule_version <> ?').run(EXTRACT_VERSION); // 取字的规则改了，旧文字作废
      db.exec('DELETE FROM pages WHERE sha256 NOT IN (SELECT sha256 FROM files)'); // 上次存到一半的
    });
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function removeText(file: string): void {
  for (const suffix of ['', '-wal', '-shm']) rmSync(file + suffix, {force: true, maxRetries: 10, retryDelay: 100});
}

function openOrRebuild(file: string): DatabaseSync {
  try {
    mkdirSync(path.dirname(file), {recursive: true});
    try {
      return openText(file);
    } catch (error) {
      if (!isBroken(error)) throw error;
      removeText(file);
      return openText(file);
    }
  } catch {
    throw new ApiError('invalid', '存资料文字的文件打不开。请检查磁盘是不是满了、有没有被别的程序占着，再重新打开应用。');
  }
}

export function openLibrary(options: {path: string; workspace: Workspace; client: Client; reader: Reader;
  onChange(projectId: string): void}): Library {
  const {workspace, client, reader, onChange} = options;
  let db = openOrRebuild(options.path);
  let closed = false;

  // 等着读的。刚加进来的只有编号，轮到时再去问它叫什么、在哪里
  const queue = new Map<string, Item | Registered>();
  const trouble = new Map<string, string>(); // 原文打不开的，下次 resume 再试
  let working = false;
  let busy = false; // 正在处理一份
  let current: string | null = null;
  let stopped: string | null = null;

  function rebuild(): void {
    if (db.isOpen) db.close();
    removeText(options.path);
    db = openOrRebuild(options.path);
    resume();
  }

  function use<T>(run: () => T): T {
    if (closed) throw new ApiError('blocked', '应用正在关闭。');
    try {
      try {
        return run();
      } catch (error) {
        if (!isBroken(error)) throw error;
        rebuild();
        return run();
      }
    } catch (error) {
      throw error instanceof ApiError ? error : new ApiError('invalid', '存着的资料文字没有取出来，请再试一次。');
    }
  }

  const rowOf = (sha256: string): Row | null => use(() => {
    const row = db.prepare('SELECT state, unit, count, reason, ext FROM files WHERE sha256 = ?').get(sha256);
    return row ? {...row} as Row : null;
  });

  function about(sha256: string): FileState | null {
    const row = rowOf(sha256);
    if (row) return {state: row.state, unit: row.unit, count: row.count, reason: row.reason};
    const reason = trouble.get(sha256);
    return reason === undefined ? null : {state: '未读', unit: null, count: null, reason};
  }

  function search(query: string, files: string[]): {hits: Hit[]; more: boolean; unread: string[]} {
    const words = [...new Set(query.split(/\s+/).map(normalize))].filter(word => word !== '');
    return use(() => {
      const states = new Map(files.map(sha256 => [sha256, rowOf(sha256)?.state]));
      const unread = [...states].filter(([, state]) => state !== '已读').map(([sha256]) => sha256);
      // 扫描件里偶尔也有几个字，照样找
      const chosen = words.length ? [...states].filter(([, state]) => state === '已读' || state === '扫描件') : [];
      const find = db.prepare(`SELECT n, label, text, norm FROM pages
        WHERE sha256 = ? ${words.map(() => 'AND instr(norm, ?) > 0').join(' ')} ORDER BY n LIMIT ?`);
      const hits: Hit[] = [];
      for (const [sha256] of chosen) {
        for (const row of find.all(sha256, ...words, MAX_HITS + 1 - hits.length)) {
          if (hits.length === MAX_HITS) return {hits, more: true, unread};
          hits.push({sha256, page: Number(row.n), label: String(row.label), ...excerpt(String(row.text), String(row.norm), words)});
        }
      }
      return {hits, more: false, unread};
    });
  }

  async function registered(projectId: string): Promise<Registered[]> {
    const materials = await client.call('listMaterials', {project_id: projectId}) as any[];
    return materials.flatMap(({material_id, versions}) => versions.map(({version, name, rel_path, sha256, pages}: any) =>
      ({project_id: projectId, material_id, version, name, rel_path, sha256, pages})));
  }

  // 项目文件夹里的原文。打不开时记下原因，返回 null
  async function original({project_id, rel_path, sha256}: Registered): Promise<string | null> {
    let reason: string;
    try {
      const {state, path: file} = await workspace.locate(project_id, rel_path, sha256);
      if (file !== null) return file;
      reason = state === '找不到' ? '项目文件夹里找不到这份文件，请重新导入' : '项目文件夹里的这份文件被改过，和登记的不一样，请重新导入原来的那份';
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      reason = error.message.replace(/。$/, '');
    }
    trouble.set(sha256, reason);
    return null;
  }

  // 一批批存，最后才写 files：没有这一行的，都算还没读
  async function store(sha256: string, ext: string, result: Extraction): Promise<void> {
    const own = db;
    const insert = (pages: Page[]) => transaction(own, () => {
      const add = own.prepare('INSERT INTO pages (sha256, n, label, text, norm, scanned) VALUES (?, ?, ?, ?, ?, ?)');
      for (const {n, label, text, scanned} of pages) add.run(sha256, n, label, text, normalize(text), scanned ? 1 : 0);
    });
    transaction(own, () => {
      for (const table of ['files', 'pages']) own.prepare(`DELETE FROM ${table} WHERE sha256 = ?`).run(sha256);
    });
    let batch: Page[] = [];
    let size = 0;
    for (const page of result.pages) {
      batch.push(page);
      size += page.text.length;
      if (size < BATCH) continue;
      insert(batch);
      batch = [];
      size = 0;
      await nextTurn();
      if (closed || own !== db) return; // 关了，或者中途重建了：这份还算没读
    }
    insert(batch);
    own.prepare('INSERT INTO files (sha256, rule_version, state, unit, count, reason, ext) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(sha256, EXTRACT_VERSION, result.state, result.unit, result.unit === null ? null : result.pages.length, reasonOf(result), ext);
    trouble.delete(sha256);
  }

  async function takeText(file: Registered): Promise<void> {
    const source = await original(file);
    if (source === null || closed) return;
    const result = await reader.extract(source, file.name);
    if (closed) return;
    // 读的时候硬盘拔了、文件被占着或换掉了：不能算这份资料坏了，也不能把别的内容存在它名下
    if (await original(file) === null || closed) return;
    if (result.reason === REASONS.gone) {
      trouble.set(file.sha256, result.reason);
      return;
    }
    try {
      await store(file.sha256, extensionOf(file.name), result);
    } catch (error) {
      if (closed) return;
      if (isBroken(error)) return rebuild();
      throw new ApiError('blocked', '资料的文字存不进去。请检查磁盘是不是满了。');
    }
  }

  // 有文字就用现成的，同一份文件在几个项目里只读一次
  async function readOne(file: Registered): Promise<void> {
    const ext = extensionOf(file.name);
    const usable = () => {
      const row = rowOf(file.sha256);
      return row && (hasContent(row) || row.ext === ext) ? row : null;
    };
    if (!usable()) {
      current = file.name;
      onChange(file.project_id);
      await takeText(file);
      if (closed) return;
    }
    const row = usable();
    if (!row || samePages(row, file.pages)) return;
    const {project_id, material_id, version} = file;
    const {state, unit, count} = row;
    try {
      await client.call('setMaterialPages', {request_id: randomUUID(), project_id, material_id, version, state, unit, count});
    } catch (error) {
      if (!noAccess(error)) throw error;
    }
  }

  // 给只有编号的补上名字和位置；已经不在项目里的去掉
  async function fillIn(projectId: string): Promise<void> {
    const keys = [...queue].filter(([, item]) => item.project_id === projectId && !('sha256' in item)).map(([key]) => key);
    let known = new Map<string, Registered>();
    try {
      known = new Map((await registered(projectId)).map(file => [keyOf(file), file]));
    } catch (error) {
      if (!noAccess(error)) throw error;
    }
    for (const key of keys) {
      const file = known.get(key);
      if (file) queue.set(key, file);
      else queue.delete(key);
    }
  }

  // 一次读一份。一份坏了接着读下一份；读文件的程序开不起来、文字存不进去时停下，剩下的留着
  async function work(): Promise<void> {
    if (working || closed) return;
    working = true;
    stopped = null;
    let projectId = '';
    try {
      while (queue.size && !closed) {
        const [key, item] = queue.entries().next().value!;
        projectId = item.project_id;
        if (!('sha256' in item)) {
          await fillIn(projectId);
          continue;
        }
        queue.delete(key);
        busy = true;
        try {
          await readOne(item);
        } catch (error) {
          if (!queue.has(key)) queue.set(key, item);
          throw error;
        } finally {
          busy = false;
          current = null;
        }
        if (!closed) onChange(projectId);
      }
    } catch (error) {
      stopped = error instanceof ApiError ? error.message : '读资料的时候出了问题，已经停下。请重新打开应用。';
      if (!closed) onChange(projectId);
    } finally {
      working = false;
    }
  }

  // “还没读”不另外记：文字不在库里，或者页数没登记、和读出来的对不上
  async function findUnread(): Promise<void> {
    for (const {project_id, role} of await client.call('listProjects', {}) as {project_id: string; role: string}[]) {
      let files: Registered[] = [];
      try {
        files = await registered(project_id);
      } catch (error) {
        if (!noAccess(error)) throw error;
      }
      if (closed) return;
      for (const file of files) {
        const row = rowOf(file.sha256);
        if (!row || (role !== '只读' && !samePages(row, file.pages))) queue.set(keyOf(file), file); // 只读的人不能登记页数
      }
      await nextTurn(); // 项目多时，让窗口先动
      if (closed) return;
    }
  }

  function resume(): void {
    trouble.clear();
    findUnread().then(work, error => {
      if (!closed) stopped = error instanceof ApiError ? error.message : '没有查出还有哪些资料没读，请重新打开应用。';
    });
  }

  return {
    pages: (sha256, from, to) => use(() => rowOf(sha256) === null ? [] :
      db.prepare('SELECT n, label, text, scanned FROM pages WHERE sha256 = ? AND n BETWEEN ? AND ? ORDER BY n').all(sha256, from, to)
        .map(row => ({n: Number(row.n), label: String(row.label), text: String(row.text), scanned: row.scanned === 1}))),
    search,
    about,
    origin: (projectId, materialId) => use(() => {
      const row = db.prepare('SELECT folder FROM origins WHERE project_id = ? AND material_id = ?').get(projectId, materialId);
      return row ? String(row.folder) : null;
    }),
    setOrigin(projectId, materialId, folder) {
      try {
        use(() => db.prepare(`INSERT INTO origins (project_id, material_id, folder) VALUES (?, ?, ?)
          ON CONFLICT (project_id, material_id) DO UPDATE SET folder = excluded.folder`).run(projectId, materialId, folder));
      } catch {
        // 没记上，下次导入同名文件时会多问一句，不算导入失败
      }
    },
    enqueue(item) {
      if (closed) return;
      const {project_id, material_id, version} = item;
      queue.set(keyOf(item), {project_id, material_id, version});
      void work();
    },
    status: () => ({waiting: queue.size + (busy ? 1 : 0), current, stopped}),
    resume,
    close() {
      closed = true;
      queue.clear();
      if (db.isOpen) db.close();
    },
  };
}
