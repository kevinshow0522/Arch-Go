import assert from 'node:assert/strict';
import {closeSync, existsSync, openSync, readSync, renameSync, rmSync, truncateSync, writeFileSync, writeSync} from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {ApiError} from '../../src/core/errors.ts';
import {REASONS} from '../../src/local/extract/common.ts';
import {EXTRACT_VERSION} from '../../src/local/extract/index.ts';
import {openLibrary} from '../../src/local/library.ts';
import {startReader} from '../../src/local/reader-process.ts';
import {normalize} from '../../src/local/text-match.ts';
import {hashFile} from '../../src/local/workspace.ts';
import {fixtures, send, stillOpen} from '../helpers.ts';
import {desk, hash, readContent, until} from './desk.ts';

const marked = ({snippet, marks}: {snippet: string; marks: [number, number][]}) => marks.map(([from, to]) => snippet.slice(from, to));

// 不经过读文件，直接往文字库里放
function filler(db: DatabaseSync) {
  const file = db.prepare(`INSERT INTO files (sha256, rule_version, state, unit, count, reason, ext, retry)
    VALUES (?, ?, '已读', '页', ?, NULL, '.pdf', 0)`);
  const page = db.prepare(`INSERT INTO pages (sha256, n, label, scanned, starts, norm, text) VALUES (?, ?, ?, 0, '[[0,0]]', ?, ?)`);
  return {
    file: (sha256: string, count: number) => file.run(sha256, EXTRACT_VERSION, count),
    page: (sha256: string, n: number, text: string) => page.run(sha256, n, `第 ${n} 页`, normalize(text), text),
  };
}

test('两个字的词搜得到：“停车”', async t => {
  const d = await desk(t);
  const library = d.open();
  const {sha256} = await d.addRead(library, '规划条件.pdf', '总则\f公共停车位不少于 300 个');
  const {hits, more, unread} = library.search('停车', [sha256]);
  assert.deepEqual(hits, [{sha256, page: 2, label: '第 2 页', snippet: '公共停车位不少于 300 个', marks: [[2, 4]]}]);
  assert.deepEqual([more, unread], [false, []]);
  assert.deepEqual(library.search('消防', [sha256]).hits, []);
  assert.deepEqual(library.search('停车', []).hits, [], '只搜点名的文件');
  assert.deepEqual(library.search('　 ', [sha256]).hits, []);
});

test('全角半角、大小写、PDF 里多出来的空格不影响：“容积率 2.5”搜得到“容积率２．５”', async t => {
  const d = await desk(t);
  const library = d.open();
  const {sha256} = await d.addRead(library, 'a.pdf', '容积率２．５\f容 积 率 不 大 于 2 . 5\f按 ＧＢ 50016 执行，面积 300㎡，cafe\u0301');
  const pages = (query: string) => library.search(query, [sha256]).hits.map(hit => hit.page);
  assert.deepEqual(pages('容积率 2.5'), [1, 2]);
  assert.deepEqual(pages('容积率２．５'), [1]);
  for (const query of ['gb50016', 'GB　50016', '300m2', '300㎡', 'CAFÉ']) assert.deepEqual(pages(query), [3], query);
  assert.deepEqual(marked(library.search('m2', [sha256]).hits[0]!), ['㎡']);
  assert.deepEqual(marked(library.search('caf\u00e9', [sha256]).hits[0]!), ['cafe\u0301']);
});

test('一个词分在两行也搜得到，标出的是原文里从头到尾那一段', async t => {
  const d = await desk(t);
  const library = d.open();
  const {sha256} = await d.addRead(library, 'a.pdf', '（三）设 𠮷 字无障\n  碍车位 6 个，无障碍车位靠近电梯');
  const [hit] = library.search('无障碍车位', [sha256]).hits;
  assert.deepEqual(marked(hit!), ['无障\n  碍车位', '无障碍车位']);
});

test('空格隔开的几个词，要在同一页都出现', async t => {
  const d = await desk(t);
  const library = d.open();
  const {sha256} = await d.addRead(library, 'a.pdf', '停车位\f充电桩\f停车位里要有充电桩');
  const {hits} = library.search('停车 充电', [sha256]);
  assert.deepEqual(hits.map(hit => hit.page), [3]);
  assert.deepEqual(marked(hits[0]!), ['停车', '充电']);
  assert.deepEqual(marked(library.search('停车 车位', [sha256]).hits[0]!), ['停车位'], '挨着的合成一段');
});

