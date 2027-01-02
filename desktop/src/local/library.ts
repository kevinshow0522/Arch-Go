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
import {excerpt, foldSlices, segmentFor, wordsOf} from './text-match.ts';
import type {Excerpt, Start} from './text-match.ts';
import type {Workspace} from './workspace.ts';

const MAX_HITS = 50;
const BATCH = 50; // 存文字时，每处理这么多段（一段约 4000 字）存一次，中间让窗口先动

export type Hit = {sha256: string; page: number; label: string} & Excerpt;
// more 是还有没列出来的；moreIn 是哪几份没列全，包括一条都没列的
export type Found = {hits: Hit[]; more: boolean; moreIn: string[]; unread: string[]};
export type FileState = Pages & {reason: string | null};
export type Item = {project_id: string; material_id: string; version: number};
export type Library = {
  pages(sha256: string, from: number, to: number): Page[];
  search(query: string, files: string[]): Found; // 最多 50 条，找到的每份先各列一条，再列第二条
  // 读成什么样了；还没轮到的是 null，试过但这个项目里的原文打不开的是“未读”和原因。“已读”也可能有原因：有一部分没读出来
  about(projectId: string, sha256: string): FileState | null;
  // 打开原文要用的名字：登记的后缀不对、换个后缀才读出来的，用读得出来的那个后缀
  nameFor(sha256: string, name: string): string;
  // 没读出来的，用 name 这个名字再导入一次会怎么样；没有用的是 null
  whyReread(sha256: string, name: string): string | null;
  // 这份资料最近一次是从本机哪个文件夹导入的
  origin(projectId: string, materialId: string): string | null;
  setOrigin(projectId: string, materialId: string, folder: string): void;
  // 用户导入的：上次没读完的再读一次。name 是他选的那个文件的名字，登记的后缀读不出来时，按它的后缀再读
  enqueue(item: Item, name?: string): void;
  // waiting 包括正在读的那份；stopped 是停下来不读了的原因
  status(): {waiting: number; current: string | null; stopped: string | null};
  resume(): void; // 找出所有还没读的，接着读；停下来以后也用它再试
  // 文字库当场就关；等它做完，正在核对的那份原文也放手了。正在读的那份由 reader 关
  close(): Promise<void>;
};

type Registered = Item & {name: string; rel_path: string; sha256: string; pages: Pages | null};
type Queued = (Item | Registered) & {again?: boolean; names?: string[]}; // 用户又导入了一次，和他选的文件叫什么
type Row = FileState & {ext: string; retry: number};

const SCHEMA_VERSION = 2;
// ext 是读的时候用的后缀：同样的内容，后缀不对就读不出来，换个后缀要再试。取字的规则改了也留着
// retry 是读得太久、读的进程没了：文件不一定坏，用户再导入时重读
// starts 是一页里各段从哪里开始，见 text-match.ts。norm 放在 text 前面，搜的时候不用读过整页原文
const SCHEMA = `
CREATE TABLE files (
  sha256 TEXT PRIMARY KEY,
  rule_version INTEGER NOT NULL,
  state TEXT NOT NULL,
  unit TEXT,
  count INTEGER,
  reason TEXT,
  ext TEXT NOT NULL,
  retry INTEGER NOT NULL
) STRICT;
CREATE TABLE pages (
  sha256 TEXT NOT NULL,
  n INTEGER NOT NULL,
  label TEXT NOT NULL,
  scanned INTEGER NOT NULL,
  starts TEXT NOT NULL,
  norm TEXT NOT NULL,
  text TEXT NOT NULL,
  PRIMARY KEY (sha256, n)
) STRICT;
CREATE TABLE origins (
  project_id TEXT NOT NULL,
  material_id TEXT NOT NULL,
  folder TEXT NOT NULL,
  PRIMARY KEY (project_id, material_id)
) STRICT;
PRAGMA user_version = ${SCHEMA_VERSION}`;

