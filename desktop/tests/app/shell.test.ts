// 用 Playwright 开真的窗口来测
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, statSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {setTimeout as sleep} from 'node:timers/promises';
import type {Page} from 'playwright';
import type {Ki} from '../../src/app/channel.ts';
import {openSettings} from '../../src/app/settings.ts';
import {closersOf, fixtures, tempDir} from '../helpers.ts';
import {ARGS, DESKTOP, ELECTRON, envFor, openApp, usedBefore} from './window.ts';

declare const window: {ki: Ki} & Record<string, any>;
type Ask = [kind: 'call' | 'local', method: any, input?: any];
const ask = (page: Page, ...[kind, method, input = {}]: Ask): Promise<any> =>
  page.evaluate(([kind, method, input]) => window.ki[kind as 'local'](method, input), [kind, method, input] as const);
async function done(page: Page, ...asked: Ask): Promise<any> {
  const reply = await ask(page, ...asked);
  return reply.ok ? reply.value : assert.fail(`${asked[1]} 没做成：${JSON.stringify(reply.error)}`);
}
async function eventually<T>(read: () => Promise<T>, good: (value: T) => boolean, every = 50): Promise<T> {
  for (const deadline = Date.now() + 20_000; ; await sleep(every)) {
    const value = await read();
    if (good(value)) return value;
    assert.ok(Date.now() < deadline, `一直没有等到，现在是 ${JSON.stringify(value)}`);
  }
}
// 像把文件拖进窗口那样，返回 window.ki 给的编号
async function drop(page: Page, files: string[]): Promise<string[]> {
  const input = await page.evaluateHandle(() => {
    const made = Object.assign(document.createElement('input'), {type: 'file', multiple: true});
    document.body.append(made);
    return made;
  });
  await input.asElement()!.setInputFiles(files);
  return page.evaluate(({files: picked}) => [...picked!].map(file => window.ki.pathOf(file)), input);
}
const words = (page: Page) => page.locator('body').innerText();

test('窗口里没有 require 和 process；打不开新窗口，跳不到别的网址', async t => {
  const {app, page} = await openApp(t, path.join(tempDir(t).dir, '数据'));
  assert.equal(page.url(), 'app://ki/');
  const names = ['require', 'process', 'module', 'Buffer', 'global', 'electron', 'ipcRenderer'];
  assert.deepEqual(await page.evaluate(list => list.filter(name => name in window), names), []);

  assert.equal(await page.evaluate(() => window.open('https://example.com/')), null);
  assert.equal(await page.evaluate(() => window.open('app://ki/')), null);
  for (const url of ['https://example.com/', 'http://127.0.0.1:9/', 'file:///etc/hosts', 'data:text/html,hi', 'app://other/']) {
    await page.evaluate(to => { location.href = to; }, url);
    await page.evaluate(to => {
      const link = document.body.appendChild(document.createElement('a'));
      Object.assign(link, {href: to, target: '_blank'});
      link.click();
      link.remove();
    }, url);
  }
  await sleep(300);
  assert.equal(page.url(), 'app://ki/');
  assert.equal(app.windows().length, 1);
});

test('打包好的计算进程在 Electron 里开得起来', async t => {
  const {app} = await openApp(t, path.join(tempDir(t).dir, '数据'));
  const answers = await app.evaluate(({utilityProcess}, script) => new Promise<unknown[]>(resolve => {
    const child = utilityProcess.fork(script, [], {stdio: 'ignore'});
    const got: unknown[] = [];
    child.on('message', message => {
      got.push(message);
      if (got.length === 1) return child.postMessage({type: 'look', id: 7, module_id: '没有这件事', files: {}, setup: {}});
      child.kill();
      resolve(got);
    });
    child.on('exit', () => resolve(got));
    child.postMessage({type: 'setup'});
  }), path.join(DESKTOP, 'dist', 'things.js')) as any[];
  assert.deepEqual(answers.map(({type, id}) => [type, id]), [['ready', undefined], ['failed', 7]]);
});

