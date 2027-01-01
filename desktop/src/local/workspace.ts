// 只有这里知道项目文件夹在本机的什么位置。报错里不带路径。
import {createHash, randomUUID} from 'node:crypto';
import {constants, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync,
  writeFileSync} from 'node:fs';
import type {Stats} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {safeRecordFile} from '../../../workflow/kigaga-workflow-v0.3/src/workflow-records.mjs';
import {ApiError} from '../core/errors.ts';
import {sameName} from '../core/names.ts';
import type {Copy} from './unfinished.ts';

const MATERIALS = '项目资料';
const OUTPUTS = ['工作文件', '成果输出'];
const AREAS = [MATERIALS, ...OUTPUTS];

type Copying = (copy: Copy) => void;

export type Workspace = {
  bind(projectId: string, folder: string): Promise<void>;
  check(projectId: string): Promise<void>; // 项目文件夹现在能不能用，不能用就报错说明原因。只看，不建
  // name 是另起的名字，不写就用原来的。copying：往“项目资料”里放以前叫一声，说要放在哪里
  importFile(projectId: string, source: string, name?: string, copying?: Copying): Promise<{name: string; rel_path: string; sha256: string; size: number}>;
  // 删掉自己放进“项目资料”、没有登记的那份。内容不一样了就不是那份，不动
  discard(projectId: string, copy: Copy): Promise<void>;
  // 把登记过、现在找不到或被改过的那份放回原来的位置。那里有别的内容就放在旁边，不盖掉
  restore(projectId: string, source: string, relPath: string, sha256: string, copying?: Copying): Promise<void>;
  // stop 是中途不要了：马上放手，不等整份核对完
  locate(projectId: string, relPath: string, sha256: string, stop?: AbortSignal): Promise<{state: '正常' | '找不到' | '内容变了'; path: string | null}>;
  // 是不是这个项目自己的“工作文件”或“成果输出”，里面不是资料
  isOutput(projectId: string, folder: string): boolean;
};

// 去掉末尾的“ (2)”之类，同一份文件的几个副本就得到同一个名字
function baseName(name: string): string {
  const {name: stem, ext} = path.parse(name);
  return sameName(stem.replace(/( \(\d+\))+$/, '') + ext);
}

const gone = (error: unknown) => ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code!);

// 没有这个东西时返回 null；读不了之类的错照常抛出
function statOrNull(file: string, stat: (file: string) => Stats = lstatSync): Stats | null {
  try {
    return stat(file);
  } catch (error) {
    if (gone(error)) return null;
    throw error;
  }
}

// child 就是 parent，或者在它里面
function inside(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

function requireFolder(folder: string): string {
  if (!statOrNull(folder, statSync)?.isDirectory()) {
    throw new ApiError('not_found', '找不到项目文件夹。如果它在移动硬盘上，请先接好；如果搬了地方，请重新选一次。');
  }
  return folder;
}

export async function hashFile(file: string, stop?: AbortSignal): Promise<{sha256: string; size: number}> {
  const hash = createHash('sha256');
  let size = 0;
  const handle = await fs.open(file);
  try {
    for await (const chunk of handle.createReadStream({autoClose: false})) {
      stop?.throwIfAborted();
      hash.update(chunk);
      size += chunk.length;
    }
  } finally {
    await handle.close();
  }
  return {sha256: hash.digest('hex'), size};
}

const tooLong = () => new ApiError('invalid', '文件的名字太长，请改短一点再导入。');

// 系统报错里有本机路径，换成自己的话
export async function guard<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if ((error as NodeJS.ErrnoException | null)?.code === 'ENAMETOOLONG') throw tooLong();
    throw new ApiError('invalid', '文件没有处理成。请关掉正在使用它的程序，检查能不能读写，再试一次。');
  }
}

// 一个进程里的导入排队做，同时导入同名文件才不会抢同一个名字
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const result = queue.then(run);
  queue = result.catch(() => {});
  return result;
}

