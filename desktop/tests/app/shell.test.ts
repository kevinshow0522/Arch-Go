// 用 Playwright 开真的窗口来测
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {setTimeout as sleep} from 'node:timers/promises';
import {tempDir} from '../helpers.ts';
import {openApp} from './window.ts';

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

test('内容安全策略：只能用应用自己的文件，连不上网，也不能临时写代码来运行', async t => {
  const {page} = await openApp(t, path.join(tempDir(t).dir, '数据'));
  const tried = await page.evaluate(async () => {
    const blocked: string[] = [];
    document.addEventListener('securitypolicyviolation', event => blocked.push(event.effectiveDirective));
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
      frame: await load('iframe', {src: 'https://example.com/'}).then(() => blocked.includes('frame-src')),
      outside: (await fetch('app://ki/../main.js').catch(() => null))?.status ?? null,
      camera: await fails(() => navigator.mediaDevices.getUserMedia({video: true})),
    };
  });
  assert.deepEqual(tried, {fetch: true, eval: true, inline: false, script: '没载入', image: '没载入', drawn: '载入了', frame: true,
    outside: null, camera: true});
});