test('十个板块都在；还没接入的事开不了', async t => {
  const {dataDir} = await usedBefore(t);
  const {page} = await openApp(t, dataDir);
  const boards = await done(page, 'local', 'listThings');
  assert.deepEqual(boards.map((item: any) => item.name),
    ['项目管理', '资料库', '甲方沟通', '前期研究', '城市更新', '建筑设计', '室内设计', '设计表达', '设计校审', '经营管理']);
  const listed = boards.flatMap((item: any) => item.things);
  const known = new Map((await done(page, 'call', 'listModules')).map((item: any) => [item.id, item.gives]));
  for (const {module_id, gives} of listed.filter((item: any) => item.module_id)) assert.equal(gives, known.get(module_id), '模块打包时带上了');
  for (const {module_id, ready} of listed) {
    if (ready) continue;
    const reply = await ask(page, 'local', 'openThing', {module_id: module_id ?? '没有'});
    assert.equal(reply.error.code, 'blocked');
  }
  assert.deepEqual(await done(page, 'call', 'listAlone'), []);
});

test('不下载；页面不让关也照样关', async t => {
  const {dir, dataDir} = await usedBefore(t);
  const {app, page} = await openApp(t, dataDir);
  await app.evaluate(({session}, folder) => {
    (globalThis as any).downloads = [];
    session.defaultSession.on('will-download', (event: Electron.Event, item: Electron.DownloadItem) => {
      item.setSavePath(`${folder}/下载的`); // 真的下载时不弹窗口
      (globalThis as any).downloads.push(event.defaultPrevented);
    });
  }, dir);
  await page.evaluate(() => {
    const link = Object.assign(document.createElement('a'), {href: 'data:application/octet-stream,abc', download: '甲.bin'});
    document.body.append(link);
    link.click();
    addEventListener('beforeunload', event => event.preventDefault());
  });
  const tried = await eventually(() => app.evaluate(() => (globalThis as any).downloads), list => list.length > 0);
  assert.deepEqual(tried, [true]);
  await page.locator('body').click(); // 点过页面以后，页面才拦得住关窗口
  const exited = once(app.process(), 'exit');
  await app.evaluate(({BrowserWindow}) => { setTimeout(() => BrowserWindow.getAllWindows()[0]!.close(), 50); });
  assert.equal(await Promise.race([exited.then(() => '关了'), sleep(10_000).then(() => '关不掉')]), '关了');
  assert.ok(!existsSync(path.join(dir, '下载的')));
});

test('界面的文件不全，开不了窗口：说一声就退出，不留一个看不见的进程占着', async t => {
  const {dir, dataDir} = await usedBefore(t);
  const broken = path.join(dir, '不全的应用');
  mkdirSync(path.join(broken, 'dist'), {recursive: true});
  for (const name of ['main.js', 'preload.cjs']) copyFileSync(path.join(DESKTOP, 'dist', name), path.join(broken, 'dist', name));
  writeFileSync(path.join(broken, 'package.json'), '{"name": "ki", "type": "module", "main": "start.js"}');
  // 系统的提示窗口要人点，换成写进文件
  writeFileSync(path.join(broken, 'start.js'), `import {writeFileSync} from 'node:fs';
    import {dialog} from 'electron';
    dialog.showErrorBox = (...said) => writeFileSync(process.env.SAID, said.join('：'));
    await import('./dist/main.js');`);
  const said = path.join(dir, '说的话');
  const child = spawn(ELECTRON, [...ARGS.slice(0, -1), broken], {env: {...envFor(dataDir), SAID: said}, stdio: 'ignore'});
  closersOf(t).push({close: () => { child.kill('SIGKILL'); }});
  const exited = once(child, 'exit').then(() => '退出了');
  assert.equal(await Promise.race([exited, sleep(10_000).then(() => '还在')]), '退出了');
  assert.match(readFileSync(said, 'utf8'), /^KI Arch 打不开：应用的文件可能不全/);
});