test('摘录是原文，标出的位置对得上', async t => {
  const d = await desk(t);
  const library = d.open();
  const text = `${'前面的话 😀Ａ\n'.repeat(500)}地下 停车\n库 建筑面积${'，后面的话 😀é'.repeat(500)}`;
  const {sha256} = await d.addRead(library, 'a.pdf', text);
  const [hit] = library.search('停车库 面积', [sha256]).hits;
  assert.ok(text.includes(hit!.snippet));
  assert.ok(hit!.snippet.isWellFormed() && hit!.snippet.length < 150);
  assert.deepEqual(marked(hit!), ['停车\n库', '面积']);
});

test('最多给 50 条，还有就说还有', async t => {
  const d = await desk(t);
  const library = d.open();
  const one = await d.addRead(library, 'a.pdf', Array(49).fill('停车').join('\f'));
  const two = await d.addRead(library, 'b.pdf', '停车\f没有');
  const three = await d.addRead(library, 'c.pdf', '停车楼');
  const exact = library.search('停车', [two.sha256, one.sha256]);
  assert.deepEqual([exact.hits.length, exact.more, exact.hits[0]!.sha256], [50, false, two.sha256]);
  const cut = library.search('停车', [one.sha256, two.sha256, three.sha256]);
  assert.deepEqual([cut.hits.length, cut.more], [50, true]);
});

test('一份厚的不会挤掉别的：每份都先列一条，没列全的写明是哪几份', async t => {
  const d = await desk(t);
  const library = d.open();
  const thick = await d.addRead(library, 'a.pdf', Array(60).fill('停车').join('\f'));
  const thin = await d.addRead(library, 'b.pdf', '停车位 300 个');
  const none = await d.addRead(library, 'c.pdf', '消防');
  const found = library.search('停车', [thick.sha256, none.sha256, thin.sha256]);
  assert.deepEqual(found.hits.map(hit => hit.sha256), [...Array(49).fill(thick.sha256), thin.sha256], '同一份的挨着，按给的先后');
  assert.deepEqual(found.hits.slice(0, 3).map(hit => hit.page), [1, 2, 3]);
  assert.deepEqual([found.more, found.moreIn], [true, [thick.sha256]]);

  const many = [];
  for (let i = 0; i < 55; i++) many.push((await d.addRead(library, `${i}.pdf`, `停车 ${i}\f停车`)).sha256);
  const spread = library.search('停车', many);
  assert.deepEqual(spread.hits.map(hit => hit.sha256), many.slice(0, 50));
  assert.deepEqual(spread.moreIn, many, '一条都没列的 5 份也在里面');
  assert.deepEqual(library.search('停车 54', many).moreIn, []);
});

test('2 万页 1 秒内搜完', async t => {
  const d = await desk(t);
  d.open().close();
  const db = new DatabaseSync(d.textDb);
  const files = Array.from({length: 200}, (_, i) => hash(String(i)));
  const page = '本项目地下室按规范设置消防水池和配电间，疏散宽度按人数算，外墙保温用岩棉板。'.repeat(42).slice(0, 1600);
  db.exec('BEGIN');
  const add = filler(db);
  for (const sha256 of files) {
    add.file(sha256, 100);
    for (let n = 1; n <= 100; n++) add.page(sha256, n, page);
  }
  add.page(files.at(-1)!, 101, '停车 充电');
  db.exec('COMMIT');
  db.close();
  const library = d.open();
  const start = performance.now();
  const {hits} = library.search('停车 充电', files);
  const ms = performance.now() - start;
  assert.equal(hits.length, 1);
  assert.ok(ms < 1000, `用了 ${Math.round(ms)} 毫秒`);
  t.diagnostic(`${Math.round(ms)} 毫秒`);
});

