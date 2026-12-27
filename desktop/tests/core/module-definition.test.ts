import assert from 'node:assert/strict';
import {cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test, {after} from 'node:test';
import {ApiError} from '../../src/core/errors.ts';
import {loadModules} from '../../src/core/module-definition.ts';
import type {ResolvedDef} from '../../src/core/module-definition.ts';

const fixtures = path.join(import.meta.dirname, '..', 'fixtures');
const moduleRoot = path.join(fixtures, 'modules');
const skillRoot = path.join(fixtures, 'skills');
const definition = () => JSON.parse(readFileSync(path.join(moduleRoot, 'k-test', 'module.json'), 'utf8'));
const set = () => loadModules({moduleRoots: [moduleRoot], skillRoots: [skillRoot]});
const resolve = (moduleId: string, typeId: string | null) => set().resolve(moduleId, typeId);
const byId = (def: ResolvedDef, id: string) => def.steps.find(s => s.id === id)!;

const temps: string[] = [];
after(() => temps.forEach(dir => rmSync(dir, {recursive: true, force: true})));
function temp(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'ki-module-'));
  temps.push(dir);
  return dir;
}

function moduleDir(content: string): string {
  const root = temp();
  mkdirSync(path.join(root, 'k-test'));
  writeFileSync(path.join(root, 'k-test', 'module.json'), content);
  return root;
}

function refusal(content: string, skills = skillRoot): ApiError {
  const root = moduleDir(content);
  try {
    loadModules({moduleRoots: [root], skillRoots: [skills]});
  } catch (error) {
    assert.ok(error instanceof ApiError, String(error));
    assert.equal(error.code, 'invalid');
    assert.ok(!(error.message + JSON.stringify(error.details)).includes(root), '报错里不能有本机路径');
    return error;
  }
  return assert.fail('应该拒绝加载');
}

const broken = (patch: (d: any) => void) => {
  const d = definition();
  patch(d);
  return refusal(JSON.stringify(d));
};

test('读出步骤、章节和确认点', () => {
  assert.deepEqual(resolve('k-test', null).steps.map(s => s.id), ['T1', 'T2', 'T3', 'T4', 'T5']);
  const r = resolve('k-test', null);
  assert.equal(r.type_id, null);
  assert.deepEqual(r.chapters.map(c => c.id), ['甲', '乙']);
  assert.deepEqual(r.confirm_points.map(p => p.id), ['P1', 'P2', 'P3']);
  assert.deepEqual(set().list(), [{id: 'k-test', name: '测试模块', kind: '流程', types: [{id: '改造', name: '改造项目'}]}]);
});

test('没写的可选字段补上默认值', () => {
  const r = resolve('k-test', null);
  const first = byId(r, 'T1');
  assert.deepEqual(first.after, []);
  assert.deepEqual(first.concludes, []);
  assert.deepEqual(first.inputs, {from_parent: true, materials: [], tables: [], conclusions: []});
  assert.equal(first.method[0].file, 'SKILL.md');
  assert.ok(first.tools.includes('search_materials'));
  assert.deepEqual(byId(r, 'T2').output, {tables: {}});
  assert.deepEqual(r.confirm_points[2].mainline, {});
});

test('项目类型只列增减，原定义不变', () => {
  const modules = set();
  const r = modules.resolve('k-test', '改造');
  assert.equal(r.type_id, '改造');
  assert.deepEqual(r.steps.map(s => s.id), ['T1', 'T1x', 'T2', 'T3', 'T4']);
  assert.deepEqual(byId(r, 'T2').after, ['T1', 'T1x']);
  assert.equal(byId(r, 'T4').required, true);
  assert.deepEqual(r.confirm_points.map(p => p.id), ['P1', 'P2', 'P0']); // P3 随 T5 去掉
  assert.equal(modules.resolve('k-test', null).steps.length, 5);
  assert.equal(byId(modules.resolve('k-test', null), 'T4').required, false);
});

test('调用方改了拿到的定义，不影响下一次', () => {
  const modules = set();
  modules.resolve('k-test', null).steps.pop();
  assert.equal(modules.resolve('k-test', null).steps.length, 5);
});

test('没有这个模块或项目类型', () => {
  const notFound = (error: unknown) => error instanceof ApiError && error.code === 'not_found';
  assert.throws(() => resolve('没有', null), notFound);
  assert.throws(() => resolve('k-test', '没有'), notFound);
});

test('方法段落按标题切，含下级小节，不被代码块里的 ## 截断', () => {
  const modules = set();
  const [part] = modules.methodText(byId(modules.resolve('k-test', null), 'T2'));
  assert.equal(part.skill, 'test-skill');
  assert.equal(part.heading, '判断');
  assert.ok(part.text.startsWith('## 判断'));
  assert.ok(part.text.includes('### 判断的细则'));
  assert.ok(part.text.includes('## 假标题'));
  assert.ok(part.text.endsWith('细则到此为止。'));
  assert.ok(!part.text.includes('收尾'));
});

