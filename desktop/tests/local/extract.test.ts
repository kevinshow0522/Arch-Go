import assert from 'node:assert/strict';
import {readFileSync, statSync, truncateSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type {TestContext} from 'node:test';
import {constants, deflateRawSync} from 'node:zlib';
import {createCanvas, loadImage} from '@napi-rs/canvas';
import {strToU8, zipSync} from 'fflate';
import {EXTRACT_VERSION, extractFile, extractPages, renderPage} from '../../src/local/extract/index.ts';
import type {Extraction} from '../../src/local/extract/index.ts';
import {numberFormat} from '../../src/local/extract/number-format.ts';
import {startChild, startReader} from '../../src/local/reader-process.ts';
import type {ReaderOptions} from '../../src/local/reader-process.ts';
import {fixtures, tempDir} from '../helpers.ts';

const FILES = path.join(fixtures, 'files');
const sample = (name: string) => path.join(FILES, name);
const readSample = (name: string) => extractFile(sample(name), name);

const texts = (result: Extraction) => result.pages.map(page => page.text);
const labels = (result: Extraction) => result.pages.map(page => page.label);

// 把内容写成临时文件再读
async function read(t: TestContext, name: string, content: string | Uint8Array): Promise<Extraction> {
  const file = path.join(tempDir(t).dir, name);
  writeFileSync(file, content);
  return extractFile(file, name);
}

function unreadable(result: Extraction, reason: RegExp): void {
  assert.equal(result.state, '读不了');
  assert.match(result.reason!, reason);
  assert.deepEqual(result.pages, []);
  assert.equal(result.unit, null);
  // 原因给人看：没有路径，也没有程序库的英文报错
  assert.doesNotMatch(result.reason!, /[A-Za-z\\/]{4,}/);
}

const zip = (parts: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(parts).map(([name, text]) => [name, strToU8(text)])));

const rels = (items: [id: string, type: string, target: string][]) => `<Relationships>${items.map(([id, type, target]) =>
  `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`)
  .join('')}</Relationships>`;

const docx = (body: string, parts: Record<string, string> = {}) => zip({
  '_rels/.rels': rels([['rId1', 'officeDocument', 'word/document.xml']]),
  'word/_rels/document.xml.rels': rels([['rId1', 'styles', 'styles.xml'], ['rId2', 'numbering', 'numbering.xml'],
    ['rId3', 'footnotes', 'footnotes.xml']]),
  'word/document.xml': `<?xml version="1.0"?><w:document><w:body>${body}</w:body></w:document>`,
  ...parts,
});
const p = (text: string, props = '') => `<w:p>${props && `<w:pPr>${props}</w:pPr>`}<w:r><w:t>${text}</w:t></w:r></w:p>`;

// 只有一张表的工作簿；sheets 可以另给几张
const xlsx = (rows: string, parts: Record<string, string> = {}, workbook = '<sheet name="甲" sheetId="1" r:id="rId1"/>',
  props = '') => zip({
  '_rels/.rels': rels([['rId1', 'officeDocument', 'xl/workbook.xml']]),
  'xl/_rels/workbook.xml.rels': rels([['rId1', 'worksheet', 'worksheets/sheet1.xml'], ['rId2', 'worksheet', '/xl/worksheets/sheet2.xml'],
    ['rId8', 'styles', 'styles.xml'], ['rId9', 'sharedStrings', 'sharedStrings.xml']]),
  'xl/workbook.xml': `<workbook>${props}<sheets>${workbook}</sheets></workbook>`,
  'xl/worksheets/sheet1.xml': `<worksheet><dimension ref="A1:XFD1048576"/><sheetData>${rows}</sheetData></worksheet>`,
  ...parts,
});

// ── PDF ─────────────────────────────────────────────

test('中文 PDF 用没有内嵌的宋体：取字正确', async () => {
  const result = await readSample('规划条件.pdf');
  assert.equal(result.state, '已读');
  assert.equal(result.unit, '页');
  assert.equal(result.reason, null);
  assert.deepEqual(result.pages.map(page => page.n), [1, 2, 3]);
  assert.deepEqual(labels(result), ['第 1 页', '第 2 页', '第 3 页']);
  assert.equal(result.pages[0]!.text, '云杉路地块规划条件\n容积率不大于 2.5，建筑限高 60 米。');
  assert.match(result.pages[1]!.text, /机动车停车位按每百平方米 1\.2 个配置。/);
});

test('有字的页就算带图也不是扫描页；只有图的那一页是', async () => {
  const result = await readSample('规划条件.pdf');
  assert.deepEqual(result.pages.map(page => page.scanned), [false, false, true]);
});

test('每一页都只有图：扫描件，页数照样有', async () => {
  const result = await readSample('扫描件.pdf');
  assert.equal(result.state, '扫描件');
  assert.equal(result.pages.length, 2);
  assert.ok(result.pages.every(page => page.scanned && page.text === ''));
  assert.match(result.reason!, /搜不到文字/);
});