test('没有文字的、读不了的、还没读的都列在 unread；只有几页没有文字的写明是哪几页', async t => {
  const d = await desk(t);
  const library = d.open();
  const scan = await d.addRead(library, '扫描.pdf', '\f');
  const bad = await d.addRead(library, '坏的.pdf', '停车');
  const drawing = await d.addRead(library, '首层.dwg', '停车图');
  const part = await d.addRead(library, '一半.pdf', '停车\f\f\f车库');
  const waiting = await d.add('新来的.pdf', '停车场');
  const all = [scan, bad, drawing, part, waiting].map(item => item.sha256);
  const {hits, unread} = library.search('停车', all);
  assert.deepEqual(hits.map(hit => hit.sha256), [part.sha256]);
  assert.deepEqual(unread, all.filter(sha256 => sha256 !== part.sha256));
  assert.deepEqual(library.about(d.project_id, scan.sha256), {state: '扫描件', unit: '页', count: 2, reason: '是图片，搜不到文字'});
  assert.deepEqual(library.about(d.project_id, bad.sha256), {state: '读不了', unit: null, count: null, reason: '文件坏了，读不出来'});
  assert.equal(library.about(d.project_id, part.sha256)!.reason, '第 2、3 页没有取到文字，搜不到');
  assert.equal(library.about(d.project_id, waiting.sha256), null);
  assert.deepEqual(await d.pagesOf(), {
    '扫描.pdf': {state: '扫描件', unit: '页', count: 2}, '坏的.pdf': {state: '读不了', unit: null, count: null},
    '首层.dwg': {state: '未读', unit: null, count: null}, '一半.pdf': {state: '已读', unit: '页', count: 4}, '新来的.pdf': null});
});

test('按页取文字；没读的文件是空的', async t => {
  const d = await desk(t);
  const library = d.open();
  const {sha256} = await d.addRead(library, 'a.pdf', '一\f\f三\f四');
  assert.deepEqual(library.pages(sha256, 2, 3), [{n: 2, label: '第 2 页', text: '', scanned: true}, {n: 3, label: '第 3 页', text: '三', scanned: false}]);
  assert.deepEqual(library.pages(hash('没有'), 1, 9), []);
});

test('真的读文件进程：读出来，搜得到，登记页数', async t => {
  const d = await desk(t);
  const reader = startReader();
  d.closers.push(reader);
  const library = d.open({read: reader});
  const copied = await d.workspace.importFile(d.project_id, path.join(fixtures, 'files', '规划条件.pdf'));
  const {material_id} = await send(d.owner, 'registerMaterial', {project_id: d.project_id, ...copied});
  library.enqueue({project_id: d.project_id, material_id, version: 1});
  await until(() => library.status().waiting === 0);
  assert.ok(library.search('停车', [copied.sha256]).hits.length);
  assert.equal((await d.pagesOf())['规划条件.pdf'].state, '已读');
});

// 另建一个项目，有自己的文件夹
async function second(d: Awaited<ReturnType<typeof desk>>): Promise<string> {
  const {project_id} = await send(d.owner, 'createProject', {name: '另一个', module_id: 'k-test', type_id: null});
  await send(d.owner, 'setMember', {project_id, user_id: d.users.member, role: '成员'});
  await send(d.owner, 'setMember', {project_id, user_id: d.users.reader, role: '只读'});
  await d.workspace.bind(project_id, d.outside);
  return String(project_id);
}

test('同一份文件在两个项目里只读一次', async t => {
  const d = await desk(t);
  const other = await second(d);
  const library = d.open();
  library.enqueue(await d.add('甲.pdf', '停车'));
  library.enqueue(await d.add('乙.pdf', '停车', other));
  await until(() => library.status().waiting === 0);
  assert.deepEqual(d.reader.read, ['甲.pdf']);
  assert.deepEqual([await d.pagesOf(), await d.pagesOf(other)],
    [{'甲.pdf': {state: '已读', unit: '页', count: 1}}, {'乙.pdf': {state: '已读', unit: '页', count: 1}}]);
});

test('后缀不对没读出来的，另一个项目里后缀对的那份要再读', async t => {
  const d = await desk(t);
  const other = await second(d);
  const library = d.open();
  await d.addRead(library, '甲.dwg', '停车');
  const right = await d.add('甲.pdf', '停车', other);
  library.enqueue(right);
  await until(() => library.status().waiting === 0);
  assert.equal((await d.pagesOf(other))['甲.pdf'].state, '已读');
  assert.equal(library.search('停车', [right.sha256]).hits.length, 1);
});