// 复制时先用的临时名字，里面写着时间。做到一半被关掉就会留下来
const TEMP = /^导入中-(\d+)-[0-9a-f-]{36}\.tmp$/;
const tempName = () => `导入中-${Date.now()}-${randomUUID()}.tmp`;
const LEFTOVER_MS = 24 * 60 * 60_000;
export const isLeftover = (name: string) => TEMP.test(name);

function removeQuietly(file: string): void {
  try {
    rmSync(file, {force: true});
  } catch {
    // 正被别的程序占着，下次导入再清
  }
}

// 不到一天的可能是另一个程序正在导入，不动
async function clearLeftovers(area: string): Promise<void> {
  for (const name of await fs.readdir(area)) {
    const made = TEMP.exec(name)?.[1];
    if (made && Date.now() - Number(made) > LEFTOVER_MS) removeQuietly(path.join(area, name));
  }
}

// 改成正式的名字，已经有同名的就不动它，返回 false。
// 直接改名会盖掉同名文件，所以先用硬链接：有同名的一定会失败
async function place(temp: string, file: string): Promise<boolean> {
  try {
    await fs.link(temp, file);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
  }
  // 移动硬盘常用的格式没有硬链接，只能先看再改名
  if (statOrNull(file)) return false;
  await fs.rename(temp, file);
  return true;
}

// Windows 不让用的名字，加了后缀也不行。从别的电脑拷来的文件可能叫这个，存进去以后打不开也删不掉
const isReserved = (name: string) => /^(con|prn|aux|nul|(com|lpt)[0-9¹²³])$/i.test(name.split('.')[0]!.trim());

// 资料区里往下几层的文件夹，没有就建。不跟着链接走，不然会建到项目外面去
function folderIn(area: string, names: string[]): string {
  let folder = area;
  for (const name of names) {
    folder = path.join(folder, name);
    if (!statOrNull(folder)) mkdirSync(folder);
    if (!statOrNull(folder)!.isDirectory()) throw new ApiError('invalid', '登记的文件夹现在是链接或文件，没有放进去。');
  }
  return folder;
}

// 资料区里同名（含“名字 (2)”这种）且内容一样的文件直接用；否则复制一份，起一个没人用的名字
async function copyIn(area: string, source: string, name: string, sha256: string, size: number, copying = (_name: string) => {}): Promise<string> {
  const {name: stem, ext} = path.parse(name);
  const numbered = (n: number) => n === 1 ? name : `${stem} (${n})${ext}`;
  const isVariant = (other: string) => {
    const n = Number(/ \((\d+)\)$/.exec(path.parse(other).name)?.[1]);
    return sameName(other) === sameName(name) || (n > 1 && sameName(other) === sameName(numbered(n)));
  };
  const existing = await fs.readdir(area);
  for (const other of existing.filter(isVariant)) {
    const file = path.join(area, other);
    const stat = statOrNull(file);
    if (stat?.isFile() && stat.size === size && (await hashFile(file)).sha256 === sha256) return other;
  }
  const taken = new Set(existing.map(sameName));
  const temp = path.join(area, tempName());
  copying(path.basename(temp));
  try {
    await fs.copyFile(source, temp, constants.COPYFILE_EXCL);
    if ((await hashFile(temp)).sha256 !== sha256) {
      throw new ApiError('changed', '复制出来的文件和原文件不一样，没有导入。请再试一次。');
    }
    for (let n = 1; ; n++) {
      const target = numbered(n);
      if (taken.has(sameName(target))) continue;
      copying(target);
      if (await place(temp, path.join(area, target))) return target;
    }
  } finally {
    removeQuietly(temp);
  }
}

type State = Awaited<ReturnType<Workspace['locate']>>['state'];