test('有密码的 PDF：读不了，原因是“有密码”', async () => {
  unreadable(await readSample('有密码.pdf'), /有密码/);
  await assert.rejects(renderPage(sample('有密码.pdf'), '有密码.pdf', 1, 200), /有密码/);
});

test('截断的 PDF、改名成 .docx 的图片：读不了，下一份照常', async t => {
  const whole = readFileSync(sample('规划条件.pdf'));
  unreadable(await read(t, '截断.pdf', whole.subarray(0, whole.length * 0.6)), /不完整/);
  unreadable(await read(t, '空.pdf', ''), /空的/);
  unreadable(await read(t, '网页.pdf', '<html>要先登录</html>'), /不是/);
  unreadable(await read(t, '乱.pdf', `%PDF-1.5\n${'乱'.repeat(500)}\n%%EOF`), /坏了/);
  for (const name of ['图片.docx', '图片.xlsx', '图片.pptx']) {
    unreadable(await read(t, name, readFileSync(sample('现场照片.png'))), /不是/);
  }
  assert.equal((await readSample('规划条件.pdf')).state, '已读');
});

test('PDF 里的部首字换成平常的字，搜“停车”“工程”才搜得到', async t => {
  // 有的程序存 PDF 时，把“车、工”存成长得一样的部首字
  const cmap = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /X def '
    + '1 begincodespacerange <0000> <ffff> endcodespacerange '
    + '4 beginbfchar <0001> <505c> <0002> <2ecb> <0003> <2f2f> <0004> <7a0b> endbfchar endcmap end end';
  const content = `BT /F1 16 Tf 60 700 Td <${'0001000200030004'.repeat(3)}> Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type0 /BaseFont /X /Encoding /Identity-H /DescendantFonts [6 0 R] /ToUnicode 7 0 R >>',
    '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /X /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> >>',
    `<< /Length ${cmap.length} >>\nstream\n${cmap}\nendstream`,
  ];
  const body = objects.map((text, index) => `${index + 1} 0 obj\n${text}\nendobj\n`).join('');
  const result = await read(t, '部首.pdf', `%PDF-1.5\n${body}trailer\n<< /Root 1 0 R >>\n%%EOF`);
  assert.equal(result.pages[0]!.text, '停车工程'.repeat(3));
});

// ── Word ────────────────────────────────────────────

test('DOCX：按标题分段，标题样式可以是自己起的名字，表格一行一行写', async () => {
  const result = await readSample('设计说明.docx');
  assert.equal(result.state, '已读');
  assert.equal(result.unit, '段');
  assert.deepEqual(labels(result), ['第 1 段', '第 2 段 场地条件', '第 3 段 设计要求', '第 4 段 消防专篇']);
  assert.equal(result.pages[1]!.text, '场地条件\n场地南北高差约 3 米，西侧临河。\n指标\t要求\t单位\n绿地率\t30\t%');
  assert.equal(result.pages[2]!.text, '设计要求\n• 首层架空\n1. 屋顶可上人');
});

test('DOCX：中文样式名、大纲级别都算标题，目录里的不算', async t => {
  const styles = `<w:styles>
    <w:style w:type="paragraph" w:styleId="a1"><w:name w:val="标题 1"/></w:style>
    <w:style w:type="paragraph" w:styleId="21"><w:name w:val="heading 2"/></w:style>
    <w:style w:type="paragraph" w:styleId="b"><w:name w:val="章名"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>
    <w:style w:type="paragraph" w:styleId="c"><w:name w:val="章名二"/><w:basedOn w:val="b"/></w:style>
    <w:style w:type="paragraph" w:styleId="t"><w:name w:val="TOC Heading"/><w:basedOn w:val="b"/><w:pPr><w:outlineLvl w:val="9"/></w:pPr></w:style>
  </w:styles>`;
  const styled = (text: string, id: string) => p(text, `<w:pStyle w:val="${id}"/>`);
  const result = await read(t, '标题.docx', docx([
    styled('目录', 't'), styled('总则', 'a1'), p('甲'), styled('范围', '21'), p('乙'), styled('防火', 'b'), p('丙'),
    styled('结构', 'c'), p('丁'), p('附则', '<w:outlineLvl w:val="1"/>'), p('戊'),
  ].join(''), {'word/styles.xml': styles}));
  assert.deepEqual(labels(result), ['第 1 段', '第 2 段 总则', '第 3 段 范围', '第 4 段 防火', '第 5 段 结构', '第 6 段 附则']);
});

test('DOCX：没有标题就每 1500 字左右一段，不切断段落和表格', async t => {
  const paragraph = '虚构的说明文字'.repeat(60); // 420 字
  const table = `<w:tbl>${`<w:tr><w:tc>${p('格'.repeat(100))}</w:tc><w:tc>${p('尾')}</w:tc></w:tr>`.repeat(30)}</w:tbl>`;
  const result = await read(t, '长文.docx', docx(p(paragraph).repeat(10) + table + p('最后一句')));
  assert.ok(result.pages.length >= 4 && result.pages.length <= 6, `${result.pages.length} 段`);
  const lines = texts(result).flatMap(text => text.split('\n'));
  assert.equal(lines.filter(line => line === paragraph).length, 10);
  assert.equal(result.pages.filter(page => page.text.includes('格\t尾')).length, 1);
  assert.equal(result.pages.at(-1)!.text, '最后一句');
});

test('DOCX：删掉的修订不出现，新加的保留；文本框只出现一次；脚注跟在后面', async t => {
  const box = (text: string) => `<w:txbxContent>${p(text)}</w:txbxContent>`;
  const body = `<w:p><w:r><w:t xml:space="preserve">限高 </w:t></w:r>
      <w:del><w:r><w:delText>80</w:delText><w:t>80</w:t></w:r></w:del><w:ins><w:r><w:t>60</w:t></w:r></w:ins>
      <w:r><w:t xml:space="preserve"> 米</w:t></w:r><w:r><w:footnoteReference w:id="7"/></w:r></w:p>
    <w:p><w:moveFrom><w:r><w:t>旧位置</w:t></w:r></w:moveFrom><w:moveTo><w:r><w:t>新位置</w:t></w:r></w:moveTo></w:p>
    <w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing>${box('文本框里的话')}</w:drawing></mc:Choice>
      <mc:Fallback><w:pict><v:textbox>${box('文本框里的话')}</v:textbox></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>
    <w:sdt><w:sdtContent>${p('控件里的话 &amp; &#x4E2D;&#25991;')}</w:sdtContent></w:sdt>`;
  const footnotes = `<w:footnotes><w:footnote w:id="-1" w:type="separator">${p('')}</w:footnote>
    <w:footnote w:id="7">${p('含屋顶设备')}</w:footnote></w:footnotes>`;
  const result = await read(t, '修订.docx', docx(body, {'word/footnotes.xml': footnotes}));
  assert.deepEqual(texts(result), ['限高 60 米[注1]\n[注1] 含屋顶设备\n新位置\n文本框里的话\n控件里的话 & 中文']);
});

test('DOCX：自动编号算出来，条文号能搜能引用', async t => {
  const level = (n: number, format: string, text: string, extra = '') =>
    `<w:lvl w:ilvl="${n}"><w:start w:val="1"/><w:numFmt w:val="${format}"/>${extra}<w:lvlText w:val="${text}"/></w:lvl>`;
  const numbering = `<w:numbering><w:abstractNum w:abstractNumId="0">${level(0, 'chineseCountingThousand', '第%1章')}
    ${level(1, 'decimal', '%1.%2', '<w:isLgl/>')}</w:abstractNum>
    <w:num w:numId="5"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
  const item = (text: string, n: number) => p(text, `<w:numPr><w:ilvl w:val="${n}"/><w:numId w:val="5"/></w:numPr>`);
  const result = await read(t, '条文.docx', docx(
    item('总则', 0) + item('目的', 1) + item('范围', 1) + item('停车', 0) + item('数量', 1), {'word/numbering.xml': numbering}));
  assert.deepEqual(texts(result), ['第一章 总则\n1.1 目的\n1.2 范围\n第二章 停车\n2.1 数量']);
});