test('内容安全策略：只能用应用自己的文件，连不上网，也不能临时写代码来运行', async t => {
  const {page} = await openApp(t, path.join(tempDir(t).dir, '数据'));
  const tried = await page.evaluate(async () => {
    // 内嵌的网页被拦下时也会报“载入了”，所以看有没有报违反策略；它可能比“载入了”晚一点到
    const frameBlocked = new Promise<boolean>(resolve => {
      document.addEventListener('securitypolicyviolation', event => { if (event.effectiveDirective === 'frame-src') resolve(true); });
      setTimeout(() => resolve(false), 10_000);
    });
    // 隔一下再做：测试工具直接叫的那一下，不受这个策略管
    const fails = (run: () => unknown) => new Promise(resolve => setTimeout(resolve, 50)).then(run).then(() => false, () => true);
    const load = (tag: 'img' | 'script' | 'iframe', props: object) => new Promise<string>(resolve => {
      const item = Object.assign(document.createElement(tag), props);
      item.onload = () => resolve('载入了');
      item.onerror = () => resolve('没载入');
      document.body.append(item);
      setTimeout(() => resolve('没有动静'), 500);
    });
    return {
      fetch: await fails(() => fetch('https://example.com/')),
      eval: await fails(() => (0, eval)('1')),
      inline: await load('script', {textContent: 'window.ran = true'}).then(() => 'ran' in window),
      script: await load('script', {src: 'https://example.com/a.js'}),
      image: await load('img', {src: 'https://example.com/a.png'}),
      drawn: await load('img', {src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg=='}), // 页面图就是这样显示的
      frame: await load('iframe', {src: 'https://example.com/'}).then(() => frameBlocked),
      outside: (await fetch('app://ki/../main.js').catch(() => null))?.status ?? null,
      camera: await fails(() => navigator.mediaDevices.getUserMedia({video: true})),
    };
  });
  assert.deepEqual(tried, {fetch: true, eval: true, inline: false, script: '没载入', image: '没载入', drawn: '载入了', frame: true,
    outside: null, camera: true});
});

test('没有登录时，应用自己不连任何地方', async t => {
  const asked: string[] = [];
  const proxy = createServer().on('connect', (request, socket) => {
    asked.push(request.url!);
    socket.destroy();
  }).on('request', (request, response) => {
    asked.push(request.url!);
    response.destroy();
  }).listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  t.after(() => proxy.close());
  const {dataDir} = await usedBefore(t);
  const {page} = await openApp(t, dataDir, [`--proxy-server=http://127.0.0.1:${(proxy.address() as AddressInfo).port}`]);
  await page.getByText('周宁，你好').waitFor();
  await sleep(5000);
  assert.deepEqual(asked, []);
});

test('第一次打开：问名字，看过“资料会发给 OpenAI”的说明后才能进', async t => {
  const dataDir = path.join(tempDir(t).dir, '数据');
  const {page, close} = await openApp(t, dataDir);
  const go = page.getByRole('button', {name: '开始使用'});
  await go.waitFor();
  assert.match(await words(page), /OpenAI/);
  assert.match(await words(page), /不给 GPT 看/);
  assert.equal(await go.isDisabled(), true);
  await page.getByLabel('你的名字').fill('周宁');
  assert.equal(await go.isDisabled(), true, '还没看说明');
  await page.getByLabel('我知道了').check();
  await page.getByLabel('你的名字').fill('  ');
  assert.equal(await go.isDisabled(), true, '名字是空的');
  // 绕过界面直接叫，主进程也不让
  assert.equal((await ask(page, 'call', 'listProjects')).error.code, 'blocked');
  assert.equal((await ask(page, 'local', 'setUp', {name: '周宁', notice_seen: false})).error.code, 'invalid');

  await page.getByLabel('你的名字').fill('周宁');
  await go.click();
  await page.getByText('周宁，你好').waitFor();
  assert.deepEqual(await done(page, 'call', 'listProjects'), []);
  await close();
  assert.equal(openSettings(dataDir).read().notice_seen, true);
});

test('再开一次：不再问；第二个窗口不出现，原窗口到前面', async t => {
  const {dataDir} = await usedBefore(t);
  const {app, page} = await openApp(t, dataDir);
  await page.getByText('周宁，你好').waitFor();
  assert.equal(await page.getByRole('button').count(), 0);

  await app.evaluate(({BrowserWindow}) => {
    const [own] = BrowserWindow.getAllWindows();
    const focus = own!.focus.bind(own);
    own!.focus = () => {
      (globalThis as any).focused = true;
      focus();
    };
    own!.hide();
  });
  const second = spawn(ELECTRON, ARGS, {env: envFor(dataDir), stdio: 'ignore'});
  const [code] = await once(second, 'exit');
  assert.equal(code, 0);
  const state = () => app.evaluate(({BrowserWindow}) => ({windows: BrowserWindow.getAllWindows().length,
    shown: BrowserWindow.getAllWindows()[0]!.isVisible(), focused: (globalThis as any).focused === true}));
  assert.deepEqual(await eventually(state, ({shown}) => shown), {windows: 1, shown: true, focused: true});
});

test('数据在指定的目录里，路径含中文和空格也行；只收一次尾', async t => {
  const {dir, dataDir} = await usedBefore(t);
  const first = await openApp(t, dataDir);
  await first.page.getByText('周宁，你好').waitFor();
  const paths = await first.app.evaluate(({app}) => (['userData', 'sessionData', 'crashDumps'] as const).map(name => app.getPath(name)));
  for (const place of paths) assert.ok(place.startsWith(dataDir + path.sep), place);
  await first.close();
  for (const name of ['project.db', 'text.db', 'settings.json', 'folders.json', 'logs', 'electron']) assert.ok(existsSync(path.join(dataDir, name)), name);
  assert.deepEqual(readdirSync(dir).sort(), ['应用 数据', '沿河 步道'].sort());
  const [log] = readdirSync(path.join(dataDir, 'logs'));
  assert.equal(readFileSync(path.join(dataDir, 'logs', log!), 'utf8').match(/ 关了$/gm)?.length, 1);
});

test('窗口大小记得住', async t => {
  const {dataDir} = await usedBefore(t);
  const first = await openApp(t, dataDir);
  await first.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0]!.setSize(1000, 650)); // Windows 自动检查的屏幕只有 1024×768
  await first.close();
  const again = await openApp(t, dataDir);
  assert.deepEqual(await again.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0]!.getSize()), [1000, 650]);
});

