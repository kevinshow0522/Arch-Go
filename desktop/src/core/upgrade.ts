import {existsSync, linkSync, readdirSync, renameSync, rmSync} from 'node:fs';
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
    // runs.ended_by：是谁停下的。自己过期的，和版本 4 里的，是空的
    // confirmations.returned_steps：退回了哪几步。版本 4 没有记，是空的
    // result_versions.edited_from：用户改的是哪一版。从头写的、外部已有的、GPT 做的，和版本 4 里的，是空的
    // project_events：成员和资料的动态。payload 的写法见 methods/history.ts
    // material_pages：应用从每一版资料里读出多少页。读出了内容才有单位和页数
    // read_log：GPT 在哪一轮读了哪份资料的第几页，或者搜了什么、搜的是哪几份的哪一版
    to: 5,
    sql: `
ALTER TABLE materials ADD COLUMN hidden_by TEXT NOT NULL DEFAULT '负责人' CHECK (hidden_by IN ('负责人', '成员'));
ALTER TABLE runs ADD COLUMN ended_by TEXT REFERENCES users (id);
ALTER TABLE confirmations ADD COLUMN returned_steps TEXT CHECK (json_valid(returned_steps));
ALTER TABLE result_versions ADD COLUMN edited_from INTEGER CHECK (edited_from < version);

CREATE TABLE project_events (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id),
  kind TEXT NOT NULL CHECK (kind IN ('member', 'material')),
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE material_pages (
  material_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('已读', '扫描件', '未读', '读不了')),
  unit TEXT CHECK (unit IN ('页', '张', '工作表', '段')),
  count INTEGER CHECK (count >= 0),
  updated_by TEXT NOT NULL REFERENCES users (id),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (material_id, version),
  FOREIGN KEY (material_id, version) REFERENCES material_versions (material_id, version),
  CHECK ((state IN ('已读', '扫描件')) = (unit IS NOT NULL) AND (unit IS NULL) = (count IS NULL))
) STRICT;

CREATE TABLE read_log (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs (id),
  tool TEXT NOT NULL CHECK (tool IN ('search_materials', 'read_pages', 'view_page')),
  material_id TEXT,
  version INTEGER,
  first_page INTEGER CHECK (first_page >= 1),
  last_page INTEGER CHECK (last_page >= first_page),
  query TEXT,
  scope TEXT CHECK (json_valid(scope)),
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL,
  FOREIGN KEY (material_id, version) REFERENCES material_versions (material_id, version),
  CHECK (CASE WHEN tool = 'search_materials'
    THEN query IS NOT NULL AND scope IS NOT NULL AND coalesce(material_id, version, first_page, last_page) IS NULL
    ELSE coalesce(query, scope) IS NULL AND material_id IS NOT NULL AND version IS NOT NULL
      AND first_page IS NOT NULL AND last_page IS NOT NULL END)
) STRICT;

${appendOnly(['project_events', 'read_log'])}
`,
  },
  {
    // read_log.failure：没读到的原因。读到了的是空的；版本 5 是准许时就记的，分不出来，都算读到了
    to: 6,
    sql: 'ALTER TABLE read_log ADD COLUMN failure TEXT;',
  },
  {
    // projects.use：是项目、单独做的一件事，还是资料库。以前的都是项目。资料库一人一个
    // result_versions.computed_by：软件算出来的，记哪个算法、第几版、当时选的设置，写成 {name, version, setup}。别的都是空的
    // computed_views：软件算出来的这一版，整句的结论（标题可能截短了），和要画的图、要显示的内容，不算成果正文
    // alone_setups：单独做的一件事，现在放了什么、答了什么，还没算的也在。每个回答带着当时放的是哪几份
    to: 7,
    sql: `
ALTER TABLE projects ADD COLUMN use TEXT NOT NULL DEFAULT '项目' CHECK (use IN ('项目', '单独做', '资料库'));
CREATE UNIQUE INDEX one_library_each ON projects (created_by) WHERE use = '资料库';
ALTER TABLE result_versions ADD COLUMN computed_by TEXT CHECK (computed_by IS NULL OR (json_valid(computed_by) AND origin = 'user'));

CREATE TABLE computed_views (
  task_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  headline TEXT NOT NULL,
  view TEXT NOT NULL CHECK (json_valid(view)),
  PRIMARY KEY (task_id, version),
  FOREIGN KEY (task_id, version) REFERENCES result_versions (task_id, version)
) STRICT;

CREATE TABLE alone_setups (
  project_id TEXT PRIMARY KEY REFERENCES projects (id),
  slots TEXT NOT NULL CHECK (json_valid(slots)),
  answers TEXT NOT NULL CHECK (json_valid(answers)),
  updated_by TEXT NOT NULL REFERENCES users (id),
  updated_at TEXT NOT NULL
) STRICT;

${appendOnly(['computed_views'])}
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

const UNFINISHED = '.没写完的备份-';

// 升级前在旁边存一份完整的副本，返回它的位置。要在占着写锁、还没改动时调用：别人写不进来，副本就和升级前一模一样
export function backUp(file: string, version: number): string {
  const {base, name} = path.parse(file);
  // sv-SE 的写法是 2026-01-06 09:30:05；冒号不能用在 Windows 的文件名里
  const label = `v${version}-${new Date().toLocaleString('sv-SE').replace(' ', '-').replaceAll(':', '')}`;
  const beside = (other: string) => path.join(path.dirname(file), other);
  const temp = beside(`${base}${UNFINISHED}${label}.tmp`);
  const backup = beside(`${name}.升级前-${label}.db`);
  try {
    for (const left of leftovers(file)) removeQuietly(left);
    copyInto(file, temp);
    moveInto(temp, backup);
    return backup;
  } catch {
    for (const end of ['', '-journal']) removeQuietly(temp + end);
    throw new ApiError('invalid', '没能备份项目库，所以没有升级，也没有改动它。请检查文件夹能不能写、磁盘空间够不够，再试一次。');
  }
}

// 以前备份到一半、程序被关掉留下的。名字里有这个库带后缀的全名，不会是旁边别的库的；
// 要备份这个库得先占着它的写锁，锁现在在我们手里，所以也不会有别的程序正在写它们
function leftovers(file: string): string[] {
  const start = path.basename(file) + UNFINISHED;
  return readdirSync(path.dirname(file), {withFileTypes: true})
    .filter(item => item.isFile() && item.name.startsWith(start)
      && /^v\d+-\d{4}-\d{2}-\d{2}-\d{6}\.tmp(-journal)?$/.test(item.name.slice(start.length)))
    .map(item => path.join(path.dirname(file), item.name));
}

// 删不掉就留着，不为这个报错
export function removeQuietly(file: string): void {
  try {
    rmSync(file, {force: true});
  } catch {}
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

// 改成正式的名字，绝不盖掉已有的文件
function moveInto(temp: string, target: string): void {
  try {
    linkSync(temp, target);
  } catch (error) {
    // 移动硬盘常用的格式没有硬链接，只能先看再改名
    if (existsSync(target)) throw error;
    renameSync(temp, target);
  }
  removeQuietly(temp);
}