// 有的页没有文字，要说明是哪几页，不然会以为整份都搜过了
function reasonOf({state, unit, pages, reason, retry}: Extraction): string | null {
  if (retry) return `${reason}。原样再导入一次，会再读一遍`;
  const empty = state === '已读' && unit ? pages.filter(page => page.scanned).map(page => page.n) : [];
  if (!empty.length) return reason;
  const list = `第 ${empty.slice(0, 10).join('、')}${empty.length > 10 ? ' 等' : ''} ${unitWord(unit!)}`;
  const missing = `${list}没有取到文字，搜不到${empty.length > 10 ? `，一共 ${empty.length} ${unitWord(unit!)}` : ''}`;
  return reason ? `${reason}；${missing}` : missing;
}

// 一份厚的不能把别的都挤掉：一份一条轮着来，直到够数。返回每份列几条
function share(counts: number[], room: number): number[] {
  const given = counts.map(() => 0);
  for (let left = room, before = -1; left > 0 && left !== before;) {
    before = left;
    counts.forEach((count, i) => {
      if (left === 0 || given[i]! >= count) return;
      given[i]!++;
      left--;
    });
  }
  return given;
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
      // 取字的规则改了，旧文字作废；上次存到一半的也不要
      db.prepare('DELETE FROM pages WHERE sha256 NOT IN (SELECT sha256 FROM files WHERE rule_version = ?)').run(EXTRACT_VERSION);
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
  onChange(projectId: string): void; onStop?(): void}): Library { // onStop：停下来不读了，原因在 status().stopped，每个项目都受影响
  const {workspace, client, reader, onChange, onStop} = options;
  let db = openOrRebuild(options.path);
  let closed = false;
  const stop = new AbortController();
  let checking: Promise<unknown> = Promise.resolve(); // 正在核对的那份原文

  // 等着读的。刚加进来的只有编号，轮到时再去问它叫什么、在哪里
  const queue = new Map<string, Queued>();
  const trouble = new Map<string, string>(); // 哪个项目里的哪份原文打不开，下次 resume 再试
  const troubleKey = (projectId: string, sha256: string) => `${projectId} ${sha256}`;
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

  // 写在 use 里面用的。中途发现坏了，要从头再做一遍，不能只重做这一句
  const rowNow = (sha256: string): Row | null => {
    const row = db.prepare('SELECT state, unit, count, reason, ext, retry FROM files WHERE sha256 = ? AND rule_version = ?')
      .get(sha256, EXTRACT_VERSION);
    return row ? {...row} as Row : null;
  };
  const rowOf = (sha256: string) => use(() => rowNow(sha256));

  function about(projectId: string, sha256: string): FileState | null {
    const row = rowOf(sha256);
    if (row) return {state: row.state, unit: row.unit, count: row.count, reason: row.reason};
    const reason = trouble.get(troubleKey(projectId, sha256));
    return reason === undefined ? null : {state: '未读', unit: null, count: null, reason};
  }

  function nameFor(sha256: string, name: string): string {
    const row = use(() => db.prepare('SELECT state, ext FROM files WHERE sha256 = ?').get(sha256)) as Row | undefined;
    return row && hasContent(row) && row.ext !== extensionOf(name) ? path.parse(name).name + row.ext : name;
  }

  function whyReread(sha256: string, name: string): string | null {
    const row = rowOf(sha256);
    if (!row || hasContent(row)) return null;
    const ext = extensionOf(name);
    if (row.ext !== ext) return ext === '' ? null : `原来的后缀读不出来，会按“${ext}”再读一次`;
    return row.retry ? '上次没有读完，会重新读' : null;
  }

  // 只取找到的地方前后那一截原文，很长的一页也不用整页取出来
  function hitOn(sha256: string, page: number, words: string[]): Hit {
    const row = db.prepare('SELECT label, starts, instr(norm, ?) - 1 AS at FROM pages WHERE sha256 = ? AND n = ?')
      .get(words[0]!, sha256, page)!;
    const {from, count, lead} = segmentFor(JSON.parse(String(row.starts)) as Start[], Number(row.at), words[0]!);
    const part = db.prepare('SELECT substr(text, ?, ?) AS text FROM pages WHERE sha256 = ? AND n = ?').get(from + 1, count, sha256, page)!;
    return {sha256, page, label: String(row.label), ...excerpt(String(part.text), lead, words)};
  }

  function search(query: string, files: string[]): Found {
    const words = wordsOf(query);
    return use(() => {
      const states = new Map(files.map(sha256 => [sha256, rowNow(sha256)?.state]));
      const unread = [...states].filter(([, state]) => state !== '已读').map(([sha256]) => sha256);
      // 扫描件里偶尔也有几个字，照样找
      const chosen = words.length ? [...states].filter(([, state]) => state === '已读' || state === '扫描件') : [];
      const find = db.prepare(`SELECT n FROM pages
        WHERE sha256 = ? ${words.map(() => 'AND instr(norm, ?) > 0').join(' ')} ORDER BY n LIMIT ?`);
      const found = chosen.map(([sha256]) => ({sha256, pages: find.all(sha256, ...words, MAX_HITS + 1).map(row => Number(row.n))}));
      const given = share(found.map(({pages}) => pages.length), MAX_HITS);
      const moreIn = found.filter(({pages}, i) => pages.length > given[i]!).map(({sha256}) => sha256);
      const hits = found.flatMap(({sha256, pages}, i) => pages.slice(0, given[i]).map(page => hitOn(sha256, page, words)));
      return {hits, more: moreIn.length > 0, moreIn, unread};
    });
  }

  async function registered(projectId: string): Promise<Registered[]> {
    const materials = await client.call('listMaterials', {project_id: projectId}) as any[];
    return materials.flatMap(({material_id, versions}) => versions.map(({version, name, rel_path, sha256, pages}: any) =>
      ({project_id: projectId, material_id, version, name, rel_path, sha256, pages})));
  }

  // 项目文件夹里的原文。打不开时记下原因，返回 null
  async function original({project_id, rel_path, sha256}: Registered): Promise<string | null> {
    if (closed) return null;
    let reason: string;
    try {
      const located = workspace.locate(project_id, rel_path, sha256, stop.signal);
      checking = located;
      const {state, path: file} = await located;
      if (file !== null) return file;
      reason = state === '找不到' ? '项目文件夹里找不到这份文件，请重新导入' : '项目文件夹里的这份文件被改过，和登记的不一样，请重新导入原来的那份';
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      reason = error.message.replace(/。$/, '');
    }
    trouble.set(troubleKey(project_id, sha256), reason);
    return null;
  }

  // 一批批存，最后才改 files：没有这一行、或者规则的版本对不上的，都算还没读
  async function store(sha256: string, ext: string, result: Extraction): Promise<void> {
    const own = db;
    const add = own.prepare('INSERT INTO pages (sha256, n, label, scanned, starts, norm, text) VALUES (?, ?, ?, ?, ?, ?, ?)');
    let batch: (Page & {norm: string; starts: Start[]})[] = [];
    const insert = () => {
      transaction(own, () => {
        for (const {n, label, text, scanned, norm, starts} of batch) add.run(sha256, n, label, scanned ? 1 : 0, JSON.stringify(starts), norm, text);
      });
      batch = [];
    };
    transaction(own, () => {
      own.prepare('UPDATE files SET rule_version = 0 WHERE sha256 = ?').run(sha256);
      own.prepare('DELETE FROM pages WHERE sha256 = ?').run(sha256);
    });
    let done = 0;
    for (const page of result.pages) {
      const norms: string[] = [];
      const starts: Start[] = [];
      for (const {norm, start} of foldSlices(page.text)) {
        norms.push(norm);
        starts.push(start);
        if (++done % BATCH) continue;
        insert();
        await nextTurn();
        if (closed || own !== db) return; // 关了，或者中途重建了：这份还算没读
      }
      batch.push({...page, norm: norms.join(''), starts});
    }
    insert();
    own.prepare(`INSERT OR REPLACE INTO files (sha256, rule_version, state, unit, count, reason, ext, retry) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(sha256, EXTRACT_VERSION, result.state, result.unit, result.unit === null ? null : result.pages.length, reasonOf(result), ext,
        result.retry ? 1 : 0);
  }

  // 读的时候硬盘拔了、文件被占着或换掉了：不能算这份资料坏了，也不能把别的内容存在它名下。
  // 换掉了但旁边有内容对的副本，就改读那份
  async function extract(file: Registered, name: string): Promise<Extraction | null> {
    let source = await original(file);
    while (source !== null && !closed) {
      const result = await reader.extract(source, name);
      const now: string | null = closed ? null : await original(file);
      if (now === source) return result;
      source = now;
    }
    return null;
  }

  async function takeText(file: Registered, name: string): Promise<void> {
    const result = await extract(file, name);
    if (result === null || closed) return;
    if (result.reason === REASONS.gone) {
      trouble.set(troubleKey(file.project_id, file.sha256), result.reason);
      return;
    }
    try {
      await store(file.sha256, extensionOf(name), result);
    } catch (error) {
      if (closed) return;
      if (isBroken(error)) return rebuild();
      throw new ApiError('blocked', '资料的文字存不进去。请检查磁盘是不是满了。');
    }
  }

  // 有文字就用现成的，同一份文件在几个项目里只读一次。没有的，几个后缀挨个试：
  // 以前读得出来的、登记的、用户又导入时选的。都试过还读不出来，就是最后一次的结果
  async function readOne(file: Registered & Queued): Promise<void> {
    const settled = (name: string, again = false) => {
      const row = rowOf(file.sha256);
      return row && (hasContent(row) || (row.ext === extensionOf(name) && !(again && row.retry))) ? row : null;
    };
    let row: Row | null = null;
    for (const name of new Set([nameFor(file.sha256, file.name), file.name, ...file.names ?? []])) {
      row = settled(name, file.again);
      if (!row) {
        current = file.name;
        onChange(file.project_id);
        await takeText(file, name);
        if (closed) return;
        row = settled(name);
      }
      if (!row || hasContent(row)) break;
    }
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
      if (file) queue.set(key, {...queue.get(key), ...file});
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
      if (closed) return;
      onChange(projectId);
      onStop?.();
    } finally {
      working = false;
    }
  }

  // “还没读”不另外记：文字不在库里，或者页数没登记、和读出来的对不上
  async function findUnread(): Promise<void> {
    for (const {project_id, role} of await client.call('listAllProjects', {}) as {project_id: string; role: string}[]) {
      let files: Registered[] = [];
      try {
        files = await registered(project_id);
      } catch (error) {
        if (!noAccess(error)) throw error;
      }
      if (closed) return;
      for (const file of files) {
        const row = rowOf(file.sha256);
        if (!row || (role !== '只读' && !samePages(row, file.pages))) queue.set(keyOf(file), {...queue.get(keyOf(file)), ...file}); // 只读的人不能登记页数
      }
      await nextTurn(); // 项目多时，让窗口先动
      if (closed) return;
    }
  }

  function resume(): void {
    trouble.clear();
    findUnread().then(work, error => {
      if (closed) return;
      stopped = error instanceof ApiError ? error.message : '没有查出还有哪些资料没读，请重新打开应用。';
      onStop?.();
    });
  }

  return {
    pages: (sha256, from, to) => use(() => rowNow(sha256) === null ? [] :
      db.prepare('SELECT n, label, text, scanned FROM pages WHERE sha256 = ? AND n BETWEEN ? AND ? ORDER BY n').all(sha256, from, to)
        .map(row => ({n: Number(row.n), label: String(row.label), text: String(row.text), scanned: row.scanned === 1}))),
    search,
    about,
    nameFor,
    whyReread,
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
    enqueue(item, name) {
      if (closed) return;
      const {project_id, material_id, version} = item;
      const names = [...queue.get(keyOf(item))?.names ?? [], ...name === undefined ? [] : [name]];
      queue.set(keyOf(item), {project_id, material_id, version, again: true, names});
      void work();
    },
    status: () => ({waiting: queue.size + (busy ? 1 : 0), current, stopped}),
    resume,
    async close() {
      closed = true;
      queue.clear();
      stop.abort();
      if (db.isOpen) db.close();
      await checking.catch(() => {});
    },
  };
}