test('读到一半关掉，重开后接着读；已读的不重读', async t => {
  const d = await desk(t);
  const items = [];
  for (let i = 1; i <= 300; i++) items.push(await d.add(`${i}.pdf`, `停车 ${i}`));
  const {extracting} = d.reader;
  const hang = Promise.withResolvers<void>();
  d.reader.extracting = async (file, name) => {
    if (d.reader.read.length === 100) await hang.promise; // 正在读第 100 份时关掉
    return extracting(file, name);
  };
  const first = d.open();
  first.resume();
  await until(() => d.reader.read.length === 100);
  assert.deepEqual(first.status(), {waiting: 201, current: '100.pdf', stopped: null});
  first.close();
  hang.resolve();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(d.reader.read.length, 100, '关掉以后不再读');
  assert.equal(d.count('material_pages'), 99);

  d.reader.read.length = 0;
  d.reader.extracting = extracting;
  const again = d.open();
  again.resume();
  await until(() => d.reader.read.length > 0 && again.status().waiting === 0);
  assert.deepEqual(d.reader.read, items.slice(99).map((_, i) => `${i + 100}.pdf`), '只读没读完的');
  assert.equal(again.search('停车', items.map(item => item.sha256)).unread.length, 0);
  assert.ok(Object.values(await d.pagesOf()).every((pages: any) => pages.count === 1));
  assert.equal(d.count('material_pages'), 300);

  // 都读完了，再开也没有要做的
  again.close();
  d.reader.read.length = 0;
  d.changed.length = 0;
  const third = d.open();
  third.resume();
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.deepEqual([d.reader.read, d.changed, third.status()], [[], [], {waiting: 0, current: null, stopped: null}]);
});

test('文字存好了、页数还没登记时关掉：重开后只补登记', async t => {
  const d = await desk(t);
  const library = d.open();
  await d.addRead(library, 'a.pdf', '停车');
  library.close();
  d.db.exec('DELETE FROM material_pages');
  d.reader.read.length = 0;
  const again = d.open();
  again.resume();
  await until(() => d.count('material_pages') === 1);
  assert.deepEqual(d.reader.read, []);
});

test('文字存到一半时关掉：这份算没读，重开后重读，不留半份', async t => {
  const d = await desk(t);
  d.open().close();
  const {sha256} = await d.add('a.pdf', '停车\f车库');
  const db = new DatabaseSync(d.textDb);
  filler(db).page(sha256, 1, '停车');
  db.close();
  const library = d.open();
  assert.deepEqual([library.pages(sha256, 1, 9), library.search('停车', [sha256])], [[], {hits: [], more: false, moreIn: [], unread: [sha256]}]);
  library.resume();
  await until(() => library.about(d.project_id, sha256) !== null);
  assert.equal(library.pages(sha256, 1, 9).length, 2);
});

test('很长的文件分几次存，存完才看得到', async t => {
  const d = await desk(t);
  const library = d.open();
  const {sha256} = await d.addRead(library, 'a.pdf', Array.from({length: 30}, (_, i) => `停车${i}${'长'.repeat(50_000)}`).join('\f'));
  assert.equal(library.pages(sha256, 1, 99).length, 30);
  assert.equal(library.search('停车29', [sha256]).hits[0]!.page, 30);
});

test('一张一千万字的表：存和搜都不卡主进程，摘录对得上', async t => {
  const d = await desk(t);
  const library = d.open();
  const line = (i: number) => `${i}\t停车位 A-${i}\tB${i % 7}\t${(i * 1.37).toFixed(2)}\t普通车位（地下二层）\tNO.${i}\n`;
  const lines: string[] = [];
  for (let i = 0, size = 0; size < 10_000_000; i++) size += lines[lines.push(line(i)) - 1]!.length;
  const text = `${lines.join('')}\n最后 😀消防\n水池 300㎥`;
  d.reader.extracting = async () => ({state: '已读', unit: '工作表', pages: [{n: 1, label: '工作表 1', text, scanned: false}], reason: null});
  const {sha256, ...item} = await d.add('表.xlsx', '表');
  let [last, worst, turns] = [performance.now(), 0, 0];
  const beat = setInterval(() => {
    worst = Math.max(worst, performance.now() - last);
    last = performance.now();
    turns++;
  }, 5);
  library.enqueue(item);
  await until(() => library.status().waiting === 0 && library.search('停车', [sha256]).unread.length === 0);
  clearInterval(beat);
  const start = performance.now();
  const [hit] = library.search('消防水池', [sha256]).hits;
  const ms = performance.now() - start;
  assert.deepEqual(marked(hit!), ['消防\n水池']);
  assert.ok(text.endsWith(hit!.snippet));
  t.diagnostic(`存的时候最长卡 ${Math.round(worst)} 毫秒，搜最后一行 ${Math.round(ms)} 毫秒`);
  assert.ok(turns >= 10, `存的时候只停了 ${turns} 次`);
  assert.ok(worst < 1000 && ms < 1000, `${Math.round(worst)} ${Math.round(ms)}`);
});