test('Windows 换行和文件头标记不影响切段落', () => {
  const skills = temp();
  cpSync(skillRoot, skills, {recursive: true});
  const file = path.join(skills, 'test-skill', 'SKILL.md');
  const text = readFileSync(file, 'utf8').replace(/\r?\n/g, '\r\n');
  writeFileSync(file, '\uFEFF' + text.slice(text.indexOf('## 收集')));
  const modules = loadModules({moduleRoots: [moduleRoot], skillRoots: [skills]});
  const parts = modules.methodText(byId(modules.resolve('k-test', null), 'T1'));
  assert.equal(parts[0].text, '## 收集\n\n把要用的东西列成清单。');
});

test('存下来的旧步骤引用的标题没有了：明确报错', () => {
  const modules = set();
  const step = byId(modules.resolve('k-test', null), 'T1');
  step.method[0].headings = ['改过名'];
  assert.throws(() => modules.methodText(step), (error: unknown) => error instanceof ApiError && error.code === 'not_found');
});

// 每一行改坏一处，加载都要拒绝，并在报错里写出模块、步骤和原因
const cases: [string, (d: any) => void, RegExp[]][] = [
  ['自动确认', d => { d.confirm_points[0].auto_confirm = true; }, [/auto_confirm/, /P1/]],
  ['给 GPT 确认工具', d => { d.steps[0].tools = ['confirm']; }, [/confirm/, /T1/]],
  ['给 GPT 用户方法', d => { d.steps[0].tools = ['authorizeWork']; }, [/authorizeWork/, /T1/]],
  ['关掉来源检查', d => { d.steps[0].output.source_check = false; }, [/source_check/, /T1/]],
  ['结论没有确认点', d => { d.confirm_points.pop(); }, [/乙\.1/, /T5/]],
  ['两步写同一条结论', d => { d.steps[4].concludes = ['甲.1']; }, [/甲\.1/, /T5/]],
  ['步骤成环', d => { d.steps[0].after = ['T3']; }, [/T1/, /环/]],
  ['引用不存在的步骤', d => { d.steps[1].after = ['T9']; }, [/T9/, /T2/]],
  ['要用的表上游没有', d => { d.steps[1].inputs.tables = ['没有']; }, [/没有/, /T2/]],
  ['方法标题找不到', d => { d.steps[0].method[0].headings = ['不存在']; }, [/不存在/, /T1/]],
  ['项目类型去掉别人要用的结论', d => { d.types[0].remove_steps = ['T3']; }, [/甲\.2/, /改造/, /T4/]],
  ['代码块里的标题不能当方法段落', d => { d.steps[0].method[0].headings = ['假标题']; }, [/假标题/]],
  ['工具缺少交回', d => { d.steps[0].tools = ['get_work_card', 'save_draft']; }, [/submit_package/]],
  ['项目类型把必做改成按需', d => { d.types[0].change_steps.T4.required = false; }, [/required/]],
  ['方法文件跑出 Skill 文件夹', d => { d.steps[0].method[0].file = '../test-skill/SKILL.md'; }, [/T1/, /file/]],
  ['项目类型改了没有的步骤', d => { d.types[0].change_steps.T9 = {required: true}; }, [/T9/]],
  ['写主线卡的结论不在本确认点', d => { d.confirm_points[0].mainline = {'甲.2': ['1']}; }, [/甲\.2/, /P1/]],
  ['确认点要确认没人写的结论', d => { d.confirm_points[0].conclusions.push('丙.1'); }, [/丙\.1/]],
  ['步骤编号重复', d => { d.steps[4].id = 'T4'; }, [/T4/, /重复/]],
  ['章节不存在', d => { d.steps[0].chapter = '丙'; }, [/丙/, /T1/]],
];
for (const [name, patch, messages] of cases) {
  test(`拒绝加载：${name}`, () => {
    const {message} = broken(patch);
    assert.match(message, /模块 k-test/);
    for (const expected of messages) assert.match(message, expected);
  });
}

test('一次列出全部问题', () => {
  const error = broken(d => {
    d.steps[0].auto_confirm = true;
    d.steps[1].after = ['T9'];
    d.steps[2].tools = ['confirm'];
  });
  for (const expected of [/auto_confirm/, /T9/, /confirm/]) assert.match(error.message, expected);
  assert.ok((error.details as {problems: string[]}).problems.length >= 3);
});

test('module.json 不是合法的 JSON', () => {
  assert.match(refusal('{').message, /k-test.*JSON/);
});

test('两个目录里有同一个模块编号', () => {
  assert.throws(() => loadModules({moduleRoots: [moduleRoot, moduleRoot], skillRoots: [skillRoot]}), /k-test.*重复/);
});