test('DOCX：表格里套表格、合并的格子，列还对得上', async t => {
  const cell = (content: string, props = '') => `<w:tc><w:tcPr>${props}</w:tcPr>${content}</w:tc>`;
  const inner = `<w:tbl><w:tr>${cell(p('内一'))}${cell(p('内二'))}</w:tr></w:tbl>`;
  const result = await read(t, '表格.docx', docx(`<w:tbl>
    <w:tr>${cell(p('横跨两列'), '<w:gridSpan w:val="2"/>')}${cell(p('丙'))}</w:tr>
    <w:tr>${cell(p('一') + p('二'))}${cell(inner + p(''))}${cell(p('三'))}</w:tr></w:tbl>`));
  assert.deepEqual(texts(result), ['横跨两列\t\t丙\n一 二\t内一 内二\t三']);
});

// ── PPT ─────────────────────────────────────────────

test('PPTX：按放映顺序，含组合、表格和备注，隐藏的写明', async () => {
  const result = await readSample('方案汇报.pptx');
  assert.equal(result.state, '已读');
  assert.equal(result.unit, '张');
  assert.deepEqual(labels(result), ['第 1 张', '第 2 张', '第 3 张', '第 4 张（隐藏）']);
  assert.equal(result.pages[0]!.text, '云杉路社区中心 方案汇报\n虚构项目');
  assert.equal(result.pages[2]!.text, '组合里的文字：主入口朝东\n分区\t面积\n阅览\t420\n备注：\n备注：先讲入口，再讲流线');
  assert.equal(result.pages[3]!.text, '备用方案不讲');
  assert.deepEqual(result.pages.map(page => page.scanned), [false, true, false, false]);
  assert.ok(texts(result).every(text => !/Click to|单击/.test(text)), '不含母版文字');
});

