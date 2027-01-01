import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {constants, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import type {TestContext} from 'node:test';
import {openWorkspace} from '../../src/local/workspace.ts';
import {fixture, rejects, send, tempDir} from '../helpers.ts';

const hash = (content: string) => createHash('sha256').update(content).digest('hex');
const AREAS = ['项目资料', '工作文件', '成果输出'];

// 一个项目文件夹和一个放原文件的地方
async function setup(t: TestContext) {
  const {dir} = tempDir(t);
  const data = path.join(dir, '应用数据');
  const folder = path.join(dir, '项目 甲');
  const outside = path.join(dir, '下载');
  mkdirSync(folder);
  mkdirSync(outside);
  const projectId = randomUUID();
  const workspace = openWorkspace(data);
  await workspace.bind(projectId, folder);
  const source = (name: string, content: string, sub = '') => {
    mkdirSync(path.join(outside, sub), {recursive: true});
    const file = path.join(outside, sub, name);
    writeFileSync(file, content);
    return file;
  };
  const materials = path.join(folder, '项目资料');
  return {dir, data, folder, outside, materials, projectId, workspace, source,
    add: (file: string) => workspace.importFile(projectId, file)};
}

test('绑定时建好三个区，对应关系记在应用数据里', async t => {
  const {data, folder, projectId} = await setup(t);
  assert.deepEqual(readdirSync(folder).sort(), [...AREAS].sort());
  assert.equal(Object.keys(JSON.parse(readFileSync(path.join(data, 'folders.json'), 'utf8')))[0], projectId);
  assert.deepEqual(readdirSync(data), ['folders.json']);
});

test('导入是复制，原文件一个字节都没动', async t => {
  const {materials, source, add} = await setup(t);
  const file = source('规划条件.pdf', '原来的内容');
  const before = statSync(file);
  const result = await add(file);
  assert.deepEqual(result, {name: '规划条件.pdf', rel_path: '项目资料/规划条件.pdf',
    sha256: hash('原来的内容'), size: Buffer.byteLength('原来的内容')});
  assert.equal(readFileSync(file, 'utf8'), '原来的内容');
  assert.equal(statSync(file).mtimeMs, before.mtimeMs);
  assert.equal(readFileSync(path.join(materials, '规划条件.pdf'), 'utf8'), '原来的内容');
  // 改副本不影响原文件
  writeFileSync(path.join(materials, '规划条件.pdf'), '改过');
  assert.equal(readFileSync(file, 'utf8'), '原来的内容');
});

test('文件夹里已有同名不同内容：另存为 规划条件 (2).pdf，不覆盖', async t => {
  const {materials, source, add} = await setup(t);
  writeFileSync(path.join(materials, '规划条件.PDF'), '旧');
  const second = await add(source('规划条件.pdf', '新'));
  assert.equal(second.name, '规划条件.pdf');
  assert.equal(second.rel_path, '项目资料/规划条件 (2).pdf');
  const third = await add(source('规划条件.pdf', '更新'));
  assert.equal(third.rel_path, '项目资料/规划条件 (3).pdf');
  assert.deepEqual(readdirSync(materials).sort(), ['规划条件 (2).pdf', '规划条件 (3).pdf', '规划条件.PDF']);
  assert.equal(readFileSync(path.join(materials, '规划条件.PDF'), 'utf8'), '旧');
  assert.equal(readFileSync(path.join(materials, '规划条件 (2).pdf'), 'utf8'), '新');
});

test('文件夹里已有同名同内容：直接用它，不多出一份', async t => {
  const {materials, source, add} = await setup(t);
  writeFileSync(path.join(materials, '规划条件.PDF'), '旧');
  writeFileSync(path.join(materials, '规划条件 (2).pdf'), '新');
  assert.equal((await add(source('规划条件.pdf', '旧'))).rel_path, '项目资料/规划条件.PDF');
  assert.equal((await add(source('规划条件.pdf', '新'))).rel_path, '项目资料/规划条件 (2).pdf');
  assert.equal(readdirSync(materials).length, 2);
});

test('原文件本来就在项目资料里：就地登记，不复制', async t => {
  const {materials, add} = await setup(t);
  mkdirSync(path.join(materials, '来函'));
  writeFileSync(path.join(materials, '来函', 'a.pdf'), '内容');
  const result = await add(path.join(materials, '来函', 'a.pdf'));
  assert.deepEqual(result, {name: 'a.pdf', rel_path: '项目资料/来函/a.pdf', sha256: hash('内容'), size: 6});
  assert.deepEqual(readdirSync(materials), ['来函']);
});

test('同时导入两份同名文件：各存一份，互不覆盖', async t => {
  const {materials, source, add} = await setup(t);
  const results = await Promise.all([add(source('a.pdf', '甲', '一')), add(source('a.pdf', '乙', '二'))]);
  assert.deepEqual(results.map(r => r.rel_path).sort(), ['项目资料/a (2).pdf', '项目资料/a.pdf']);
  for (const result of results) {
    assert.equal(hash(readFileSync(path.join(materials, path.basename(result.rel_path)), 'utf8')), result.sha256);
  }
});

test('复制后内容对不上：删掉副本并报错', async t => {
  const {materials, source, add} = await setup(t);
  const file = source('a.pdf', '内容');
  t.mock.method(fs, 'copyFile', async (_: string, to: string) => writeFileSync(to, '坏了', {flag: 'wx'}));
  await rejects(add(file), 'changed');
  assert.deepEqual(readdirSync(materials), []);
});

test('复制用的是不覆盖方式', async t => {
  const {source, add} = await setup(t);
  const copy = t.mock.method(fs, 'copyFile');
  await add(source('a.pdf', '内容'));
  assert.equal(copy.mock.calls[0].arguments[2], constants.COPYFILE_EXCL);
});

const leftover = () => `导入中-${Date.now()}-${randomUUID()}.tmp`;

test('导入做到一半被关掉：正式的名字下不会有不完整的文件', async t => {
  const {materials, source, add} = await setup(t);
  const seen: string[][] = [];
  const copy = fs.copyFile;
  t.mock.method(fs, 'copyFile', async (from: string, to: string, mode: number) => {
    await copy(from, to, mode);
    seen.push(readdirSync(materials));
  });
  await add(source('a.pdf', '内容'));
  assert.match(seen[0].join(), /^导入中-\d+-[0-9a-f-]{36}\.tmp$/, '查完内容之前只有临时文件');
  assert.deepEqual(readdirSync(materials), ['a.pdf']);
  assert.equal(statSync(path.join(materials, 'a.pdf')).nlink, 1);
});

for (const [how, code] of [['能用硬链接', null], ['移动硬盘上用不了硬链接', 'EPERM']] as const) {
  test(`改成正式的名字时，别的程序刚好放了同名文件：不覆盖，另起一个（${how}）`, async t => {
    const {materials, source, add} = await setup(t);
    const link = fs.link;
    t.mock.method(fs, 'link', async (from: string, to: string) => {
      if (path.basename(to) === 'a.pdf') writeFileSync(to, '别人的');
      if (code) throw Object.assign(new Error('不支持'), {code});
      await link(from, to);
    });
    assert.equal((await add(source('a.pdf', '内容'))).rel_path, '项目资料/a (2).pdf');
    assert.deepEqual(readdirSync(materials).sort(), ['a (2).pdf', 'a.pdf']);
    assert.equal(readFileSync(path.join(materials, 'a.pdf'), 'utf8'), '别人的');
    assert.equal(readFileSync(path.join(materials, 'a (2).pdf'), 'utf8'), '内容');
  });
}

test('没导完留下的临时文件：导入和查找都不认；只清点了名的，别的名字点了也不删', async t => {
  const {materials, projectId, workspace, source, add} = await setup(t);
  const [ours, other] = [leftover(), leftover()];
  const similar = '导入中-清单.tmp';
  for (const name of [ours, other, similar]) writeFileSync(path.join(materials, name), '内容');
  mkdirSync(path.join(materials, '来函'));
  for (const name of ['b.pdf', ours]) writeFileSync(path.join(materials, '来函', name), '别的');

  assert.deepEqual(await workspace.locate(projectId, '项目资料/a.pdf', hash('内容')), {state: '找不到', path: null});
  await rejects(add(path.join(materials, other)), 'invalid');
  await add(path.join(materials, '来函', 'b.pdf'));
  assert.equal((await add(source('a.pdf', '内容'))).rel_path, '项目资料/a.pdf');
  const files = [ours, other, similar, '来函', 'a.pdf'];
  assert.deepEqual(readdirSync(materials).sort(), files.toSorted(), '导入时不清');

  await workspace.clearTemps(projectId, [ours, `来函/${ours}`, similar, 'a.pdf', leftover()].map(name => `项目资料/${name}`));
  await workspace.clearTemps(projectId, [`项目资料/../项目资料/${other}`]);
  assert.deepEqual(readdirSync(materials).sort(), files.slice(1).sort());
  assert.deepEqual(readdirSync(path.join(materials, '来函')), ['b.pdf']);
});

test('文件夹、链接和找不到的原文件不能导入', async t => {
  const {outside, materials, source, add} = await setup(t);
  await rejects(add(outside), 'invalid');
  await rejects(add(path.join(outside, '没有.pdf')), 'not_found');
  const file = source('a.pdf', '内容', '原件');
  symlinkSync(path.dirname(file), path.join(outside, '目录链接'), 'junction');
  await rejects(add(path.join(outside, '目录链接')), 'invalid');
  // Windows 上建文件链接要特殊权限
  if (process.platform !== 'win32') {
    symlinkSync(file, path.join(outside, '链接.pdf'));
    await rejects(add(path.join(outside, '链接.pdf')), 'invalid');
  }
  assert.deepEqual(readdirSync(materials), []);
});

test('文件被改了报“内容变了”，被删了报“找不到”', async t => {
  const {materials, projectId, workspace, source, add} = await setup(t);
  const {rel_path, sha256} = await add(source('a.pdf', '原来'));
  const file = path.join(materials, 'a.pdf');
  const locate = () => workspace.locate(projectId, rel_path, sha256);

  const found = await locate();
  assert.equal(found.state, '正常');
  assert.equal(readFileSync(found.path!, 'utf8'), '原来');
  writeFileSync(file, '改过');
  assert.deepEqual(await locate(), {state: '内容变了', path: null});
  rmSync(file);
  assert.deepEqual(await locate(), {state: '找不到', path: null});
  mkdirSync(file);
  assert.deepEqual(await locate(), {state: '内容变了', path: null});
});

// 先改坏或删掉项目里的副本，再导入一次原文件
for (const [how, damage, state] of [
  ['改过', (file: string) => writeFileSync(file, '改过'), '内容变了'],
  ['删掉', (file: string) => rmSync(file), '找不到'],
] as const) {
  for (const name of ['规划条件.pdf', '报告 (1).pdf']) {
    test(`项目里的副本被${how}后重新导入原文件，能找回原内容：${name}`, async t => {
      const f = await fixture(t);
      const {materials, projectId, workspace, source, add} = await setup(t);
      const original = source(name, '原来');
      const register = async () => send(f.member, 'registerMaterial', {project_id: f.projectId, ...await add(original)});
      const first = await register();
      const {rel_path, sha256} = await add(original);
      const locate = () => workspace.locate(projectId, rel_path, sha256);

      damage(path.join(materials, name));
      assert.deepEqual(await locate(), {state, path: null});
      assert.deepEqual(await register(), {...first, duplicate: true});
      const found = await locate();
      assert.equal(found.state, '正常');
      assert.equal(readFileSync(found.path!, 'utf8'), '原来');
    });
  }
}

test('只认同一层、同一个名字的文件', async t => {
  const {materials, projectId, workspace} = await setup(t);
  mkdirSync(path.join(materials, '子目录'));
  for (const file of ['b.pdf', 'a.txt', path.join('子目录', 'a.pdf')]) writeFileSync(path.join(materials, file), '内容');
  const locate = () => workspace.locate(projectId, '项目资料/a.pdf', hash('内容'));
  assert.deepEqual(await locate(), {state: '找不到', path: null});
  writeFileSync(path.join(materials, 'A (3).PDF'), '内容');
  assert.deepEqual(await locate(), {state: '正常', path: path.join(path.dirname(materials), '项目资料', 'A (3).PDF')});
});

test('检查到一半文件没了：找不到', async t => {
  const {materials, projectId, workspace} = await setup(t);
  const file = path.join(materials, 'a.pdf');
  writeFileSync(file, '内容');
  const open = fs.open;
  t.mock.method(fs, 'open', async (target: string) => {
    rmSync(file);
    return open(target);
  });
  assert.deepEqual(await workspace.locate(projectId, '项目资料/a.pdf', hash('内容')), {state: '找不到', path: null});
});

test('项目资料区不在：报错，不自己建', async t => {
  const {materials, source, add} = await setup(t);
  rmSync(materials, {recursive: true});
  await rejects(add(source('a.pdf', '内容')), 'not_found');
  assert.ok(!existsSync(materials));
});

test('项目资料区被换成链接：拒绝', async t => {
  const {outside, materials, source, add} = await setup(t);
  const elsewhere = path.join(outside, '别处');
  mkdirSync(elsewhere);
  rmSync(materials, {recursive: true});
  symlinkSync(elsewhere, materials, 'junction');
  await rejects(add(source('a.pdf', '内容')), 'invalid');
  assert.deepEqual(readdirSync(elsewhere), []);
});

test('不按越界的路径找文件', async t => {
  const {outside, materials, projectId, workspace, source} = await setup(t);
  source('a.pdf', '内容');
  for (const rel of ['项目资料/../../下载/a.pdf', path.join(outside, 'a.pdf'), 'a.pdf']) {
    await rejects(workspace.locate(projectId, rel, hash('内容')), 'invalid');
  }
  symlinkSync(outside, path.join(materials, '外面'), 'junction');
  assert.deepEqual(await workspace.locate(projectId, '项目资料/外面/a.pdf', hash('内容')), {state: '找不到', path: null});
});

test('项目文件夹不在：报错，不另建空文件夹', async t => {
  const {data, folder, projectId, source, add} = await setup(t);
  const file = source('a.pdf', '内容');
  rmSync(folder, {recursive: true});
  // 重新打开应用时文件夹不在，也不能建
  const reopened = openWorkspace(data);
  await rejects(add(file), 'not_found');
  await rejects(reopened.locate(projectId, '项目资料/a.pdf', hash('内容')), 'not_found');
  await rejects(reopened.bind(projectId, folder), 'not_found');
  assert.ok(!existsSync(folder));
});

test('查项目文件夹能不能用：能用不报错；不在、没选过、“项目资料”不见了，都说明原因，什么都不建', async t => {
  const {folder, materials, projectId, workspace} = await setup(t);
  await workspace.check(projectId);
  await rejects(workspace.check(randomUUID()), 'not_found');
  rmSync(materials, {recursive: true});
  assert.match((await rejects(workspace.check(projectId), 'not_found')).message, /“项目资料”不见了/);
  assert.equal(existsSync(materials), false);
  rmSync(folder, {recursive: true});
  assert.match((await rejects(workspace.check(projectId), 'not_found')).message, /移动硬盘/);
  assert.equal(existsSync(folder), false);
});

test('没选过文件夹的项目：报错', async t => {
  const {workspace, source} = await setup(t);
  await rejects(workspace.importFile(randomUUID(), source('a.pdf', '内容')), 'not_found');
});

test('换文件夹：新文件夹里要有三个区', async t => {
  const {dir, projectId, workspace, source, add} = await setup(t);
  const moved = path.join(dir, '搬过去');
  mkdirSync(moved);
  await rejects(workspace.bind(projectId, moved), 'blocked');
  assert.deepEqual(readdirSync(moved), []);
  for (const area of AREAS) mkdirSync(path.join(moved, area));
  await workspace.bind(projectId, moved);
  await add(source('a.pdf', '内容'));
  assert.ok(existsSync(path.join(moved, '项目资料', 'a.pdf')));
});

test('一个文件夹不能给两个项目，也不能套在别的项目里', async t => {
  const {dir, folder, materials, workspace} = await setup(t);
  const other = randomUUID();
  for (const target of [folder, `${folder}${path.sep}`, materials, dir]) {
    await rejects(workspace.bind(other, target), 'blocked');
  }
  assert.deepEqual(readdirSync(materials), []);
  // 名字只是开头相同的兄弟文件夹不算套在里面
  const sibling = `${folder}乙`;
  mkdirSync(sibling);
  await workspace.bind(other, sibling);
});

test('对应关系文件坏了：报错，原样留着', async t => {
  const {dir, data, folder, projectId, workspace} = await setup(t);
  const record = path.join(data, 'folders.json');
  const another = path.join(dir, '另一个');
  mkdirSync(another);
  for (const broken of ['{"a":', '[]', '{"a":1}', 'null']) {
    writeFileSync(record, broken);
    await rejects(workspace.bind(randomUUID(), another), 'invalid');
    await rejects(workspace.locate(projectId, '项目资料/a.pdf', hash('内容')), 'invalid');
    assert.equal(readFileSync(record, 'utf8'), broken);
  }
  assert.deepEqual(readdirSync(another), []);
  assert.ok(existsSync(folder));
});

test('导入时另起名字：按新名字存；原文件名不变；名字里不能带位置', async t => {
  const {materials, projectId, workspace, source} = await setup(t);
  const file = source('说明.docx', '合同说明');
  const result = await workspace.importFile(projectId, file, '说明（合同）.docx');
  assert.deepEqual([result.name, result.rel_path], ['说明（合同）.docx', '项目资料/说明（合同）.docx']);
  assert.deepEqual(readdirSync(materials), ['说明（合同）.docx']);
  assert.ok(existsSync(file));
  for (const name of ['../说明.docx', '合同/说明.docx', '合同\\说明.docx', '说明.docx.', '']) {
    await rejects(workspace.importFile(projectId, file, name), 'invalid');
  }
  assert.deepEqual(readdirSync(materials), ['说明（合同）.docx']);
});

test('电脑系统留用的名字、太长的名字：不导入，说明原因', async t => {
  const {materials, projectId, workspace, source, add} = await setup(t);
  for (const name of ['aux.docx', 'NUL', 'Com1.tar.gz', 'lpt9.pdf', 'con .txt']) {
    const error = await rejects(workspace.importFile(projectId, source('a.pdf', '内容'), name), 'invalid');
    assert.match(error.message, /系统留用/, name);
  }
  for (const name of ['auxiliary.docx', 'com10.pdf', '说明.aux']) await add(source(name, name));
  const error = await rejects(workspace.importFile(projectId, source('a.pdf', '内容'), `${'长'.repeat(300)}.pdf`), 'invalid');
  assert.match(error.message, /名字太长/);
  assert.deepEqual(readdirSync(materials).sort(), ['auxiliary.docx', 'com10.pdf', '说明.aux'].sort());
});

test('放回登记的位置：没有就建那一层；有别的内容就放在旁边；内容不对、通到外面的都不放', async t => {
  const {outside, folder, materials, projectId, workspace, source} = await setup(t);
  const file = source('原件.pdf', '停车');
  const restore = (rel: string, sha = hash('停车')) => workspace.restore(projectId, file, rel, sha);
  await restore('项目资料/来函/甲方/a.pdf');
  assert.equal(readFileSync(path.join(materials, '来函', '甲方', 'a.pdf'), 'utf8'), '停车');
  await restore('项目资料/来函/甲方/a.pdf');
  assert.deepEqual(readdirSync(path.join(materials, '来函', '甲方')), ['a.pdf'], '已经在了就不多放');
  writeFileSync(path.join(materials, 'b.pdf'), '别的');
  await restore('项目资料/b.pdf');
  assert.deepEqual([readFileSync(path.join(materials, 'b.pdf'), 'utf8'), readFileSync(path.join(materials, 'b (2).pdf'), 'utf8')], ['别的', '停车']);

  await rejects(restore('项目资料/c.pdf', hash('别的内容')), 'changed');
  for (const rel of ['项目资料/../../下载/c.pdf', '工作文件/c.pdf', 'c.pdf']) await rejects(restore(rel), 'invalid');
  symlinkSync(outside, path.join(materials, '外面'), 'junction');
  await rejects(restore('项目资料/外面/新的/c.pdf'), 'invalid');
  assert.ok(!existsSync(path.join(outside, '新的')));
  assert.ok(!existsSync(path.join(materials, 'c.pdf')));
  rmSync(folder, {recursive: true});
  await rejects(restore('项目资料/c.pdf'), 'not_found');
  assert.ok(!existsSync(folder));
});
