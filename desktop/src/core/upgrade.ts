import {closeSync, openSync, rmSync} from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {ApiError} from './errors.ts';

// 这些表只能加行，不能改和删
export const appendOnly = (tables: string[]): string => tables.flatMap(table => ['UPDATE', 'DELETE'].map(action => `
CREATE TRIGGER ${table}_no_${action.toLowerCase()} BEFORE ${action} ON ${table}
BEGIN SELECT RAISE(ABORT, '只能加新版'); END;`)).join('');

// 每一步从前一个版本升到 to。新建的库也是先建成版本 4，再走一遍这张表，所以两边的结构总是一样。
// 已经发给用户用过的步骤不能再改，要改表就在后面加一步
const UPGRADES: {to: number; sql: string}[] = [
  {
    // materials.hidden_by：是谁标的“不给 GPT 看”，没标时不用看。版本 4 没有记，都算负责人标的
    // confirmations.returned_steps：退回了哪几步。版本 4 没有记，是空的
    // project_events：成员和资料的动态。payload 的写法见 methods/history.ts
    to: 5,
    sql: `
ALTER TABLE materials ADD COLUMN hidden_by TEXT NOT NULL DEFAULT '负责人' CHECK (hidden_by IN ('负责人', '成员'));
ALTER TABLE confirmations ADD COLUMN returned_steps TEXT CHECK (json_valid(returned_steps));

CREATE TABLE project_events (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id),
  kind TEXT NOT NULL CHECK (kind IN ('member', 'material')),
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL
) STRICT;

${appendOnly(['project_events'])}
`,
  },
];

export const VERSION = UPGRADES.at(-1)!.to;

// 要在事务里调用，出错时由事务退回去
export function applyUpgrades(db: DatabaseSync, from: number): void {
  for (const {to, sql} of UPGRADES) {
    if (to > from) db.exec(`${sql}; PRAGMA user_version = ${to};`);
  }
}

// 升级前在旁边存一份完整的副本。要在占着写锁、还没改动时调用：别人写不进来，副本就和升级前一模一样
export function backUp(file: string, version: number): void {
  // sv-SE 的写法是 2026-01-06 09:30:05；冒号不能用在 Windows 的文件名里
  const time = new Date().toLocaleString('sv-SE').replace(' ', '-').replaceAll(':', '');
  const backup = path.join(path.dirname(file), `${path.parse(file).name}.升级前-v${version}-${time}.db`);
  const failed = () => new ApiError('invalid',
    '没能备份项目库，所以没有升级，也没有改动它。请检查文件夹能不能写、磁盘空间够不够，再试一次。');
  try {
    closeSync(openSync(backup, 'wx')); // 先占住名字，绝不盖掉已有的文件；VACUUM INTO 可以写进空文件
  } catch {
    throw failed();
  }
  try {
    copyInto(file, backup);
  } catch {
    rmSync(backup, {force: true}); // 没写完的不能留着，免得被当成备份
    throw failed();
  }
}

// 事务里不能 VACUUM，所以另开一个连接；只读，不和占着写锁的那个冲突
function copyInto(file: string, target: string): void {
  const source = new DatabaseSync(file, {readOnly: true});
  try {
    source.prepare('VACUUM INTO ?').run(target);
  } finally {
    source.close();
  }
}