// ── Excel ───────────────────────────────────────────

test('XLSX：每张表一页，写显示的值，隐藏的表写明', async () => {
  const result = await readSample('指标表.xlsx');
  assert.equal(result.state, '已读');
  assert.equal(result.unit, '工作表');
  assert.deepEqual(labels(result), ['工作表 指标', '工作表 旧数据（隐藏）']);
  assert.equal(result.pages[0]!.text, [
    '第1行\t经济技术指标', '第2行\t总建筑面积\t12,500.50\t㎡', '第3行\t绿地率\t30.5%', '第4行\t批复日期\t2026年3月9日',
    '第5行\t合计\t（没有算出结果）', '第8行\t隔了两行'].join('\n'));
  assert.equal(result.pages[1]!.text, '第1行\t作废的容积率 3.0');
});

test('XLSX：各种格子', async t => {
  const shared = `<sst><si><t>普通</t></si><si><r><t>富</t></r><r><rPr/><t xml:space="preserve">文本 </t></r><rPh><t>pinyin</t></rPh></si></sst>`;
  const styles = '<styleSheet><numFmts><numFmt numFmtId="176" formatCode="0.0&quot;㎡&quot;"/></numFmts>'
    + '<cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="176"/></cellXfs></styleSheet>';
  const row = (n: number, cells: string) => `<x:row r="${n}">${cells}</x:row>`;
  const result = await read(t, '格子.xlsx', xlsx([
    row(1, '<c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="inlineStr"><is><r><t>内</t></r><r><t>嵌</t></r></is></c>'),
    row(2, '<c r="A2" t="b"><v>1</v></c><c r="B2" t="b"><v>0</v></c><c r="C2" t="e"><f>1/0</f><v>#DIV/0!</v></c>'),
    row(3, '<c r="A3" s="1"><v>46023</v></c><c r="B3" s="2"><v>12.34</v></c><c r="C3" t="d"><v>2026-03-09T00:00:00</v></c>'),
    row(4, '<c r="A4" t="str"><f>""</f><v></v></c><c r="B4"><f>A1</f></c><c r="C4" t="s"><v>99</v></c>'),
    row(5, '<c><v>1</v></c><c><v>0.30000000000000004</v></c><c t="inlineStr"><is><t>两\n行_x000D_</t></is></c>'),
    row(6, '<c r="A6" s="1"/><c r="B6" s="1"/>'),
    row(1048576, '<c r="B1048576"><v>7</v></c>'),
  ].join(''), {'xl/sharedStrings.xml': shared, 'xl/styles.xml': styles}));
  assert.deepEqual(texts(result), [['第1行\t普通\t富文本\t\t内嵌', '第2行\tTRUE\tFALSE\t#DIV/0!', '第3行\t2026/1/1\t12.3㎡\t2026-03-09',
    '第4行\t\t（没有算出结果）', '第5行\t1\t0.3\t两 行', '第1048576行\t\t7'].join('\n')]);
});

test('XLSX：1904 日期系统；几张表按工作簿里的顺序', async t => {
  const result = await read(t, '旧苹果.xlsx', xlsx('<row r="1"><c r="A1" s="0"><v>0</v></c></row>', {
    'xl/styles.xml': '<styleSheet><cellXfs><xf numFmtId="31"/></cellXfs></styleSheet>',
    'xl/worksheets/sheet2.xml': '<worksheet><sheetData/></worksheet>',
  }, '<sheet name="乙" sheetId="2" state="veryHidden" r:id="rId2"/><sheet name="甲" sheetId="1" r:id="rId1"/>', '<workbookPr date1904="1"/>'));
  assert.deepEqual(result.pages, [
    {n: 1, label: '工作表 乙（隐藏）', text: '', scanned: false},
    {n: 2, label: '工作表 甲', text: '第1行\t1904年1月1日', scanned: false},
  ]);
});