test('提取规则升级后，旧文字作废重读', async t => {
  const d = await desk(t);
  const library = d.open();
  const {sha256} = await d.addRead(library, 'a.pdf', '停车');
  library.close();
  const db = new DatabaseSync(d.textDb);
  db.prepare('UPDATE files SET rule_version = ?').run(EXTRACT_VERSION - 1);
  db.close();
  d.reader.extracting = async (file, name) => {
    const old = readContent(file, name);
    return {...old, pages: [...old.pages, {n: 2, label: '第 2 页', text: '批注', scanned: false}]};
  };
  const again = d.open();
  assert.equal(again.about(d.project_id, sha256), null);
  again.resume();
  await until(() => again.status().waiting === 0 && again.about(d.project_id, sha256) !== null);
  assert.equal(d.reader.read.length, 2);
  assert.equal((await d.pagesOf())['a.pdf'].count, 2, '页数也重新登记');
});

test('规则升级后重读到一半关掉：还记得按哪个后缀读得出来', async t => {
  const d = await desk(t);
  const {extracting} = d.reader;
  let library = d.open();
  const {sha256, ...item} = await d.add('规划条件.dwg', '停车');
  library.enqueue(item, '规划条件.pdf');
  await until(() => library.status().waiting === 0);
  library.close();
  const db = new DatabaseSync(d.textDb);
  db.prepare('UPDATE files SET rule_version = ?').run(EXTRACT_VERSION + 1);
  db.close();

  library = d.open();
  d.reader.extracting = async (file, name) => {
    const result = await extracting(file, name);
    return {...result, pages: [{...result.pages[0]!, text: 'Ｂ'.repeat(2_000_000)}]};
  };
  library.resume();
  const watch = new DatabaseSync(d.textDb);
  await until(() => !watch.prepare('SELECT 1 FROM files WHERE rule_version = ?').get(EXTRACT_VERSION + 1)); // 开始存了
  library.close();
  watch.close();
  d.reader.extracting = extracting;
  library = d.open();
  assert.equal(library.about(d.project_id, sha256), null, '没存完的不算读过');
  library.resume();
  await until(() => library.about(d.project_id, sha256) !== null && library.status().waiting === 0);
  assert.deepEqual(d.reader.read, ['规划条件.dwg', '规划条件.pdf', '规划条件.pdf', '规划条件.pdf']);
});

test('关的时候正在核对很大的原文：马上放手，不留开着的文件', async t => {
  const d = await desk(t);
  const library = d.open();
  const item = await d.add('a.pdf', '停车');
  const file = path.join(d.materials, 'a.pdf');
  truncateSync(file, 2 ** 29);
  const start = performance.now();
  await hashFile(file);
  const whole = performance.now() - start;
  library.enqueue(item);
  await until(() => process.platform !== 'linux' || stillOpen(d.folder).length > 0, '一直没有开始核对');
  const closing = performance.now();
  await library.close();
  const ms = performance.now() - closing;
  assert.deepEqual([stillOpen(d.folder), stillOpen(d.data)], [[], []]);
  assert.ok(ms < whole / 2, `全部核对要 ${Math.round(whole)} 毫秒，关用了 ${Math.round(ms)} 毫秒`);
});

test('text.db 坏了或没了：重建后重读，页数和项目不受影响', async t => {
  const d = await desk(t);
  for (const damage of [
    () => writeFileSync(d.textDb, '不是数据库'.repeat(1000)),
    () => rmSync(d.textDb),
    () => { rmSync(d.textDb); const db = new DatabaseSync(d.textDb); db.exec('CREATE TABLE files (a)'); db.close(); },
  ]) {
    const library = d.open();
    const {sha256} = await d.add('a.pdf', '停车');
    library.resume();
    await until(() => library.about(d.project_id, sha256) !== null);
    library.close();
    damage();
    d.reader.read.length = 0;
    const again = d.open();
    again.resume();
    await until(() => again.about(d.project_id, sha256) !== null);
    assert.deepEqual(d.reader.read, ['a.pdf']);
    again.close();
  }
  assert.deepEqual(await d.pagesOf(), {'a.pdf': {state: '已读', unit: '页', count: 1}});
});