async function stateOf(root: string, file: string, sha256: string, stop?: AbortSignal): Promise<State> {
  try {
    const stat = statOrNull(file);
    if (!stat) return '找不到';
    if (!stat.isFile()) return '内容变了';
    // 中间的文件夹可能被换成了指到外面的链接
    if (!inside(realpathSync(root), realpathSync(file))) return '找不到';
    return (await hashFile(file, stop)).sha256 === sha256 ? '正常' : '内容变了';
  } catch (error) {
    if (gone(error)) return '找不到';
    throw error;
  }
}

// 原处的文件对不上时，看同一层里同名的其他副本：重新导入会另起“名字 (2)”
async function findCopy(root: string, file: string, sha256: string, stop?: AbortSignal): Promise<string | null> {
  const folder = path.dirname(file);
  let names: string[];
  try {
    names = await fs.readdir(folder);
  } catch (error) {
    if (gone(error)) return null;
    throw error;
  }
  for (const name of names) {
    const other = path.join(folder, name);
    if (baseName(name) === baseName(path.basename(file)) && await stateOf(root, other, sha256, stop) === '正常') return other;
  }
  return null;
}

export function openWorkspace(dataDir: string): Workspace {
  const record = path.join(dataDir, 'folders.json');

  // 项目编号 → 文件夹。读不懂时报错，不能当成空的再盖掉
  function readFolders(): Map<string, string> {
    let text: string;
    try {
      text = readFileSync(record, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new Map();
      throw error;
    }
    try {
      const value = JSON.parse(text);
      if (value && typeof value === 'object' && !Array.isArray(value)
        && Object.values(value).every(folder => typeof folder === 'string' && path.isAbsolute(folder))) {
        return new Map(Object.entries(value as Record<string, string>));
      }
    } catch {
      // 和内容不对一样处理
    }
    throw new ApiError('invalid', '记录项目文件夹位置的文件坏了，没有改动它。请先把它备份出来，再处理。');
  }

  function writeFolders(folders: Map<string, string>): void {
    mkdirSync(dataDir, {recursive: true});
    const temp = `${record}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temp, JSON.stringify(Object.fromEntries(folders), null, 2), {flush: true});
      renameSync(temp, record);
    } finally {
      rmSync(temp, {force: true});
    }
  }

  function folderOf(projectId: string): string {
    const folder = readFolders().get(projectId);
    if (folder === undefined) throw new ApiError('not_found', '这个项目还没有选本机文件夹。');
    return requireFolder(folder);
  }

  function materialsOf(projectId: string): string {
    const area = path.join(folderOf(projectId), MATERIALS);
    const stat = statOrNull(area);
    if (!stat) throw new ApiError('not_found', '项目文件夹里的“项目资料”不见了。请把它找回来，或者重新选一次项目文件夹。');
    if (!stat.isDirectory()) throw new ApiError('invalid', '“项目资料”被换成了链接或文件，没有导入。请换回普通文件夹。');
    return area;
  }

  // 中间不能有 await：读出、检查、写回要一口气做完
  function bindNow(projectId: string, chosen: string): void {
    if (!path.isAbsolute(chosen)) throw new ApiError('invalid', '请选一个完整的文件夹位置。');
    const folder = realpathSync(requireFolder(chosen));
    const folders = readFolders();
    for (const [other, taken] of folders) {
      if (other !== projectId && (inside(taken, folder) || inside(folder, taken))) {
        throw new ApiError('blocked', '这个文件夹和另一个项目的文件夹重在一起了，请另选一个。');
      }
    }
    const before = folders.get(projectId);
    const moved = before !== undefined && path.relative(before, folder) !== '';
    const missing = AREAS.filter(area => !statOrNull(path.join(folder, area)));
    if (moved && missing.length) {
      throw new ApiError('blocked', '这个文件夹里没有原来的项目资料、工作文件和成果输出。请选搬过去的那个项目文件夹。', {missing});
    }
    if (AREAS.some(area => !missing.includes(area) && !statOrNull(path.join(folder, area))!.isDirectory())) {
      throw new ApiError('invalid', '这个文件夹里的项目资料、工作文件或成果输出不是普通文件夹，请另选一个。');
    }
    for (const area of missing) mkdirSync(path.join(folder, area));
    folders.set(projectId, folder);
    writeFolders(folders);
  }

  return {
    bind: (projectId, folder) => guard(async () => bindNow(projectId, folder)),

    check: projectId => guard(async () => { materialsOf(projectId); }),

    importFile: (projectId, source, name = path.basename(source), copying = () => {}) => guard(() => inTurn(async () => {
      folderOf(projectId);
      const stat = statOrNull(source);
      if (!stat) throw new ApiError('not_found', '找不到要导入的文件。');
      if (!stat.isFile()) throw new ApiError('invalid', '只能导入文件，不能导入文件夹或快捷链接。');
      if (!safeRecordFile(`${MATERIALS}/${name}`) || /[\/\\]/.test(name)) {
        throw new ApiError('invalid', '文件名里有不能用的字符，请改名后再导入。');
      }
      if (isReserved(name)) throw new ApiError('invalid', '这个文件名是电脑系统留用的，请改名后再导入。');
      if (name.length > 255) throw tooLong();
      const area = materialsOf(projectId);
      if (isLeftover(path.basename(source))) throw new ApiError('invalid', '这是上次没有导完留下的临时文件，请重新选原来的那份。');
      await clearLeftovers(area);
      const {sha256, size} = await hashFile(source);
      const realArea = realpathSync(area);
      const realSource = realpathSync(source);
      const inPlace = inside(realArea, realSource);
      const rel = inPlace
        ? path.relative(realArea, realSource).split(path.sep).join('/')
        : await copyIn(area, source, name, sha256, size, file => copying({rel_path: `${MATERIALS}/${file}`, sha256}));
      const rel_path = `${MATERIALS}/${rel}`;
      if (!safeRecordFile(rel_path)) throw new ApiError('invalid', '文件所在的文件夹名字里有不能用的字符，请改名后再导入。');
      return {name, rel_path, sha256, size};
    })),

    discard: (projectId, {rel_path, sha256}) => guard(() => inTurn(async () => {
      const root = folderOf(projectId);
      const file = path.join(root, ...rel_path.split('/'));
      if (isLeftover(path.basename(file)) || await stateOf(root, file, sha256) === '正常') await fs.rm(file, {force: true});
    })),

    restore: (projectId, source, relPath, sha256, copying = () => {}) => guard(() => inTurn(async () => {
      const [top, ...names] = relPath.split(/[\/\\]/);
      const name = names.pop();
      if (!safeRecordFile(relPath) || top !== MATERIALS || !name) throw new ApiError('invalid', '文件位置不对，只能放进“项目资料”。');
      const area = materialsOf(projectId);
      const found = await hashFile(source);
      if (found.sha256 !== sha256) throw new ApiError('changed', '选的文件和登记的不一样，没有放回去。请再试一次。');
      const folder = folderIn(area, names);
      await clearLeftovers(folder);
      await copyIn(folder, source, name, sha256, found.size, file => copying({rel_path: [top, ...names, file].join('/'), sha256}));
    })),

    isOutput(projectId, folder) {
      if (!OUTPUTS.includes(path.basename(folder))) return false;
      try {
        const own = path.join(folderOf(projectId), path.basename(folder));
        return path.relative(realpathSync(own), realpathSync(folder)) === '';
      } catch {
        return false; // 项目文件夹不在，选中的就不会是它
      }
    },

    locate: (projectId, relPath, sha256, stop) => guard(async () => {
      const root = folderOf(projectId);
      if (!safeRecordFile(relPath)) throw new ApiError('invalid', '文件位置不对，只能找项目文件夹里的文件。');
      const file = path.join(root, ...relPath.split(/[\/\\]/));
      const state = await stateOf(root, file, sha256, stop);
      const found = state === '正常' ? file : await findCopy(root, file, sha256, stop);
      return found === null ? {state, path: null} : {state: '正常', path: found};
    }),
  };
}