test('数字按 Excel 里显示的样子写', () => {
  const cases: [code: string, value: number, shown: string][] = [
    ['General', 1234567.891, '1234567.891'], ['General', 123456789012, '123456789012'], ['General', -0.1, '-0.1'],
    ['0', 2.5, '3'], ['0.00', 1.005, '1.01'], ['0.00', -3, '-3.00'], ['#,##0', 1234567, '1,234,567'], ['#,##0', 0.4, '0'],
    ['#,##0.00;[Red]-#,##0.00', -1234.5, '-1,234.50'], ['0.0%', 0.305, '30.5%'], ['0%', 0.355, '36%'], ['0.##', 5.1, '5.1'],
    ['"¥"#,##0.00', 1234.5, '¥1,234.50'], ['[$¥-804]#,##0', 12, '¥12'], ['0.0,"千"', 12500, '12.5千'], ['0.00E+00', 12345, '1.23E+04'],
    ['_ * #,##0.00_ ;_ * -#,##0.00_ ;_ * "-"??_ ;_ @_ ', 0, '-'], ['_ * #,##0.00_ ;_ * -#,##0.00_ ;_ * "-"??_ ;_ @_ ', -8, '-8.00'],
    ['[>=10000]0.0,"千";0', 25000, '25.0千'], ['[>=10000]0.0,"千";0', 25, '25'], ['000000', 42, '000042'], ['000-0000', 1234567, '123-4567'],
    ['G/通用格式"人"', 12, '12人'], ['0.00_);(0.00)', -2, '(2.00)'], ['0;-0;;@', 0, ''], ['-0.0', 0.04, '-0.0'], ['0.0', -0.04, '0.0'],
    ['yyyy-mm-dd', 46090, '2026-03-09'], ['yyyy/m/d h:mm', 46090.5, '2026/3/9 12:00'], ['h:mm AM/PM', 0.75, '6:00 PM'],
    ['[$-804]yyyy"年"m"月"d"日" aaaa', 46090, '2026年3月9日 星期一'], ['yyyy年m月d日', 46090, '2026年3月9日'], ['[$-F800]dddd, mmmm dd, yyyy', 46090, '2026年3月9日'],
    ['上午/下午h"时"mm"分"', 0.5625, '下午1时30分'], ['[h]:mm:ss', 1.5, '36:00:00'], ['mm:ss.0', 0.000729166666, '01:03.0'], ['d-mmm-yy', 46090, '9-Mar-26'],
    ['yyyy/m/d', 1, '1900/1/1'], ['yyyy/m/d', 59, '1900/2/28'], ['yyyy/m/d', 61, '1900/3/1'], ['yyyy/m/d', -1, '-1'], ['h:mm', 0.99999, '23:59'], ['h:mm:ss', 0.999999, '0:00:00'],
  ];
  for (const [code, value, shown] of cases) assert.equal(numberFormat(code, false)(value), shown, `${code} ← ${value}`);
});

// ── 文字和图片 ──────────────────────────────────────

test('TXT、MD、CSV：认得几种编码，每 200 行一段', async t => {
  const line = '规划说明第一行，停车位不少于 120 个。';
  const gbk = Uint8Array.from([0xcd, 0xa3, 0xb3, 0xb5, 0xce, 0xbb, 0x20, 0x31, 0x32, 0x30]); // “停车位 120”
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(line, 'utf16le')]);
  assert.deepEqual(texts(await read(t, '一.txt', line)), [line]);
  assert.deepEqual(texts(await read(t, '二.csv', gbk)), ['停车位 120']);
  assert.deepEqual(texts(await read(t, '三.MD', utf16)), [line]);
  assert.deepEqual(texts(await read(t, '四.txt', Buffer.from(`${line}\r\n`, 'utf16le').swap16())), [line]);
  // 末尾断在半个字上，还是 UTF-8，不能变成乱码
  const cut = Buffer.from(line.repeat(20)).subarray(0, -4);
  assert.match(texts(await read(t, '五.txt', cut))[0]!, /^规划说明第一行/);

  const long = Array.from({length: 401}, (_, index) => `第 ${index + 1} 行`).join('\r\n');
  const result = await read(t, '六.txt', long);
  assert.equal(result.unit, '段');
  assert.deepEqual(labels(result), ['第 1 段（1–200 行）', '第 2 段（201–400 行）', '第 3 段（401–401 行）']);
  assert.match(result.pages[1]!.text, /^第 201 行\n[^]*第 400 行$/);
});

test('图片：一页，算扫描件；内容不是图片的读不了', async t => {
  for (const name of ['现场照片.png', '现场照片.jpg', '现场照片.webp']) {
    assert.deepEqual(await readSample(name), {state: '扫描件', unit: '页', reason: '是图片，搜不到文字',
      pages: [{n: 1, label: '第 1 页', text: '', scanned: true}]});
  }
  unreadable(await read(t, '假的.jpg', 'not a picture'), /不是/);
  unreadable(await read(t, '假的.txt', readFileSync(sample('现场照片.png'))), /不是/);
});

test('旧格式和不会读的格式：未读，写明原因', async t => {
  for (const name of ['说明.doc', '指标.XLS', '汇报.ppt']) {
    assert.deepEqual(await read(t, name, '旧'), {state: '未读', unit: null, pages: [], reason: '旧格式，请另存为新格式后再导入'});
  }
  for (const name of ['总图.dwg', '模型.skp', '没有后缀']) {
    assert.deepEqual(await read(t, name, '图'), {state: '未读', unit: null, pages: [], reason: '应用不会读这种文件'});
  }
});

