// 一台电脑：真的项目服务、项目文件夹和文字库，加上窗口能用的通道。读文件的程序、登录和 Electron 做的事是假的
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {existsSync, mkdirSync, readdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import type {TestContext} from 'node:test';
import {setTimeout as sleep} from 'node:timers/promises';
import {gatherChanges, openChannel} from '../../src/app/channel.ts';
import type {Change, Reply} from '../../src/app/channel.ts';
import {openHost} from '../../src/app/host.ts';
import type {HostOptions} from '../../src/app/host.ts';
import type {Desktop} from '../../src/app/local-method.ts';
import type {Account} from '../../src/app/login.ts';
import {openSettings} from '../../src/app/settings.ts';
import type {Json} from '../../src/core/errors.ts';
import type {ModuleSet} from '../../src/core/module-definition.ts';
import type {Service} from '../../src/core/service.ts';
import {startCalculator} from '../../src/local/calculator.ts';
import {openWorkspace} from '../../src/local/workspace.ts';
import {double} from '../fixtures/things/double.ts';
import {bench, fixtures} from '../helpers.ts';
import {fakeReader} from '../local/desk.ts';

type Fields = {[key: string]: Json};

export async function computer(t: TestContext, {ready = true, modules, ...options}: {ready?: boolean; modules?: ModuleSet} & Partial<HostOptions> = {}) {
  const f = await bench(t, {modules});
  const dataDir = path.join(f.dir, '应用 数据');
  const folder = path.join(f.dir, '项目 甲');
  const outside = path.join(f.dir, '下载');
  for (const dir of [folder, outside]) mkdirSync(dir);
  await openWorkspace(dataDir).bind(f.projectId, folder);
  const settings = openSettings(dataDir);
  if (ready) settings.write({user_id: f.users.owner, notice_seen: true});

  const tokens: string[] = []; // 发出过的凭证，用来查有没有带给窗口
  const screen = {folder: null as string | null, files: [] as string[], opened: [] as string[], shown: [] as string[], canOpen: true,
    saveTo: null as string | null, suggested: [] as string[]}; // saveTo 是另存为时选的位置，null 是取消；suggested 是建议过的名字
  const desktop: Desktop = {
    chooseFolder: async () => screen.folder,
    chooseFiles: async () => screen.files,
    open: async file => screen.canOpen && screen.opened.push(file) > 0,
    showInFolder: file => { screen.shown.push(file); },
    saveFile: async name => screen.suggested.push(name) ? screen.saveTo : null,
  };
  const account: Account = {
    state: async () => ({status: '已登录', models: [{slug: 'gpt-a', name: '甲模型'}], message: null}),
    login: async () => {}, cancel() {}, logout: async () => {},
    session: async () => ({accessToken: 'access-secret', expiresAt: 0}), close: async () => {},
  };
  const reader = fakeReader();
  const logged: string[] = [];
  const told: Change[] = [];
  const changes = gatherChanges(change => { told.push(change); });
  const log = {note: (text: string) => { logged.push(text); }, error: (what: string, error: unknown) => { logged.push(`${what} ${error}`); }};
  // 打开应用。可以关了再打开
  function boot(opened: Service, more: Partial<HostOptions>) {
    const service = {...opened, issueUserCredential(userId: string) {
      const token = opened.issueUserCredential(userId);
      tokens.push(token);
      return token;
    }};
    // 会算的只有一件假的：翻一倍
    const calculator = startCalculator({script: path.join(fixtures, 'things', 'child.ts'), onTrouble: trouble => log.error('没有算成', trouble)});
    const host = openHost({dataDir, service, settings, account, reader, calculator, things: [double], desktop, log, changed: changes.add, ...more});
    f.closers.push({close: () => host.close()});
    host.start();
    return {host, channel: openChannel({host: () => host, changed: changes.add, log})};
  }
  const running = boot(f.service, options);

  const answers: string[] = []; // 窗口收到的每一个回答，原样
  async function ask(kind: 'call' | 'local', method: string, input: Json = {}): Promise<Reply<any>> {
    const reply = await running.channel.answer(true, kind, method, input);
    answers.push(JSON.stringify(reply));
    assert.deepEqual(JSON.parse(answers.at(-1)!), reply, '只能是普通数据');
    return reply;
  }
  async function done(kind: 'call' | 'local', method: string, input?: Json): Promise<any> {
    const reply = await ask(kind, method, input);
    return reply.ok ? reply.value : assert.fail(`${method} 没做成：${JSON.stringify(reply.error)}`);
  }
  const project_id = f.projectId;
  // 像用户那样把文件拖进窗口，返回窗口拿到的编号
  const drop = (...files: string[]) => files.map(file => {
    const id = `拖入-${randomUUID()}`;
    running.host.dropped(id, file);
    return id;
  });
  return {
    ...f, project_id, dataDir, folder, outside, settings, reader, account, screen, tokens, logged, told, answers, ask,
    get host() { return running.host; },
    get channel() { return running.channel; },
    async restart(more: Partial<HostOptions> = {}) {
      await running.host.close();
      Object.assign(running, boot(f.open(), more));
    },
    materials: path.join(folder, '项目资料'),
    files: () => existsSync(path.join(folder, '项目资料')) ? readdirSync(path.join(folder, '项目资料')).sort() : null,
    call: (method: string, input?: Fields) => done('call', method, input),
    write: (method: string, input: Fields) => done('call', method, {request_id: randomUUID(), ...input}),
    local: (method: string, input?: Fields) => done('local', method, input),
    async refused(kind: 'call' | 'local', method: string, input: Json, code: string) {
      const reply = await ask(kind, method, input);
      assert.ok(!reply.ok, `${method} 应该被拒绝（${code}）`);
      assert.equal(reply.error.code, code, `${method}：${reply.error.message}`);
      assert.match(reply.error.message.replaceAll(/ChatGPT|GPT|OpenAI/g, ''), /^[^A-Za-z]*[。？]$/, '要说中文');
      return reply.error;
    },
    // 在项目外面放一份文件
    source(name: string, content: string, sub = '来件'): string {
      mkdirSync(path.join(outside, sub), {recursive: true});
      writeFileSync(path.join(outside, sub, name), content);
      return path.join(outside, sub, name);
    },
    drop,
    // 像用户那样选一次文件夹。回答里有位置，不记进 answers
    async pick(chosen: string) {
      screen.folder = chosen;
      await running.channel.answer(true, 'local', 'chooseFolder', {});
      return chosen;
    },
    // 像用户那样：拖文件进来、看核对表、导入
    async bring(...files: string[]) {
      const preview = await done('local', 'previewImport', {project_id, files: drop(...files)});
      return done('local', 'runImport', {project_id, files: preview.files.map(({id}: {id: string}) => ({id}))});
    },
    async allRead() {
      for (const deadline = Date.now() + 10_000; ;) {
        const state = await done('local', 'readState', {project_id});
        if (!state.waiting && state.files.every((file: any) => file.state)) return state;
        assert.ok(Date.now() < deadline, `一直没读完：${JSON.stringify(state)}`);
        await sleep(5);
      }
    },
  };
}
export type Computer = Awaited<ReturnType<typeof computer>>;
