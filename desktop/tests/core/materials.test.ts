import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {call, fixture, rejects, send} from '../helpers.ts';
import type {Fixture} from '../helpers.ts';
import type {Client} from '../../src/core/service.ts';

const hash = (content: string) => createHash('sha256').update(content).digest('hex');

// 按内容登记一份资料，没另说路径时就放在资料区顶层
const register = (f: Fixture, name: string, content: string, over: {rel_path?: string; size?: number; sha256?: string} = {}) =>
  send(f.member, 'registerMaterial', {
    project_id: f.projectId, name, rel_path: `项目资料/${name}`,
    sha256: hash(content), size: Buffer.byteLength(content), ...over,
  });
const list = (f: Fixture) => call(f.reader, 'listMaterials', {project_id: f.projectId});

test('同名文件登记为新版，旧版还在', async t => {
  const f = await fixture(t);
  const first = await register(f, '规划条件.PDF', '第一版');
  assert.equal(first.version, 1);
  assert.equal(first.duplicate, false);
  const second = await register(f, '规划条件.pdf', '第二版', {rel_path: '项目资料\\规划条件 (2).pdf'});
  assert.deepEqual(second, {material_id: first.material_id, version: 2, duplicate: false});

  const [material, ...others] = await list(f);
  assert.equal(others.length, 0);
  assert.equal(material.material_id, first.material_id);
  assert.equal(material.name, '规划条件.pdf');
  assert.equal(material.version, 2);
  assert.equal(material.sha256, hash('第二版'));
  assert.equal(material.rel_path, '项目资料/规划条件 (2).pdf');
  assert.equal(material.hidden, false);
  assert.deepEqual(material.versions.map((v: any) => [v.version, v.name, v.sha256, v.rel_path, v.created_by]), [
    [1, '规划条件.PDF', hash('第一版'), '项目资料/规划条件.PDF', f.users.member],
    [2, '规划条件.pdf', hash('第二版'), '项目资料/规划条件 (2).pdf', f.users.member],
  ]);
});

test('名字只是编码写法不同也算同名', async t => {
  const f = await fixture(t);
  const first = await register(f, 'é.pdf'.normalize('NFC'), '一');
  const second = await register(f, 'é.pdf'.normalize('NFD'), '二');
  assert.deepEqual(second, {material_id: first.material_id, version: 2, duplicate: false});
});

test('内容完全相同不重复登记', async t => {
  const f = await fixture(t);
  const first = await register(f, '任务书.pdf', '内容');
  const same = {material_id: first.material_id, version: 1, duplicate: true};
  assert.deepEqual(await register(f, '任务书.pdf', '内容'), same);
  assert.deepEqual(await register(f, '换个名字.pdf', '内容'), same);
  const materials = await list(f);
  assert.equal(materials.length, 1);
  assert.equal(materials[0].version, 1);
  assert.equal(materials[0].versions.length, 1);
});

test('改回旧内容算新版', async t => {
  const f = await fixture(t);
  const first = await register(f, '任务书.pdf', '甲');
  await register(f, '任务书.pdf', '乙');
  assert.deepEqual(await register(f, '任务书.pdf', '甲'), {material_id: first.material_id, version: 3, duplicate: false});
});

test('相对路径必须在项目资料区内', async t => {
  const f = await fixture(t);
  const paths = ['C:\\a.pdf', '/a.pdf', '项目资料/../a.pdf', '成果输出/a.pdf', 'a.pdf', '项目资料/', '项目资料//a.pdf'];
  for (const rel_path of paths) {
    await rejects(register(f, 'a.pdf', '内容', {rel_path}), 'invalid');
  }
  assert.deepEqual(await list(f), []);
  await register(f, 'a.pdf', '内容', {rel_path: '项目资料\\子目录\\a.pdf'});
  assert.equal((await list(f))[0].rel_path, '项目资料/子目录/a.pdf');
});

test('文件名、哈希和大小要合规', async t => {
  const f = await fixture(t);
  for (const name of ['', '.', '..', 'a/b.pdf', 'a\\b.pdf', 'a\n.pdf']) {
    await rejects(register(f, name, '内容', {rel_path: '项目资料/a.pdf'}), 'invalid');
  }
  for (const sha256 of [hash('内容').toUpperCase(), 'ab', 'g'.repeat(64)]) {
    await rejects(register(f, 'a.pdf', '内容', {sha256}), 'invalid');
  }
  for (const size of [-1, 1.5]) await rejects(register(f, 'a.pdf', '内容', {size}), 'invalid');
  assert.deepEqual(await list(f), []);
});