test('空文件说明里面没有文字；不在原处的说打不开', async t => {
  for (const [name, content] of [['空.txt', ''], ['空.docx', docx('<w:p/>')], ['空.xlsx', xlsx('')]] as const) {
    const result = await read(t, name, content);
    assert.equal(result.state, '已读', name);
    assert.equal(result.reason, '里面没有文字', name);
    assert.equal(result.pages.length, 1, name);
  }
  unreadable(await extractFile(path.join(tempDir(t).dir, '搬走了.pdf'), '搬走了.pdf'), /打不开/);
  unreadable(await extractFile(path.join(tempDir(t).dir, '搬走了.docx'), '搬走了.docx'), /打不开/);
});

// ── 坏文件 ──────────────────────────────────────────

test('坏掉的 Office 文件：读不了', async t => {
  const whole = readFileSync(sample('设计说明.docx'));
  unreadable(await read(t, '没下完.docx', whole.subarray(0, whole.length - 3000)), /坏了|不完整/);
  const damaged = Buffer.from(whole);
  damaged.fill(0xff, 200, whole.length - 3000);
  unreadable(await read(t, '中间坏了.docx', damaged), /坏了/);
  unreadable(await read(t, '断在半截.docx', docx('<w:p><w:r><w:t>没有结尾')), /坏了/);
  unreadable(await read(t, '其实是表格.docx', xlsx('')), /不是/);
  const locked = Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(1000), Buffer.from('EncryptedPackage', 'utf16le'), Buffer.alloc(1000)]);
  unreadable(await read(t, '加密.docx', locked), /有密码/);
});

test('XML 里自带的实体不展开，也不读外面的文件', async t => {
  const secret = path.join(tempDir(t).dir, '秘密.txt');
  writeFileSync(secret, '不该出现');
  const body = p('甲&big;&out;乙');
  const document = `<!DOCTYPE d [<!ENTITY big "展开了"><!ENTITY out SYSTEM "file://${secret}">]><w:document><w:body>${body}</w:body></w:document>`;
  const result = await read(t, '实体.docx', docx('', {'word/document.xml': document}));
  assert.deepEqual(texts(result), ['甲乙']);
});

// 解压后至少 520 MB 的 docx。压缩好的一小块反复接上，测试自己不占内存；declared 是压缩包自己报的大小
function bomb(opening: string, filler: string, declared: number): Uint8Array {
  // 每一块都能单独接在别的块后面
  const pack = (text: string) => deflateRawSync(text, {finishFlush: constants.Z_SYNC_FLUSH});
  const block = pack(filler.repeat(2 ** 20 / filler.length));
  const packed = Buffer.concat([pack(`<w:document><w:body>${opening}`), ...Array<Buffer>(520).fill(block), Buffer.from([3, 0])]);
  const archive = Buffer.from(zipSync({
    '_rels/.rels': strToU8(rels([['rId1', 'officeDocument', 'word/document.xml']])),
    'word/document.xml': [packed, {level: 0}],
  }));
  const entry = archive.lastIndexOf(Buffer.from('504b0102', 'hex'));
  archive.writeUInt16LE(8, entry + 10); // 内容其实是压缩过的
  archive.writeUInt32LE(declared, entry + 24);
  return archive;
}

test('解压后超过 500 MB 的 docx：读不了，不会把内存撑满', async t => {
  const {dir} = tempDir(t);
  const reader = startReader({start: script => startChild(script, ['--max-old-space-size=300'])});
  t.after(() => reader.close());
  const files = {
    '自己说很大.docx': bomb('', ' '.repeat(64), 520 * 2 ** 20),
    // 压缩包报的大小不能信。每一小块都合理，加起来太大
    '很多空白.docx': bomb('', ' '.repeat(64), 1000),
    '一个段落.docx': bomb('<w:p><w:r><w:t>', 'a'.repeat(64), 1000),
  };
  for (const [name, content] of Object.entries(files)) {
    assert.ok(content.length < 5 * 2 ** 20, `${name} 本身很小`);
    writeFileSync(path.join(dir, name), content);
    unreadable(await reader.extract(path.join(dir, name), name), /太大/);
  }
  assert.equal((await reader.extract(sample('设计说明.docx'), '设计说明.docx')).state, '已读');
});

test('反复引用一大段文字的表格：读不了，不会把内存撑满', async t => {
  const cells = '<row><c t="s"><v>0</v></c></row>'.repeat(20_000);
  const shared = `<sst><si><t>${'长'.repeat(20_000)}</t></si></sst>`;
  unreadable(await read(t, '放大.xlsx', xlsx(cells, {'xl/sharedStrings.xml': shared})), /太多/);
});