test('项目库版本过新、损坏：显示说明，不写入', async t => {
  for (const [spoil, says] of [
    [(file: string) => {
      const db = new DatabaseSync(file);
      db.exec('PRAGMA journal_mode = DELETE; PRAGMA user_version = 99');
      db.close();
    }, /更新的应用建的.*没有打开，也没有改动它/],
    [(file: string) => writeFileSync(file, '这不是项目库'.repeat(1000)), /没有打开，也没有改动它/],
  ] as const) {
    const {dataDir} = await usedBefore(t);
    const file = path.join(dataDir, 'project.db');
    spoil(file);
    const [before, {mtimeMs}] = [readFileSync(file), statSync(file)];
    const {page, close} = await openApp(t, dataDir);
    await page.getByText(says).waitFor();
    assert.doesNotMatch(await words(page), /你的名字|user_version|Error/);
    for (const asked of [['call', 'listProjects'], ['local', 'setUp', {name: '周宁', notice_seen: true}]] as Ask[]) {
      assert.match((await ask(page, ...asked)).error.message, says);
    }
    await close();
    assert.deepEqual(readFileSync(file), before);
    assert.equal(statSync(file).mtimeMs, mtimeMs);
    assert.deepEqual(readdirSync(dataDir).filter(name => name.startsWith('project')), ['project.db']);
  }
});

test('设置一时读不出来：说明原因，不当成第一次打开；能读了还是原来的', async t => {
  const {dir, dataDir, user_id} = await usedBefore(t);
  const file = path.join(dataDir, 'settings.json');
  renameSync(file, path.join(dir, '挪开的'));
  mkdirSync(file); // 用文件夹占着这个名字，代替被别的程序锁住
  const first = await openApp(t, dataDir);
  await first.page.getByText(/应用的设置现在读不出来/).waitFor();
  assert.equal(await first.page.getByRole('button').count(), 0);
  await first.close();
  rmdirSync(file);
  renameSync(path.join(dir, '挪开的'), file);
  const again = await openApp(t, dataDir);
  await again.page.getByText('周宁，你好').waitFor();
  await again.close();
  assert.equal(openSettings(dataDir).read().user_id, user_id);
});