test('同一个哈希的大小对不上：不拒绝，沿用第一次记的', async t => {
  const f = await fixture(t);
  await register(f, 'a.pdf', '内容');
  assert.equal((await register(f, 'a.pdf', '内容', {size: 1})).duplicate, true);
  // 别的项目先登记过也不挡这个项目
  const other = await send(f.owner, 'createProject', {name: '另一个', module_id: 'k-test', type_id: null});
  const again = await send(f.owner, 'registerMaterial', {project_id: other.project_id, name: 'b.pdf',
    rel_path: '项目资料/b.pdf', sha256: hash('内容'), size: 1});
  assert.equal(again.duplicate, false);
  const [material] = await list(f);
  assert.equal(material.versions[0].size, Buffer.byteLength('内容'));
});

test('名字同资料甲、内容同资料乙的最新版：算乙的重复，甲不变', async t => {
  const f = await fixture(t);
  await register(f, '甲.pdf', '甲的内容');
  const b = await register(f, '乙.pdf', '乙的内容');
  const before = await list(f);
  assert.deepEqual(await register(f, '甲.pdf', '乙的内容'), {material_id: b.material_id, version: 1, duplicate: true});
  assert.deepEqual(await list(f), before);
});

test('只读成员不能登记', async t => {
  const f = await fixture(t);
  const input = {project_id: f.projectId, name: 'a.pdf', rel_path: '项目资料/a.pdf', sha256: hash('内容'), size: 6};
  await rejects(send(f.reader, 'registerMaterial', input), 'forbidden');
  await rejects(send(f.outsider, 'registerMaterial', input), 'not_found');
  await rejects(call(f.outsider, 'listMaterials', {project_id: f.projectId}), 'not_found');
  assert.deepEqual(await list(f), []);
});

test('负责人标的“不给 GPT 看”，成员不能取消；成员标的，哪个成员都能取消', async t => {
  const f = await fixture(t);
  const {material_id} = await register(f, 'a.pdf', '内容');
  await send(f.owner, 'setMember', {project_id: f.projectId, user_id: f.users.outsider, role: '成员'});
  const hide = (client: Client, hidden: boolean) => send(client, 'setMaterialHidden', {project_id: f.projectId, material_id, hidden});
  const hidden = async () => (await list(f))[0].hidden;

  await hide(f.member, true);
  await hide(f.outsider, true);
  await hide(f.outsider, false);
  assert.equal(await hidden(), false);

  await hide(f.owner, true);
  assert.match((await rejects(hide(f.member, false), 'forbidden')).message, /只有负责人能取消/);
  await hide(f.member, true); // 成员再标一次，也不会变成成员标的
  await rejects(hide(f.member, false), 'forbidden');
  assert.equal(await hidden(), true);
  await hide(f.owner, false);
  await hide(f.member, false);

  // 成员先标的，负责人再标，就归负责人；负责人取消以后，成员重新标的又归成员
  await hide(f.member, true);
  await hide(f.owner, true);
  await rejects(hide(f.member, false), 'forbidden');
  await hide(f.owner, false);
  await hide(f.member, true);
  await hide(f.outsider, false);
  assert.equal(await hidden(), false);
});

test('资料列表说明哪些只有负责人能取消“不给 GPT 看”', async t => {
  const f = await fixture(t);
  const {material_id} = await register(f, 'a.pdf', '内容');
  const hide = (client: Client, hidden: boolean) => send(client, 'setMaterialHidden', {project_id: f.projectId, material_id, hidden});
  const shown = async () => { const [item] = await list(f); return [item.hidden, item.hidden_by_owner]; };
  assert.deepEqual(await shown(), [false, false]);
  await hide(f.member, true);
  assert.deepEqual(await shown(), [true, false]);
  await hide(f.owner, true);
  assert.deepEqual(await shown(), [true, true]);
  await hide(f.owner, false);
  assert.deepEqual(await shown(), [false, false]);
});

test('隐藏的资料仍在列表里，可以再取消', async t => {
  const f = await fixture(t);
  const {material_id} = await register(f, 'a.pdf', '内容');
  const hide = (hidden: boolean, id = material_id, client = f.member) =>
    send(client, 'setMaterialHidden', {project_id: f.projectId, material_id: id, hidden});
  await hide(true);
  assert.equal((await list(f))[0].hidden, true);
  await hide(false);
  assert.equal((await list(f))[0].hidden, false);
  await rejects(hide(true, material_id, f.reader), 'forbidden');

  // 别的项目里的资料碰不到
  const other = await send(f.owner, 'createProject', {name: '另一个', module_id: 'k-test', type_id: null});
  await rejects(send(f.owner, 'setMaterialHidden', {project_id: other.project_id, material_id, hidden: true}), 'not_found');
  assert.equal((await list(f))[0].hidden, false);
});
