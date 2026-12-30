import {closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {ApiError} from './errors.ts';
import {appendOnly, applyUpgrades, backUp, removeQuietly, VERSION} from './upgrade.ts';

const BASE_VERSION = 4; // 能打开的最老版本
const APPLICATION_ID = 0x4b415243; // 写在文件头里，用来认出是本应用建的库
const BUSY_MS = 5000;
const UPGRADE_MS = 60_000; // 等别的程序备份和升级完

// 版本 4 的表，以后不改；要改表，在 upgrade.ts 里加
const BASE_SCHEMA = `
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (name <> ''),
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (name <> ''),
  module_id TEXT NOT NULL,
  type_id TEXT,
  definition TEXT NOT NULL CHECK (json_valid(definition)),
  parent_id TEXT REFERENCES projects (id),
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE project_inputs (
  project_id TEXT NOT NULL REFERENCES projects (id),
  conclusion TEXT NOT NULL,
  parent_id TEXT NOT NULL REFERENCES projects (id),
  PRIMARY KEY (project_id, conclusion)
) STRICT;

CREATE TABLE members (
  project_id TEXT NOT NULL REFERENCES projects (id),
  user_id TEXT NOT NULL REFERENCES users (id),
  role TEXT NOT NULL CHECK (role IN ('负责人', '成员', '只读')),
  PRIMARY KEY (project_id, user_id)
) STRICT;

CREATE TABLE files (
  sha256 TEXT PRIMARY KEY CHECK (length(sha256) = 64),
  size INTEGER NOT NULL CHECK (size >= 0)
) STRICT;

CREATE TABLE materials (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id),
  hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
  latest INTEGER NOT NULL CHECK (latest >= 1)
) STRICT;

CREATE TABLE material_versions (
  material_id TEXT NOT NULL REFERENCES materials (id),
  version INTEGER NOT NULL CHECK (version >= 1),
  sha256 TEXT NOT NULL REFERENCES files (sha256),
  name TEXT NOT NULL,
  rel_path TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (material_id, version)
) STRICT;

CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id),
  step_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'todo'
    CHECK (status IN ('todo', 'running', 'waiting', 'paused', 'submitted', 'returned')),
  submitted_version INTEGER,
  returned_reason TEXT,
  UNIQUE (project_id, step_id),
  FOREIGN KEY (id, submitted_version) REFERENCES result_versions (task_id, version)
) STRICT;

CREATE TABLE authorizations (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id),
  step_ids TEXT NOT NULL CHECK (json_valid(step_ids)),
  material_ids TEXT NOT NULL CHECK (json_valid(material_ids)),
  waived TEXT NOT NULL CHECK (json_valid(waived)),
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE runs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id),
  task_id TEXT REFERENCES tasks (id),
  point_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('work', 'review')),
  authorization_id TEXT REFERENCES authorizations (id),
  basis TEXT NOT NULL CHECK (json_valid(basis)), -- 做包记依据，复核记读到的卡片摘要
  user_id TEXT NOT NULL REFERENCES users (id),
  started_at TEXT NOT NULL,
  ended_at TEXT,
  end_reason TEXT,
  token_no INTEGER NOT NULL DEFAULT 0 CHECK (token_no >= 0), -- 这一轮发过几次凭证，只有最后一次的有效
  CHECK (kind <> 'work' OR (task_id IS NOT NULL AND authorization_id IS NOT NULL)),
  CHECK (kind <> 'review' OR point_id IS NOT NULL),
  CHECK (end_reason IS NULL OR ended_at IS NOT NULL)
) STRICT;

CREATE TABLE claims (
  task_id TEXT PRIMARY KEY REFERENCES tasks (id),
  run_id TEXT NOT NULL REFERENCES runs (id),
  user_id TEXT NOT NULL REFERENCES users (id),
  expires_at TEXT NOT NULL
) STRICT;

CREATE TABLE result_versions (
  task_id TEXT NOT NULL REFERENCES tasks (id),
  version INTEGER NOT NULL CHECK (version >= 1),
  run_id TEXT REFERENCES runs (id),
  origin TEXT NOT NULL CHECK (origin IN ('gpt', 'user', 'external')),
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  basis TEXT NOT NULL CHECK (json_valid(basis)),
  waived TEXT NOT NULL CHECK (json_valid(waived)), -- 做这一版时写明跳过的，以后的授权改不了它
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (task_id, version),
  CHECK (origin <> 'gpt' OR run_id IS NOT NULL)
) STRICT;

CREATE TABLE basis_acks (
  task_id TEXT NOT NULL,
  result_version INTEGER NOT NULL,
  ref_key TEXT NOT NULL,
  digest TEXT NOT NULL,
  note TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (task_id, result_version, ref_key, digest),
  FOREIGN KEY (task_id, result_version) REFERENCES result_versions (task_id, version)
) STRICT;

CREATE TABLE step_drops (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks (id),
  version INTEGER NOT NULL CHECK (version >= 0), -- 写明不做时的最新一版，没有成果是 0；以后又存了新的，就不算不做了
  reason TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE run_notes (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs (id),
  task_id TEXT REFERENCES tasks (id),
  kind TEXT NOT NULL CHECK (kind IN ('progress', 'deviation', 'submission', 'review')),
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL,
  CHECK (kind = 'review' OR task_id IS NOT NULL)
) STRICT;

CREATE TABLE questions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id),
  task_id TEXT NOT NULL REFERENCES tasks (id),
  run_id TEXT NOT NULL REFERENCES runs (id),
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  created_at TEXT NOT NULL,
  closed_at TEXT -- 没回答就不用再答了：问它的那一轮不算数了，或者这一步不做了
) STRICT;

CREATE TABLE answer_versions (
  question_id TEXT NOT NULL REFERENCES questions (id),
  version INTEGER NOT NULL CHECK (version >= 1),
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (question_id, version)
) STRICT;

CREATE TABLE confirmations (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id),
  point_id TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  items TEXT NOT NULL CHECK (json_valid(items)),
  status TEXT NOT NULL CHECK (status IN ('open', 'confirmed', 'returned', 'outdated', 'withdrawn')),
  requested_by TEXT NOT NULL REFERENCES users (id),
  requested_at TEXT NOT NULL,
  review_id TEXT REFERENCES run_notes (id), -- 决定时看到的那次复核
  open_items TEXT CHECK (json_valid(open_items)), -- 决定时卡上还没销掉的事
  decided_by TEXT REFERENCES users (id),
  decided_name TEXT,
  decided_at TEXT,
  reason TEXT,
  withdrawn_by TEXT REFERENCES users (id),
  withdrawn_at TEXT,
  withdrawn_reason TEXT,
  CHECK (status IN ('open', 'outdated')
    OR (decided_by IS NOT NULL AND decided_name IS NOT NULL AND decided_at IS NOT NULL)),
  CHECK (status <> 'returned' OR reason IS NOT NULL),
  CHECK (status <> 'withdrawn'
    OR (withdrawn_by IS NOT NULL AND withdrawn_at IS NOT NULL AND withdrawn_reason IS NOT NULL))
) STRICT;

CREATE TABLE mainline_versions (
  project_id TEXT NOT NULL REFERENCES projects (id),
  version INTEGER NOT NULL CHECK (version >= 1),
  columns TEXT NOT NULL CHECK (json_valid(columns)),
  confirmation_id TEXT NOT NULL REFERENCES confirmations (id),
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, version)
) STRICT;

CREATE TABLE requests (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  method TEXT NOT NULL,
  input_sha256 TEXT NOT NULL,
  response TEXT NOT NULL CHECK (json_valid(response)),
  created_at TEXT NOT NULL
) STRICT;

${appendOnly(['material_versions', 'result_versions', 'basis_acks', 'run_notes', 'answer_versions', 'mainline_versions',
    'step_drops'])}

PRAGMA application_id = ${APPLICATION_ID};
PRAGMA user_version = ${BASE_VERSION};
`;

const versionOf = (db: DatabaseSync) => Number(db.prepare('PRAGMA user_version').get()!.user_version);
const pause = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
const refusal = () => new ApiError('invalid', '这个文件不是本版应用能用的项目库，没有打开，也没有改动它。');

// 能打开的是版本 4 到本版；老的打开时再升级
function checkVersion(version: number): void {
  if (version > VERSION) throw new ApiError('invalid', '这个项目库是更新的应用建的，没有打开，也没有改动它。请用新版应用打开。');
  if (version < BASE_VERSION) throw refusal();
}

// 别的程序可能正好在打开或关闭这个库，旁边的 -wal、-shm 看到一半就没了，这时从头再看一次
function checkFile(file: string): void {
  for (let retries = 10; ; retries--) {
    try {
      return checkFileOnce(file);
    } catch (error) {
      const vanished = (error as NodeJS.ErrnoException).code === 'ENOENT';
      if (!(vanished || isLocked(error)) || retries === 0) throw error;
      pause();
    }
  }
}

// 用 SQLite 打开别的库会留下 -wal、-shm，所以先直接读文件头，不是能用的库就不碰。
// 在 Linux 和 macOS 上，这里关闭文件会让本进程对它的锁全部失效，所以一个进程只能开一次同一个库；
// 测试里同一个库开两个服务是有意的。
function checkFileOnce(file: string): void {
  if (!existsSync(file)) return;
  const header = Buffer.alloc(100);
  const fd = openSync(file, 'r');
  let size: number;
  try {
    size = readSync(fd, header, 0, header.length, 0);
  } finally {
    closeSync(fd);
  }
  if (size === 0) return;
  // 文件头前 16 个字节是固定标记，第 60 个字节起是 user_version，第 68 个字节起是 application_id
  const ours = size === header.length && header.toString('latin1', 0, 16) === 'SQLite format 3\0'
    && header.readUInt32BE(68) === APPLICATION_ID;
  if (!ours) throw refusal();
  checkVersion(header.readUInt32BE(60));
  // 版本号可能已被新版应用改过，但还在 -wal 里
  if (existsSync(`${file}-wal`)) checkVersion(versionWithWal(file));
}

function versionWithWal(file: string): number {
  if (existsSync(`${file}-shm`)) return readVersion(file);
  // 没有 -shm 时，只读打开也会新建一个，所以复制出去再看
  const folder = mkdtempSync(path.join(tmpdir(), 'ki-arch-'));
  try {
    const copy = path.join(folder, 'copy.db');
    copyFileSync(file, copy);
    copyFileSync(`${file}-wal`, `${copy}-wal`);
    return readVersion(copy);
  } finally {
    rmSync(folder, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
  }
}

function readVersion(file: string): number {
  const db = new DatabaseSync(file, {readOnly: true, timeout: BUSY_MS});
  try {
    return versionOf(db);
  } finally {
    db.close();
  }
}

export function transaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = fn();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

export function openDatabase(file: string): DatabaseSync {
  let db: DatabaseSync | undefined;
  try {
    const folder = path.dirname(file);
    if (!existsSync(folder)) mkdirSync(folder, {recursive: true});
    checkFile(file);
    db = new DatabaseSync(file, {timeout: BUSY_MS});
    // 不开 recursive_triggers，INSERT OR REPLACE 就能绕过“只能加新版”
    db.exec(`PRAGMA busy_timeout=${UPGRADE_MS}; PRAGMA foreign_keys=ON; PRAGMA recursive_triggers=ON`);
    if (versionOf(db) !== VERSION) createOrUpgrade(db, file);
    db.exec(`PRAGMA busy_timeout=${BUSY_MS}`);
    useWal(db);
    return db;
  } catch (error) {
    db?.close();
    // 系统报错里有本机路径，不往外带
    throw error instanceof ApiError ? error : new ApiError('invalid', '项目库打不开。请检查文件夹能不能读写，再试一次。');
  }
}

function createOrUpgrade(db: DatabaseSync, file: string): void {
  let backup: string | undefined;
  try {
    transaction(db, () => {
      const version = versionOf(db);
      if (version === VERSION) return; // 等锁的时候，另一个程序已经建好或升级好了
      if (version === 0) {
        if (db.prepare('SELECT 1 FROM sqlite_schema').get()) throw refusal();
        db.exec(BASE_SCHEMA);
        return applyUpgrades(db, BASE_VERSION);
      }
      checkVersion(version);
      backup = backUp(file, version);
      applyUpgrades(db, version);
    });
  } catch (error) {
    // 备份好以后才出的错，而且看得到确实退回去了，这份备份才没有用；不删的话，每试一次就多一份
    if (backup === undefined || db.isTransaction || versionOf(db) === VERSION) throw error;
    removeQuietly(backup);
    throw new ApiError('invalid', '项目库没有升级成功，原来的内容都在，没有改动。请再试一次。');
  }
}

// 别的程序正在开同一个库时，切换到 WAL 会立刻报“锁住”，不理会 busy_timeout，只能自己重试
function useWal(db: DatabaseSync): void {
  const deadline = Date.now() + BUSY_MS;
  for (;;) {
    try {
      const mode = db.prepare('PRAGMA journal_mode=WAL').get()!.journal_mode;
      if (mode !== 'wal') throw new Error(`切不到 WAL：${mode}`);
      return;
    } catch (error) {
      if (!isLocked(error) || Date.now() > deadline) throw error;
      pause();
    }
  }
}

// errcode 的低 8 位是主错误码：5 是 SQLITE_BUSY，6 是 SQLITE_LOCKED
function isLocked(error: unknown): boolean {
  const code = (error as {errcode?: number}).errcode;
  return code !== undefined && [5, 6].includes(code & 0xff);
}