test('项目文件夹不在：folderState 说明原因，不建新文件夹', async t => {
  const {dataDir, folder, project_id} = await usedBefore(t);
  renameSync(folder, `${folder} 拔掉了`);
  const {page} = await openApp(t, dataDir);
  assert.equal((await done(page, 'call', 'getProject', {project_id})).name, '沿河步道', '项目照样能打开看');
  const state = await done(page, 'local', 'folderState', {project_id});
  assert.equal(state.usable, false);
  assert.match(state.reason, /移动硬盘/);
  assert.equal(existsSync(folder), false);
  renameSync(`${folder} 拔掉了`, folder);
  assert.deepEqual(await done(page, 'local', 'folderState', {project_id}), {usable: true, reason: null});
});

test('窗口里只有 window.ki 的四样；别的窗口叫它，不理', async t => {
  const {dir, dataDir, project_id} = await usedBefore(t);
  const {app, page} = await openApp(t, dataDir);
  assert.deepEqual(await page.evaluate(() => Object.keys(window.ki).sort()), ['call', 'local', 'onChange', 'pathOf']);
  assert.equal((await ask(page, 'call', 'openRunToken', {run_id: 'x'})).error.code, 'forbidden');

  const opening = app.waitForEvent('window');
  await app.evaluate(({app: own, BrowserWindow}) => {
    const other = new BrowserWindow({show: false, webPreferences: {preload: `${own.getAppPath()}/dist/preload.cjs`, sandbox: true}});
    void other.loadURL('app://ki/');
  });
  const other = await opening;
  await other.waitForFunction(() => 'ki' in window);
  for (const asked of [['call', 'listProjects'], ['local', 'getSettings'], ['local', 'setUp', {name: '别人', notice_seen: true}]] as Ask[]) {
    assert.equal((await ask(other, ...asked)).error.code, 'forbidden');
  }
  const file = path.join(dir, '别的窗口拖的.txt');
  writeFileSync(file, '');
  assert.equal((await ask(page, 'local', 'previewImport', {project_id, files: await drop(other, [file])})).error.code, 'invalid');
  assert.equal((await done(page, 'local', 'previewImport', {project_id, files: await drop(page, [file])})).files.length, 1);
});

test('项目文件夹只认在系统的窗口里选过的；选文件也走系统的窗口', async t => {
  const {dataDir, folder, project_id} = await usedBefore(t);
  const {app, page} = await openApp(t, dataDir);
  const choose = (...chosen: string[]) => app.evaluate(({dialog}, filePaths) => {
    dialog.showOpenDialog = async () => ({canceled: !filePaths.length, filePaths});
  }, chosen);
  assert.equal((await ask(page, 'local', 'bindFolder', {project_id, folder})).error.code, 'invalid');
  await choose();
  assert.deepEqual(await done(page, 'local', 'chooseFolder'), {folder: null});
  assert.deepEqual(await done(page, 'local', 'chooseFiles', {what: '文件'}), {files: []});
  await choose(folder);
  assert.deepEqual(await done(page, 'local', 'chooseFolder'), {folder});
  assert.equal(await done(page, 'local', 'bindFolder', {project_id, folder}), null);
  const {files: [{id, name}]} = await done(page, 'local', 'chooseFiles', {what: '文件夹'});
  assert.equal(name, '沿河 步道');
  assert.deepEqual(await done(page, 'local', 'previewImport', {project_id, files: [id]}), {files: [], skipped: [
    {name: '工作文件', reason: '项目自己的文件夹，不是资料'}, {name: '成果输出', reason: '项目自己的文件夹，不是资料'}]});
});