test('超过 3000 段：读不了，请人拆开', async t => {
  unreadable(await read(t, '太长.csv', 'a\n'.repeat(200 * 3000 + 1)), /太多/);
  assert.equal((await read(t, '刚好.csv', 'a\n'.repeat(200 * 3000))).pages.length, 3000);
});

test('读完后原文件的内容和修改时间都没变', async () => {
  for (const name of ['规划条件.pdf', '设计说明.docx', '方案汇报.pptx', '指标表.xlsx', '现场照片.jpg']) {
    const before = {stat: statSync(sample(name)), bytes: readFileSync(sample(name))};
    await readSample(name);
    if (/pdf|jpg/.test(name)) await renderPage(sample(name), name, 1, 100);
    assert.equal(statSync(sample(name)).mtimeMs, before.stat.mtimeMs, name);
    assert.deepEqual(readFileSync(sample(name)), before.bytes, name);
  }
});

// ── 页面图 ──────────────────────────────────────────

// 图里有颜色的点占多少。字很细，缩小后是浅灰的
async function ink(png: Uint8Array): Promise<number> {
  const image = await loadImage(png);
  const context = createCanvas(image.width, image.height).getContext('2d');
  context.drawImage(image, 0, 0);
  const {data} = context.getImageData(0, 0, image.width, image.height);
  let dark = 0;
  for (let index = 0; index < data.length; index += 4) if (data[index]! < 200 && data[index + 3]! > 0) dark++;
  return dark / (data.length / 4);
}

test('页面图最长边不超过 maxSide，不是空白', async () => {
  for (const [name, page] of [['规划条件.pdf', 1], ['规划条件.pdf', 3], ['扫描件.pdf', 2], ['现场照片.png', 1], ['现场照片.jpg', 1], ['现场照片.webp', 1]] as const) {
    const {png, width, height} = await renderPage(sample(name), name, page, 300);
    assert.deepEqual([...png.subarray(1, 4)], [...Buffer.from('PNG')]);
    const image = await loadImage(png);
    assert.deepEqual([image.width, image.height], [width, height]);
    assert.equal(height, 300, `${name} 竖着，最长边是高`);
    assert.ok(width > 200 && width < 220, `${name} 宽 ${width}`);
    assert.ok(await ink(png) > 0.001, `${name} 第 ${page} 页是空白`);
  }
});

test('小图不放大；没有这一页、不能出图的格式，说清楚', async () => {
  const {width, height} = await renderPage(sample('现场照片.png'), '现场照片.png', 1, 4000);
  assert.deepEqual([width, height], [310, 438]);
  await assert.rejects(renderPage(sample('规划条件.pdf'), '规划条件.pdf', 4, 300), /没有这一页/);
  await assert.rejects(renderPage(sample('现场照片.png'), '现场照片.png', 2, 300), /没有这一页/);
  await assert.rejects(renderPage(sample('设计说明.docx'), '设计说明.docx', 1, 300), /没有页面图/);
});

// ── 单独的进程 ──────────────────────────────────────

function open(t: TestContext, options?: ReaderOptions) {
  const reader = startReader(options);
  t.after(() => reader.close());
  return reader;
}

test('在单独进程里读，结果和直接读一样；排队的每份都有结果', async t => {
  const reader = open(t);
  const names = ['规划条件.pdf', '有密码.pdf', '设计说明.docx', '指标表.xlsx', '现场照片.png'];
  const results = await Promise.all(names.map(name => reader.extract(sample(name), name)));
  for (const [index, name] of names.entries()) assert.deepEqual(results[index], await readSample(name));
});

test('在单独进程里出图；出不了时报的错给人看', async t => {
  const reader = open(t);
  const {png, width, height} = await reader.render(sample('规划条件.pdf'), '规划条件.pdf', 1, 400);
  assert.deepEqual([width, height], [283, 400]);
  assert.ok(await ink(png) > 0.001);
  await assert.rejects(reader.render(sample('有密码.pdf'), '有密码.pdf', 1, 400), {name: 'ApiError', message: /有密码/});
});

// count 页的 PDF，每页一句不同的话。页都排在前面，内容排在后面，读到哪页才用得着哪页的内容
function bigPdf(count: number): string {
  const numbers = Array.from({length: count}, (_, index) => index + 1);
  const contents = numbers.map(page => `BT /F1 12 Tf 50 700 Td ${`(Page ${page} parking and floor area) Tj 0 -14 Td `.repeat(40)}ET`);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${count} /Kids [${numbers.map(page => `${page + 3} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...numbers.map(page => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 3 0 R >> >> /Contents ${page + 3 + count} 0 R >>`),
    ...contents.map(content => `<< /Length ${content.length} >>\nstream\n${content}\nendstream`),
  ];
  let body = '%PDF-1.5\n';
  let table = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const [index, text] of objects.entries()) {
    table += `${String(body.length).padStart(10, '0')} 00000 n \n`;
    body += `${index + 1} 0 obj\n${text}\nendobj\n`;
  }
  return `${body}${table}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${body.length}\n%%EOF`;
}

