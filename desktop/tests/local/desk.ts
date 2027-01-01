// 一个放在临时文件夹里的完整环境：项目服务、项目文件夹、文字库，和一个假的读文件程序
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import type {TestContext} from 'node:test';
import type {Client} from '../../src/core/service.ts';
import type {Extraction} from '../../src/local/extract/index.ts';
import {openLibrary} from '../../src/local/library.ts';
import type {Library} from '../../src/local/library.ts';
import type {Reader} from '../../src/local/reader-process.ts';
import {openWorkspace} from '../../src/local/workspace.ts';
import {bench, call, send} from '../helpers.ts';

export const hash = (content: string) => createHash('sha256').update(content).digest('hex');

export async function until(done: () => boolean, what = '该做的一直没做完'): Promise<void> {
  for (const start = Date.now(); !done(); await sleep(2)) if (Date.now() - start > 10_000) throw new Error(what);
}

// 用文件里写的字当内容：另起一页用换页符隔开，空的页算扫描页
export function readContent(file: string, name: string): Extraction {
  const pages = readFileSync(file, 'utf8').split('\f').map((text, i) => ({n: i + 1, label: `第 ${i + 1} 页`, text, scanned: text === ''}));
  if (/\.dwg$/i.test(name)) return {state: '未读', unit: null, pages: [], reason: '应用不会读这种文件'};
  if (name.includes('坏')) return {state: '读不了', unit: null, pages: [], reason: '文件坏了，读不出来'};
  if (pages.every(page => page.scanned)) return {state: '扫描件', unit: '页', pages, reason: '是图片，搜不到文字'};
  return {state: '已读', unit: '页', pages, reason: null};
}

export function fakeReader() {
  const reader = {
    read: [] as string[], // 读过的文件名，按顺序
    extracting: async (file: string, name: string): Promise<Extraction> => readContent(file, name),
    extract: (file: string, name: string): Promise<Extraction> => {
      reader.read.push(name);
      return reader.extracting(file, name);
    },
    render: async (_file: string, name: string, page: number, _maxSide: number) =>
      ({png: new TextEncoder().encode(`${name} ${page}`), width: 10, height: 10}),
    close: async () => {},
  };
  return reader satisfies Reader;
}

export async function desk(t: TestContext) {
  const f = await bench(t);
  const project_id = f.projectId;
  const data = path.join(f.dir, '应用数据');
  const folder = path.join(f.dir, '项目 甲');
  const outside = path.join(f.dir, '下载');
  for (const dir of [folder, outside]) mkdirSync(dir);
  const workspace = openWorkspace(data);
  await workspace.bind(project_id, folder);
  const reader = fakeReader();
  const textDb = path.join(data, 'text.db');
  const changed: (string | null)[] = [];
  const opened: Library[] = [];
  t.after(() => { for (const library of opened) library.close(); });

  const list = async (project = project_id): Promise<any[]> => call(f.reader, 'listMaterials', {project_id: project});
  return {
    ...f, viewer: f.reader, project_id, data, folder, outside, workspace, reader, textDb, changed, list,
    materials: path.join(folder, '项目资料'),
    open({client = f.member as Client, read = reader as Reader} = {}): Library {
      const library = openLibrary({path: textDb, workspace, client, reader: read, onChange: id => { changed.push(id); }});
      opened.push(library);
      return library;
    },
    // 在项目外面放一份文件
    source(name: string, content: string, sub = '来件'): string {
      mkdirSync(path.join(outside, sub), {recursive: true});
      const file = path.join(outside, sub, name);
      writeFileSync(file, content);
      return file;
    },
    // 导入并登记一份，不排队
    async add(name: string, content: string, project = project_id) {
      const copied = await workspace.importFile(project, this.source(name, content));
      const {material_id, version} = await send(f.owner, 'registerMaterial', {project_id: project, ...copied});
      return {project_id: project, material_id: String(material_id), version: Number(version), sha256: copied.sha256};
    },
    // 导入并读完
    async addRead(library: Library, name: string, content: string) {
      const item = await this.add(name, content);
      library.enqueue(item);
      await until(() => library.about(item.project_id, item.sha256) !== null && library.status().waiting === 0);
      return item;
    },
    pagesOf: async (project = project_id) => Object.fromEntries((await list(project)).map(item => [item.name, item.versions.at(-1).pages])),
    files: () => existsSync(path.join(folder, '项目资料')) ? readdirSync(path.join(folder, '项目资料')).sort() : null,
  };
}
export type Desk = Awaited<ReturnType<typeof desk>>;