test('拖进来的文件：核对、导入、在单独的进程里读完、搜到、看到那一页；关掉重开还在', async t => {
  const {dir, dataDir, folder, project_id} = await usedBefore(t);
  const outside = path.join(dir, '来 件');
  mkdirSync(outside);
  const files = ['规划条件.pdf', '设计说明.docx', '指标表.xlsx', '扫描件.pdf', '现场照片.jpg'].map(name => {
    copyFileSync(path.join(fixtures, 'files', name), path.join(outside, name));
    return path.join(outside, name);
  });
  const first = await openApp(t, dataDir);
  const {page} = first;
  await page.evaluate(() => {
    window.changes = [];
    window.stop = window.ki.onChange(change => window.changes.push(change));
  });
  const dropped = await drop(page, files);
  assert.ok(!dropped.join().includes('来 件'), '窗口只拿到编号');
  const made = await page.evaluate(() => window.ki.pathOf(new File(['编出来的'], '规划条件.pdf')));
  for (const bad of [files[0], made]) {
    assert.equal((await ask(page, 'local', 'previewImport', {project_id, files: [bad]})).error.code, 'invalid');
  }

  const preview = await done(page, 'local', 'previewImport', {project_id, files: dropped});
  assert.ok(!JSON.stringify(preview).includes(JSON.stringify(dir).slice(1, -1)));
  const results = await done(page, 'local', 'runImport', {project_id, files: preview.files.map(({id}: any) => ({id}))});
  assert.deepEqual(results.map((item: any) => item.result), files.map(() => '已导入'));
  const read = await eventually(() => done(page, 'local', 'readState', {project_id}), state => state.waiting === 0);
  assert.deepEqual([read.stopped, read.files.map((file: any) => file.state.state)], [null, ['已读', '已读', '已读', '扫描件', '扫描件']]);
  assert.ok(await page.evaluate(() => window.changes.some((change: any) => change.what === '资料')));
  await page.evaluate(() => { window.stop(); });

  const {hits: [hit]} = await done(page, 'local', 'searchPages', {project_id, query: '容积率'});
  assert.equal(hit.name, '规划条件.pdf');
  const {material_id, version, page: number} = hit;
  for (const shown of [{material_id, version, page: number}, {material_id: read.files[4].material_id, version: 1, page: 1}]) {
    const {image, width, height} = await done(page, 'local', 'pageImage', {project_id, ...shown});
    const size = await page.evaluate(async src => {
      const picture = Object.assign(new Image(), {src});
      await picture.decode();
      return [picture.naturalWidth, picture.naturalHeight];
    }, image);
    assert.deepEqual(size, [width, height]);
  }
  await first.close();
  assert.deepEqual(readdirSync(path.join(folder, '项目资料')).sort(), files.map(file => path.basename(file)).sort());
  const logs = readdirSync(path.join(dataDir, 'logs')).map(name => readFileSync(path.join(dataDir, 'logs', name), 'utf8')).join('');
  for (const bad of [dir, '来 件', '规划条件', '容积率']) assert.ok(!logs.includes(bad), `日志里有 ${bad}`);

  const again = await openApp(t, dataDir);
  assert.equal((await done(again.page, 'local', 'searchPages', {project_id, query: '容积率'})).hits.length > 0, true);
});