test('PDF 读到一半文件没了：整份说打不开，不当成扫描页', async t => {
  const file = path.join(tempDir(t).dir, '移动硬盘上的.pdf');
  writeFileSync(file, bigPdf(1000));
  let pages = 0;
  const result = await extractPages(file, '移动硬盘上的.pdf', () => {
    if (++pages === 1) truncateSync(file, 100);
  });
  assert.ok(pages < 1000);
  assert.deepEqual(result, {state: '读不了', unit: null, reason: '打不开，文件可能被移走了，或者正被别的程序占着'});
});

test('一份超时：返回“读不了”，进程重开后能读下一份', async t => {
  const file = path.join(tempDir(t).dir, '很慢.pdf');
  writeFileSync(file, bigPdf(3000));
  const reader = open(t, {timeoutMs: 300});
  const slow = reader.extract(file, '很慢.pdf');
  const next = reader.extract(sample('指标表.xlsx'), '指标表.xlsx');
  unreadable(await slow, /太久/);
  assert.equal((await next).state, '已读');
});

test('读到一半进程没了：这份“读不了”，后面的照常', async t => {
  const reader = open(t, {start: script => {
    const child = startChild(script);
    return {...child, send(message) {
      child.send(message);
      if (JSON.stringify(message).includes('有密码')) child.kill();
    }};
  }});
  const [first, second] = await Promise.all([
    reader.extract(sample('有密码.pdf'), '有密码.pdf'), reader.extract(sample('设计说明.docx'), '设计说明.docx')]);
  unreadable(first, /出了问题/);
  assert.equal(second.state, '已读');
});

test('长时间取字的时候，页面图不用等', async t => {
  const file = path.join(tempDir(t).dir, '很长.pdf');
  writeFileSync(file, bigPdf(3000));
  const reader = open(t);
  let done = false;
  const long = reader.extract(file, '很长.pdf').then(result => {
    done = true;
    return result;
  });
  await reader.render(sample('规划条件.pdf'), '规划条件.pdf', 1, 300);
  assert.equal(done, false);
  const result = await long;
  assert.equal(result.pages.length, 3000);
  assert.deepEqual([1, 1500, 3000].map(n => result.pages[n - 1]!.text.split('\n')[0]),
    [1, 1500, 3000].map(n => `Page ${n} parking and floor area`));
});

test('进程根本开不起来：报错，不把资料记成“读不了”', async t => {
  const reader = open(t, {script: path.join(FILES, '没有这个.ts')});
  await assert.rejects(reader.extract(sample('规划条件.pdf'), '规划条件.pdf'), /没有启动/);
  const missing = open(t, {pdfData: path.join(FILES, '没有')});
  await assert.rejects(missing.extract(sample('规划条件.pdf'), '规划条件.pdf'), /没有启动/);
  const refused = open(t, {start: () => { throw new Error('refused'); }});
  await assert.rejects(refused.render(sample('规划条件.pdf'), '规划条件.pdf', 1, 300), /没有启动/);
});

test('闲久了自己关掉，再用时重新开', async t => {
  let started = 0;
  const reader = open(t, {idleMs: 1, start: script => {
    started++;
    return startChild(script);
  }});
  for (let round = 1; round <= 3; round++) {
    assert.equal((await reader.extract(sample('指标表.xlsx'), '指标表.xlsx')).state, '已读');
    // 第一轮马上接着用，正好赶上它在关；后面等它关完
    if (round > 1) await new Promise(resolve => setTimeout(resolve, 200));
    else await new Promise(resolve => setTimeout(resolve, 2));
  }
  assert.equal(started, 3);
});

test('PDF 里坏了一页：写明是哪一页，别的页照常', async t => {
  const result = await open(t).extract(sample('坏了一页.pdf'), '坏了一页.pdf');
  assert.equal(result.state, '已读');
  assert.equal(result.reason, '有 1 页读不出来：第 3 页，后面可能还缺页');
  assert.match(result.pages[1]!.text, /机动车停车位/);
});

test('关掉时，没读完的不算“读不了”', async () => {
  const reader = startReader();
  const pending = [reader.extract(sample('规划条件.pdf'), '规划条件.pdf'), reader.extract(sample('设计说明.docx'), '设计说明.docx')];
  const checks = pending.map(item => assert.rejects(item, /已经关了/));
  await reader.close();
  await Promise.all(checks);
  await assert.rejects(reader.extract(sample('规划条件.pdf'), '规划条件.pdf'), /已经关了/);
});

test('取字规则有版本号', () => {
  assert.equal(EXTRACT_VERSION, 1);
});