test('开着的时候 text.db 坏了：重建重读，不会当成搜过了、没有', async t => {
  const d = await desk(t);
  const library = d.open();
  const files: string[] = [];
  for (let i = 0; i < 40; i++) files.push((await d.addRead(library, `${i}.pdf`, `停车 ${i}\f车库`)).sha256);
  // 让 pages 表指到别的内容上，files 表还是好的
  const db = new DatabaseSync(d.textDb, {defensive: false});
  db.exec(`PRAGMA writable_schema = ON; UPDATE sqlite_schema SET rootpage =
    (SELECT rootpage FROM sqlite_schema WHERE name = 'sqlite_autoindex_files_1') WHERE name = 'pages'; PRAGMA schema_version = 99`);
  db.close();
  const {hits, unread} = library.search('停车', files);
  assert.deepEqual([hits.length, unread.length], [0, 40]);
  await until(() => library.search('停车', files).unread.length === 0);
  assert.equal(library.search('停车', files).hits.length, 40);
});

test('搜到一半才发现 files 表坏了一页：不把没查到的当成搜过了', async t => {
  const d = await desk(t);
  d.open().close();
  const db = new DatabaseSync(d.textDb);
  const files = Array.from({length: 600}, (_, i) => hash(String(i)));
  const add = filler(db);
  db.exec('BEGIN');
  for (const sha256 of files) {
    add.file(sha256, 1);
    add.page(sha256, 1, '停车位');
  }
  db.exec('COMMIT; PRAGMA wal_checkpoint(TRUNCATE)');
  const size = Number(db.prepare('PRAGMA page_size').get()!.page_size);
  const root = Number(db.prepare("SELECT rootpage FROM sqlite_schema WHERE name = 'files'").get()!.rootpage);
  db.close();
  const library = d.open();
  // 写坏最后那一页，前面的还好；别的连接再写一下，让它丢掉缓存
  const disk = openSync(d.textDb, 'r+');
  const head = Buffer.alloc(size);
  readSync(disk, head, 0, size, (root - 1) * size);
  writeSync(disk, Buffer.alloc(size, 0xff), 0, size, (head.readUInt32BE(8) - 1) * size);
  closeSync(disk);
  const other = new DatabaseSync(d.textDb);
  other.exec("INSERT INTO origins VALUES ('一', '二', '三')");
  other.close();
  const {hits, unread} = library.search('停车', files);
  assert.deepEqual([hits.length, unread.length], [0, 600]);
});

test('只读的人：在本机读出文字，不登记页数，也不当成故障', async t => {
  const d = await desk(t);
  const {sha256} = await d.add('a.pdf', '停车');
  const calls: string[] = [];
  const library = d.open({client: {call: (method, input) => { calls.push(method); return d.viewer.call(method, input); }}});
  library.resume();
  await until(() => library.about(d.project_id, sha256) !== null && library.status().waiting === 0);
  assert.equal(library.search('停车', [sha256]).hits.length, 1);
  assert.deepEqual([d.count('material_pages'), library.status().stopped], [0, null]);
  calls.length = 0;
  library.resume();
  await until(() => calls.includes('listMaterials'));
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(calls, ['listAllProjects', 'listMaterials'], '读过的不再去登记');
  library.enqueue({project_id: d.project_id, material_id: '没有', version: 1});
  await until(() => library.status().waiting === 0);
});

test('一份坏文件只影响它自己；重开后也不再试它', async t => {
  const d = await desk(t);
  const library = d.open();
  for (const name of ['a.pdf', '坏的.pdf', 'b.pdf']) library.enqueue(await d.add(name, `停车 ${name}`));
  await until(() => library.status().waiting === 0);
  assert.deepEqual(Object.values(await d.pagesOf()).map((pages: any) => pages.state), ['已读', '读不了', '已读']);
  library.close();
  d.open().resume();
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(d.reader.read.length, 3);
});