test('导入到一半关应用，接着导到一半又被强行结束：重开后不自己接着导；说接着才导，一份不少也不重复', async t => {
  const {dir, dataDir, folder, project_id} = await usedBefore(t);
  const outside = path.join(dir, '来件');
  mkdirSync(outside);
  const names = Array.from({length: 60}, (_, i) => `第 ${i} 份.txt`);
  for (const name of names) writeFileSync(path.join(outside, name), `${name} ${'字'.repeat(200_000)}`);
  const inside = () => readdirSync(path.join(folder, '项目资料'));
  const more = (count: number) => eventually(async () => inside().length, length => length > count + 2, 2);
  const unfinished = async (page: Page) => {
    const [item, ...others] = await done(page, 'local', 'unfinishedImports');
    assert.deepEqual([item.project_id, others], [project_id, []]);
    const {length} = await done(page, 'call', 'listMaterials', {project_id});
    await eventually(async () => inside(), files => !files.some(name => name.endsWith('.tmp'))); // 复制到一半的清掉了
    assert.ok([0, 1].includes(inside().length - length), '放进去还没来得及登记的，最多一份，留着');
    assert.ok([0, 1].includes(length + item.files - names.length), '刚登记、还没来得及记下的，最多一份');
    return item.files;
  };

  const first = await openApp(t, dataDir);
  const {files} = await done(first.page, 'local', 'previewImport',
    {project_id, files: await drop(first.page, names.map(name => path.join(outside, name)))});
  void ask(first.page, 'local', 'runImport', {project_id, files: files.map(({id}: any) => ({id}))}).catch(() => {}); // 窗口先关了，回答收不到
  await more(0);
  await first.close();

  const second = await openApp(t, dataDir);
  const left = await unfinished(second.page);
  assert.ok(left > 0 && left < names.length, `要在导入到一半时关，还有 ${left} 份`);
  const before = inside().length;
  await sleep(500);
  assert.equal(inside().length, before, '没说接着，就不动');
  // Windows 上 process() 是外面那层命令行，结束了它，应用还开着。要结束的是应用自己
  const pid = await second.app.evaluate(() => process.pid);
  const exited = once(second.app.process(), 'exit');
  void ask(second.page, 'local', 'resumeImport', {project_id, go_on: true}).catch(() => {});
  await more(before);
  process.kill(pid, 'SIGKILL');
  await exited;

  const third = await openApp(t, dataDir);
  const last = await unfinished(third.page);
  assert.ok(last > 0 && last < left, `要在接着导到一半时结束，还有 ${last} 份`);
  const results = await done(third.page, 'local', 'resumeImport', {project_id, go_on: true});
  assert.equal(results.filter((item: any) => item.result !== '没导入').length, last);
  assert.deepEqual(await done(third.page, 'local', 'unfinishedImports'), []);
  const materials = await done(third.page, 'call', 'listMaterials', {project_id});
  assert.deepEqual(materials.map((item: any) => [item.name, item.version]).sort(), names.map(name => [name, 1]).sort());
  assert.deepEqual(inside().sort(), [...names].sort());
  const state = await eventually(() => done(third.page, 'local', 'readState', {project_id}), ({waiting}) => waiting === 0);
  assert.ok(state.files.every((file: any) => file.state.state === '已读'));
});

test('正在关的时候又双击了图标：关好以后自己再打开', async t => {
  const {dir, dataDir} = await usedBefore(t);
  const {app, close} = await openApp(t, dataDir);
  const mark = path.join(dir, '再打开');
  await app.evaluate(({app: own}, file) => {
    own.relaunch = () => process.getBuiltinModule('fs').writeFileSync(file, ''); // 只看有没有叫它，不真的再开一份
    setTimeout(() => {
      own.quit();
      own.emit('second-instance');
    }, 100);
  }, mark);
  await once(app.process(), 'exit');
  await close();
  assert.ok(existsSync(mark));
});

test('登录信息：真的用系统的加密来存，关掉重开还解得开；连不上时说明，不带出令牌', async t => {
  const {dataDir} = await usedBefore(t);
  const first = await openApp(t, dataDir);
  assert.deepEqual(await done(first.page, 'local', 'loginState'), {status: '没登录', models: [], message: null});
  const saved = {accessToken: 'access-made-up', refreshToken: 'refresh-made-up', expiresAt: Date.now() + 3_600_000, clientId: 'client-made-up', hostId: 'urn:uuid:made-up'};
  const data = await first.app.evaluate(async ({safeStorage}, text) =>
    await safeStorage.isAsyncEncryptionAvailable() ? (await safeStorage.encryptStringAsync(text)).toString('base64') : null, JSON.stringify(saved));
  assert.ok(data !== null, '这台电脑不能加密');
  await first.close();
  writeFileSync(path.join(dataDir, 'login.bin'), Buffer.from(data, 'base64'));
  assert.ok(!readFileSync(path.join(dataDir, 'login.bin')).includes('made-up'));

  const {page} = await openApp(t, dataDir, ['--proxy-server=http://127.0.0.1:9']); // 连不出去
  const state = await eventually(() => done(page, 'local', 'loginState'), ({status}) => status !== '已登录');
  assert.deepEqual([state.status, state.models], ['连不上', []]);
  assert.match(state.message, /连接 OpenAI 失败/);
  assert.ok(!JSON.stringify(state).includes('made-up'));
});