test('读文件的程序开不起来：停下说明原因，资料留在队里，不标读不了；再试就接着读', async t => {
  const d = await desk(t);
  const library = d.open();
  const {extracting} = d.reader;
  d.reader.extracting = async () => { throw new ApiError('blocked', '读文件的程序没有启动。请重新打开应用；还不行就重新安装。'); };
  const items = [await d.add('a.pdf', '停车'), await d.add('b.pdf', '车库')];
  for (const item of items) library.enqueue(item);
  await until(() => library.status().stopped !== null);
  assert.deepEqual(library.status(), {waiting: 2, current: null, stopped: '读文件的程序没有启动。请重新打开应用；还不行就重新安装。'});
  assert.equal(d.reader.read.length, 1, '不反复试');
  assert.equal(d.count('material_pages'), 0);
  d.reader.extracting = extracting;
  library.resume();
  await until(() => library.status().waiting === 0 && d.count('material_pages') === 2);
  assert.equal(library.status().stopped, null);
});

test('读得太久、读的程序退出：记下来，重开不再试；再导入一次才重读。真坏了的，再导入也不重读', async t => {
  const d = await desk(t);
  const {extracting} = d.reader;
  let library = d.open();
  const bad = await d.addRead(library, '坏的.pdf', '停车');
  d.reader.extracting = async () => ({state: '读不了', unit: null, pages: [], reason: '读得太久，已经停下', retry: true});
  const slow = await d.addRead(library, 'a.pdf', '停车位');
  assert.equal(library.about(d.project_id, slow.sha256)!.reason, '读得太久，已经停下。原样再导入一次，会再读一遍');
  assert.equal((await d.pagesOf())['a.pdf'].state, '读不了');
  d.reader.extracting = extracting;
  library.close();
  library = d.open();
  library.resume();
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.deepEqual(d.reader.read, ['坏的.pdf', 'a.pdf']);
  for (const item of [bad, slow]) library.enqueue(item);
  await until(() => library.status().waiting === 0);
  assert.deepEqual(d.reader.read, ['坏的.pdf', 'a.pdf', 'a.pdf']);
  assert.equal(library.about(d.project_id, slow.sha256)!.state, '已读');
  assert.equal((await d.pagesOf())['a.pdf'].state, '已读', '页数也重新登记');
});

test('查不出还有哪些没读：停下，并告诉窗口', async t => {
  const d = await desk(t);
  const told: (string | null)[] = [];
  const client = {call: async () => { throw new ApiError('invalid', '操作没有完成，请再试一次。'); }};
  const library = openLibrary({path: d.textDb, workspace: d.workspace, client, reader: d.reader, onChange() {},
    onStop: () => { told.push(library.status().stopped); }});
  d.closers.push(library);
  library.resume();
  await until(() => library.status().stopped !== null);
  assert.deepEqual(told, ['操作没有完成，请再试一次。']);

  // 读到一半停下也告诉，不管窗口开着哪个项目
  const item = await d.add('a.pdf', '停车');
  library.enqueue(item);
  await until(() => told.length === 2);
});

test('项目文件夹在移动硬盘上，没插：不建空文件夹，已读的照样搜；没读的说明原因，插上再试就读', async t => {
  const d = await desk(t);
  const library = d.open();
  const old = await d.addRead(library, 'a.pdf', '停车');
  const item = await d.add('b.pdf', '停车场');
  const away = path.join(d.dir, '拔下来的硬盘');
  renameSync(d.folder, away);
  library.resume();
  await until(() => library.about(d.project_id, item.sha256) !== null);
  assert.deepEqual(library.about(d.project_id, item.sha256), {state: '未读', unit: null, count: null,
    reason: '找不到项目文件夹。如果它在移动硬盘上，请先接好；如果搬了地方，请重新选一次'});
  assert.deepEqual(library.search('停车', [old.sha256, item.sha256]).unread, [item.sha256]);
  assert.equal(library.search('停车', [old.sha256]).hits.length, 1);
  assert.equal((await d.pagesOf())['b.pdf'], null, '不登记成读不了');
  assert.deepEqual([existsSync(d.folder), library.status().waiting, library.status().stopped], [false, 0, null]);
  renameSync(away, d.folder);
  library.resume();
  await until(() => library.about(d.project_id, item.sha256)?.state === '已读');
});

test('项目里的文件被改过、删掉：不读，说明原因', async t => {
  const d = await desk(t);
  const library = d.open();
  const [edited, removed] = [await d.add('a.pdf', '停车'), await d.add('b.pdf', '车库')];
  writeFileSync(path.join(d.materials, 'a.pdf'), '改过');
  rmSync(path.join(d.materials, 'b.pdf'));
  library.resume();
  await until(() => library.about(d.project_id, removed.sha256) !== null);
  assert.match(library.about(d.project_id, edited.sha256)!.reason!, /和登记的不一样/);
  assert.match(library.about(d.project_id, removed.sha256)!.reason!, /找不到这份文件/);
  assert.deepEqual(d.reader.read, []);
});

test('读的时候文件被换掉、硬盘拔了、被别的程序占着：不存，不标读不了，再试就读', async t => {
  const d = await desk(t);
  const {extracting} = d.reader;
  const file = path.join(d.materials, 'a.pdf');
  const library = d.open();
  const {sha256} = await d.add('a.pdf', '停车');
  for (const [happens, back] of [
    [() => writeFileSync(file, '换掉了'), () => writeFileSync(file, '停车')],
    [() => renameSync(d.folder, `${d.folder}-拔了`), () => renameSync(`${d.folder}-拔了`, d.folder)],
    [() => {}, () => {}],
  ]) {
    d.reader.extracting = async () => {
      happens();
      return {state: '读不了', unit: null, pages: [], reason: '打不开，文件可能被移走了，或者正被别的程序占着'};
    };
    library.resume();
    await until(() => library.about(d.project_id, sha256) !== null && library.status().waiting === 0);
    assert.equal(library.about(d.project_id, sha256)!.state, '未读');
    assert.equal(d.count('material_pages'), 0);
    back();
  }
  d.reader.extracting = extracting;
  library.resume();
  await until(() => library.about(d.project_id, sha256)?.state === '已读');
});

test('读的时候文件被换成别的内容，读是读出来了：不能存在原来那份名下', async t => {
  const d = await desk(t);
  const {extracting} = d.reader;
  const library = d.open();
  const item = await d.add('a.pdf', '停车');
  d.reader.extracting = async (file, name) => {
    writeFileSync(file, '换掉了');
    return extracting(file, name);
  };
  library.enqueue(item);
  await until(() => library.about(d.project_id, item.sha256) !== null && library.status().waiting === 0);
  assert.match(library.about(d.project_id, item.sha256)!.reason!, /和登记的不一样/);
  assert.deepEqual([library.pages(item.sha256, 1, 9), d.count('material_pages')], [[], 0]);
});

test('读的时候文件被换掉，旁边有一份内容对的副本：改读那份，存的是登记的内容', async t => {
  const d = await desk(t);
  const library = d.open();
  const item = await d.add('a.pdf', '停车');
  writeFileSync(path.join(d.materials, 'a (2).pdf'), '停车');
  const {extracting} = d.reader;
  d.reader.extracting = async (file, name) => {
    writeFileSync(path.join(d.materials, 'a.pdf'), '消防');
    return extracting(file, name);
  };
  library.enqueue(item);
  await until(() => library.status().waiting === 0);
  assert.equal(library.search('消防', [item.sha256]).hits.length, 0);
  assert.equal(library.search('停车', [item.sha256]).hits.length, 1);
});

test('同一份文件在两个项目里，一个项目的硬盘没插：另一个项目不说成找不到项目文件夹', async t => {
  const d = await desk(t);
  const other = await second(d);
  const library = d.open();
  const [here, there] = [await d.add('a.pdf', '停车'), await d.add('a.pdf', '停车', other)];
  renameSync(d.outside, `${d.outside}-拔了`);
  d.reader.extracting = async () => ({state: '读不了', unit: null, pages: [], reason: REASONS.gone});
  for (const item of [here, there]) library.enqueue(item);
  await until(() => library.status().waiting === 0);
  assert.match(library.about(other, there.sha256)!.reason!, /找不到项目文件夹/);
  assert.equal(library.about(d.project_id, here.sha256)!.reason, REASONS.gone);
});

test('记得每份资料从哪个文件夹来；升级取字规则时不丢', async t => {
  const d = await desk(t);
  const library = d.open();
  assert.equal(library.origin(d.project_id, '一'), null);
  library.setOrigin(d.project_id, '一', '/甲');
  library.setOrigin(d.project_id, '一', '/乙');
  library.close();
  const again = d.open();
  assert.equal(again.origin(d.project_id, '一'), '/乙');
  assert.equal(again.origin('别的项目', '一'), null);
});
