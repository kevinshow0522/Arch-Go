import assert from 'node:assert/strict';
import {readFileSync, statSync, truncateSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import test from 'node:test';
import type {TestContext} from 'node:test';
import {constants, deflateRawSync} from 'node:zlib';
import {createCanvas, GlobalFonts, loadImage, PDFDocument} from '@napi-rs/canvas';
import {strToU8, zipSync} from 'fflate';
import {EXTRACT_VERSION, extractFile, extractPages, renderPage} from '../../src/local/extract/index.ts';
import type {Extraction} from '../../src/local/extract/index.ts';
import {numberFormat} from '../../src/local/extract/number-format.ts';
import {startChild, startReader} from '../../src/local/reader-process.ts';
import type {ReaderChild, ReaderOptions} from '../../src/local/reader-process.ts';
import {closersOf, fixtures, tempDir} from '../helpers.ts';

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
  assert.deepEqual(labels(result), ['工作表 指标（有隐藏的行）', '工作表 旧数据（隐藏）']);
  assert.equal(result.pages[0]!.text, [
    '第1行\t经济技术指标', '第2行\t总建筑面积\t12,500.50\t㎡', '第3行（隐藏）\t绿地率\t30.5%', '第4行\t批复日期\t2026年3月9日',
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
  const reader = open(t, {start: script => startChild(script, ['--max-old-space-size=300'])});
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
  closersOf(t).push(reader);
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
  const stopped = await slow;
  unreadable(stopped, /太久/);
  assert.equal(stopped.retry, true);
  assert.equal((await next).state, '已读');
  assert.equal('retry' in await next, false);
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
  assert.equal(first.retry, true);
  assert.equal(second.state, '已读');
  // 文件本身读不了的，再读也一样
  assert.equal('retry' in await reader.extract(sample('有密码.pdf').replace('有密码', '没有这个'), '没有这个.pdf'), false);
  const broken = path.join(tempDir(t).dir, '坏.docx');
  writeFileSync(broken, 'PK坏');
  const result = await reader.extract(broken, '坏.docx');
  assert.equal(result.state, '读不了');
  assert.equal('retry' in result, false);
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

// ── 符号、幂、公式 ──────────────────────────────────

const run = (text: string, props = '') => `<w:r>${props && `<w:rPr>${props}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const sym = (font: string, code: string) => `<w:r><w:sym w:font="${font}" w:char="${code}"/></w:r>`;
const RAISED = '<w:vertAlign w:val="superscript"/>';

test('DOCX：用符号字体打的 ≥ ≤ ± ☑ 都写成平常的字，认不出的留个记号', async t => {
  const result = await read(t, '符号.docx', docx([
    `<w:p>${run('耐火极限')}${sym('Symbol', 'F0B3')}${run('2.0h，坡度')}${sym('Symbol', 'F0A3')}${run('8%，标高')}${sym('Symbol', 'F0B1')}${run('0.000')}</w:p>`,
    `<w:p>${sym('Wingdings 2', 'F052')}${run('同意 ')}${sym('Wingdings 2', 'F0A3')}${run('不同意 ')}${sym('Wingdings', 'F0FE')}${sym('MS Gothic', '2611')}</w:p>`,
    `<w:p>${run('直径')}${run('\uf066', '<w:rFonts w:ascii="Symbol" w:hAnsi="Symbol"/>')}${run('20，温度25')}${sym('Symbol', '00B0')}</w:p>`,
    `<w:p>${run('看')}${sym('没听过的字体', 'F0B3')}${run('这里')}</w:p>`,
  ].join('')));
  assert.equal(result.pages[0]!.text, '耐火极限≥2.0h，坡度≤8%，标高±0.000\n☑同意 □不同意 ☑☑\n直径φ20，温度25°\n看[符号]这里');
});

// 一页 PDF，每种字体一段文字；字体没有字形，只说明每个编号是什么字
function pdfWithFonts(runs: [font: string, text: string][]): string {
  const hex = (text: string) => [...text].map(char => char.charCodeAt(0).toString(16).padStart(4, '0')).join('');
  const content = `BT 50 700 Td ${runs.map(([, text], index) =>
    `/F${index} 12 Tf <${[...text].map((_, at) => (at + 1).toString(16).padStart(4, '0')).join('')}> Tj`).join(' ')} ET`;
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 4 0 R /Resources << /Font << ${runs.map((_, index) => `/F${index} ${5 + index * 3} 0 R`).join(' ')} >> >> >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`];
  for (const [index, [font, text]] of runs.entries()) {
    const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /X def 1 begincodespacerange <0000> <ffff> endcodespacerange ${
      text.length} beginbfchar ${[...text].map((char, at) => `<${(at + 1).toString(16).padStart(4, '0')}> <${hex(char)}>`).join(' ')} endbfchar endcmap end end`;
    objects.push(`<< /Type /Font /Subtype /Type0 /BaseFont /${font} /Encoding /Identity-H /DescendantFonts [${6 + index * 3} 0 R] /ToUnicode ${7 + index * 3} 0 R >>`,
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${font} /DW 1000 /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> >>`,
      `<< /Length ${cmap.length} >>\nstream\n${cmap}\nendstream`);
  }
  return `%PDF-1.5\n${objects.map((text, index) => `${index + 1} 0 obj\n${text}\nendobj\n`).join('')}trailer\n<< /Root 1 0 R >>\n%%EOF`;
}

test('PDF：符号按字体认，同一个编号在两种字体里不一样；不知道字体的不乱猜', async t => {
  const result = await read(t, '符号.pdf', pdfWithFonts([['SimSun', '耐火极限'], ['ABCDEF+SymbolMT', '\uf0b3'], ['SimSun', '两小时'],
    ['BCDEFG+Wingdings2', '\uf0a3'], ['SimSun', '坡度'], ['ABCDEF+SymbolMT', '\uf0a3'], ['NoName', '\uf0a3']]));
  assert.equal(result.pages[0]!.text, '耐火极限≥两小时□坡度≤[符号]');
});

test('上标的数字不和前面的数连成另一个数', async t => {
  const math = '<m:oMath><m:sSup><m:e><m:r><m:t>10</m:t></m:r></m:e><m:sup><m:r><m:t>3</m:t></m:r></m:sup></m:sSup>'
    + '<m:rad><m:deg/><m:e><m:r><m:t>5</m:t></m:r></m:e></m:rad></m:oMath>';
  const formula = '<m:oMath><m:f><m:num><m:r><m:t>a+b</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f>'
    + '<m:d><m:e><m:r><m:t>c-d</m:t></m:r></m:e></m:d></m:oMath>';
  const word = await read(t, '幂.docx', docx([
    `<w:p>${run('面积10')}${run('4', RAISED)}${run('m')}${run('2', RAISED)}${run('，10')}${run('-', RAISED)}${run('1', RAISED)}${run('2', RAISED)}${run('，C30')}</w:p>`,
    `<w:p>${math}</w:p><w:p>${formula}</w:p>`,
  ].join('')));
  assert.equal(word.pages[0]!.text, '面积10^4m2，10^-12，C30\n10^3√(5)\n(a+b)/2(c-d)');
  const sheet = await read(t, '幂.xlsx', xlsx('<row r="1"><c r="A1" t="inlineStr"><is><r><t>10</t></r><r><rPr><vertAlign val="superscript"/></rPr><t>4</t></r>'
    + '<r><t>m</t></r><r><rPr><vertAlign val="superscript"/></rPr><t>3</t></r></is></c></row>'));
  assert.equal(sheet.pages[0]!.text, '第1行\t10^4m3');
  const deck = await read(t, '幂.pptx', pptx([{body: '<p:sp><p:txBody><a:p><a:r><a:t>10</a:t></a:r><a:r><a:rPr baseline="30000"/><a:t>4</a:t></a:r><a:r><a:t>m²</a:t></a:r></a:p></p:txBody></p:sp>'}]));
  assert.equal(deck.pages[0]!.text, '10^4m²');
});

// slides 里每张给出形状，另可给关系和别的文件
function pptx(slides: {body: string; rels?: [string, string, string][]}[], parts: Record<string, string> = {}): Uint8Array {
  const all: Record<string, string> = {
    '_rels/.rels': rels([['rId1', 'officeDocument', 'ppt/presentation.xml']]),
    'ppt/presentation.xml': `<p:presentation><p:sldIdLst>${slides.map((_, index) => `<p:sldId id="${256 + index}" r:id="s${index}"/>`).join('')}</p:sldIdLst></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': rels(slides.map((_, index) => [`s${index}`, 'slide', `slides/slide${index}.xml`])),
  };
  for (const [index, slide] of slides.entries()) {
    all[`ppt/slides/slide${index}.xml`] = `<p:sld><p:cSld><p:spTree>${slide.body}</p:spTree></p:cSld></p:sld>`;
    all[`ppt/slides/_rels/slide${index}.xml.rels`] = rels(slide.rels ?? []);
  }
  return zip({...all, ...parts});
}

// ── 取不出来的要说明 ────────────────────────────────

const chart = `<c:chartSpace><c:chart><c:title><c:tx><c:rich><a:p><a:r><a:t>面积构成</a:t></a:r></a:p></c:rich></c:tx></c:title><c:plotArea><c:pieChart>
  <c:ser><c:tx><c:strRef><c:strCache><c:pt idx="0"><c:v>地上</c:v></c:pt></c:strCache></c:strRef></c:tx>
    <c:cat><c:strRef><c:strCache><c:pt idx="0"><c:v>住宅</c:v></c:pt><c:pt idx="1"><c:v>商业</c:v></c:pt></c:strCache></c:strRef></c:cat>
    <c:val><c:numRef><c:numCache><c:formatCode>0%</c:formatCode><c:pt idx="0"><c:v>0.6</c:v></c:pt><c:pt idx="1"><c:v>0.4</c:v></c:pt></c:numCache></c:numRef></c:val>
  </c:ser></c:pieChart></c:plotArea></c:chart></c:chartSpace>`;
const CHART_TEXT = '图表：面积构成\n\t地上\n住宅\t60%\n商业\t40%';
const smart = '<dgm:dataModel><dgm:ptLst><dgm:pt><dgm:t><a:p><a:r><a:t>先审批后施工</a:t></a:r></a:p></dgm:t></dgm:pt></dgm:ptLst></dgm:dataModel>';

test('DOCX：批注、页眉页脚、图表、SmartArt、老式艺术字都取出来；嵌入的文件说明没取', async t => {
  const body = `<w:p>${run('限高60米')}<w:r><w:commentReference w:id="3"/></w:r></w:p>
    <w:p><w:r><w:drawing><c:chart r:id="c1"/></w:drawing></w:r></w:p><w:p><w:r><w:drawing><dgm:relIds r:dm="d1" r:lo="x"/></w:drawing></w:r></w:p>
    <w:p><w:r><w:pict><v:shape><v:textpath string="仅供报批"/></v:shape></w:pict></w:r></w:p>`;
  const parts = {
    'word/_rels/document.xml.rels': rels([['c1', 'chart', 'charts/chart1.xml'], ['d1', 'diagramData', 'diagrams/data1.xml'], ['m', 'comments', 'comments.xml'],
      ['h1', 'header', 'header1.xml'], ['h2', 'header', 'header2.xml'], ['h3', 'header', 'header3.xml'], ['f1', 'footer', 'footer1.xml']]),
    'word/comments.xml': `<w:comments><w:comment w:id="3" w:author="甲">${p('要和规划局再核实')}</w:comment></w:comments>`,
    'word/charts/chart1.xml': chart, 'word/diagrams/data1.xml': smart,
    'word/header1.xml': `<w:hdr>${p('工程编号 2026-018')}</w:hdr>`, 'word/header2.xml': `<w:hdr>${p('工程编号 2026-018')}</w:hdr>`,
    'word/header3.xml': `<w:hdr>${p('2026-018')}</w:hdr>`,
    'word/footer1.xml': `<w:ftr>${p('第 3 页 共 9 页')}</w:ftr>`,
  };
  const result = await read(t, '齐全.docx', docx(body, parts));
  assert.deepEqual(result.pages.map(page => [page.label, page.text]), [
    ['第 1 段', `限高60米[批注1]\n[批注1] 要和规划局再核实\n${CHART_TEXT}\n先审批后施工\n仅供报批`],
    ['第 2 段 页眉页脚', '工程编号 2026-018\n2026-018'],
  ]);
  assert.equal(result.reason, null, '都取出来了，不用说');

  const embedded = await read(t, '嵌入.docx', docx(`${p('正文')}<w:p><w:r><w:object><o:OLEObject ProgID="Excel.Sheet.12" r:id="x"/></w:object></w:r></w:p>
    <w:p><w:r><w:object><o:OLEObject ProgID="Equation.DSMT4" r:id="y"/></w:object></w:r></w:p><w:altChunk r:id="z"/>`));
  assert.equal(embedded.state, '已读');
  assert.equal(embedded.reason, '嵌入的文件、老式公式、插入的整份文档没有取出来');
});

test('附带的东西坏了：正文照样读，说明哪样没取', async t => {
  const book = await read(t, '批注坏了.xlsx', xlsx('<row r="1"><c r="A1"><v>7</v></c></row>', {
    'xl/worksheets/_rels/sheet1.xml.rels': rels([['c', 'comments', '../comments1.xml'], ['d', 'drawing', '../drawings/drawing1.xml']]),
    'xl/comments1.xml': '<comments><commentList><comment ref="A1"><te',
    'xl/drawings/drawing1.xml': '<xdr:wsDr/>', 'xl/drawings/_rels/drawing1.xml.rels': rels([['c', 'chart', '../charts/chart1.xml']]),
    'xl/charts/chart1.xml': '<c:chartSpace><c:chart><c:plotArea><c:ser><c:val><c:numRef><c:f>甲!A1</c:f></c:numRef></c:val></c:ser></c:plotArea></c:chart></c:chartSpace>',
  }));
  assert.deepEqual([book.state, texts(book), book.reason], ['已读', ['第1行\t7'], '批注、图表没有取出来']);
  const scan = await read(t, '扫描.docx', docx('<w:p><w:r><w:drawing><a:blip/></w:drawing></w:r></w:p>', {
    'word/_rels/document.xml.rels': rels([['h', 'header', 'header1.xml']]), 'word/header1.xml': `<w:hdr>${p('某某设计院')}</w:hdr>`}));
  assert.deepEqual([scan.state, scan.reason], ['扫描件', '是图片，只能搜到少量文字']);
});

test('XLSX：能回复的新批注', async t => {
  const result = await read(t, '新批注.xlsx', xlsx('<row r="1"><c r="A1"><v>7</v></c></row>', {
    'xl/worksheets/_rels/sheet1.xml.rels': rels([['c', 'comments', '../comments1.xml'], ['t', 'threadedComment', '../threadedComments/t1.xml']]),
    'xl/comments1.xml': '<comments><commentList><comment ref="A1"><text><t>给旧版本看的说明</t></text></comment></commentList></comments>',
    'xl/threadedComments/t1.xml': '<ThreadedComments><threadedComment ref="A1"><text>核对一下</text></threadedComment><threadedComment ref="A1"><text>已核对</text></threadedComment></ThreadedComments>',
  }));
  assert.deepEqual(texts(result), ['第1行\t7\n批注 A1：核对一下；已核对']);
});

test('DOCX：脚注和页眉里的图表各按自己的关系找，不会拿成正文的', async t => {
  const other = chart.replace('面积构成', '人数构成');
  const picture = '<w:p><w:r><w:drawing><c:chart r:id="c1"/></w:drawing></w:r></w:p>';
  const result = await read(t, '页眉图表.docx', docx(`${p('正文')}${picture}<w:p><w:r><w:footnoteReference w:id="2"/></w:r></w:p>`, {
    'word/_rels/document.xml.rels': rels([['c1', 'chart', 'charts/chart1.xml'], ['h', 'header', 'header1.xml'], ['f', 'footnotes', 'footnotes.xml']]),
    'word/charts/chart1.xml': chart, 'word/charts/chart2.xml': other,
    'word/header1.xml': `<w:hdr>${picture}</w:hdr>`, 'word/_rels/header1.xml.rels': rels([['c1', 'chart', 'charts/chart2.xml']]),
    'word/footnotes.xml': `<w:footnotes><w:footnote w:id="2">${p('见图')}${picture}</w:footnote></w:footnotes>`,
  }));
  assert.deepEqual(texts(result), [`正文\n${CHART_TEXT}\n[注1]\n[注1] 见图`, CHART_TEXT.replace('面积构成', '人数构成')]);
});

test('XLSX：批注、文本框、图表、单独的图表页、页眉页脚都取出来；嵌入的文件说明没取', async t => {
  const sheetRels = 'xl/worksheets/_rels/sheet1.xml.rels';
  const parts = {
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData><row r="1"><c r="A1"><v>7</v></c></row></sheetData>
      <headerFooter><oddHeader>&amp;L&amp;"宋体,常规"&amp;12工程编号 2026-018&amp;R&amp;D</oddHeader><oddFooter>第 &amp;P 页，共 &amp;N 页</oddFooter></headerFooter></worksheet>`,
    [sheetRels]: rels([['c', 'comments', '../comments1.xml'], ['d', 'drawing', '../drawings/drawing1.xml']]),
    'xl/comments1.xml': '<comments><commentList><comment ref="B3"><text><r><t>数字待</t></r><r><t>核</t></r></text></comment></commentList></comments>',
    'xl/drawings/drawing1.xml': '<xdr:wsDr><xdr:twoCellAnchor><xdr:sp><xdr:txBody><a:p><a:r><a:t>不含地下室</a:t></a:r></a:p></xdr:txBody></xdr:sp></xdr:twoCellAnchor></xdr:wsDr>',
    'xl/drawings/_rels/drawing1.xml.rels': rels([['c', 'chart', '../charts/chart1.xml']]),
    'xl/charts/chart1.xml': chart,
    'xl/worksheets/sheet2.xml': '<chartsheet><drawing r:id="d"/></chartsheet>',
    'xl/worksheets/_rels/sheet2.xml.rels': rels([['d', 'drawing', '../drawings/drawing2.xml']]),
    'xl/drawings/drawing2.xml': '<xdr:wsDr/>',
    'xl/drawings/_rels/drawing2.xml.rels': rels([['c', 'chart', '../charts/chart1.xml']]),
  };
  const sheets = '<sheet name="甲" sheetId="1" r:id="rId1"/><sheet name="图" sheetId="2" r:id="rId2"/>';
  const result = await read(t, '齐全.xlsx', xlsx('', parts, sheets));
  assert.deepEqual(texts(result), [`第1行\t7\n批注 B3：数字待核\n不含地下室\n${CHART_TEXT}\n页眉页脚：工程编号 2026-018`, CHART_TEXT]);
  assert.equal(result.reason, null);

  const embedded = await read(t, '嵌入.xlsx', xlsx('', {'xl/worksheets/sheet1.xml':
    '<worksheet><sheetData><row r="1"><c r="A1"><v>7</v></c></row></sheetData><oleObjects><oleObject progId="Word.Document.12" r:id="x"/></oleObjects></worksheet>'}));
  assert.equal(embedded.reason, '嵌入的文件没有取出来');
});

test('PPTX：图表和批注取出来；嵌入的文件说明没取', async t => {
  const result = await read(t, '齐全.pptx', pptx([{
    body: '<p:graphicFrame><a:graphic><a:graphicData><c:chart r:id="c"/></a:graphicData></a:graphic></p:graphicFrame>',
    rels: [['c', 'chart', '../charts/chart1.xml'], ['m', 'comments', '../comments/comment1.xml']],
  }], {'ppt/charts/chart1.xml': chart, 'ppt/comments/comment1.xml': '<p:cmLst><p:cm><p:text>换一张效果图</p:text></p:cm></p:cmLst>'}));
  assert.deepEqual(texts(result), [`${CHART_TEXT}\n批注：\n换一张效果图`]);
  assert.equal(result.reason, null);
  const embedded = await read(t, '嵌入.pptx', pptx([{body: '<p:graphicFrame><p:oleObj progId="Excel.Sheet.12"/></p:graphicFrame>'}]));
  assert.equal(embedded.reason, '里面没有文字；嵌入的文件没有取出来');
});

// 在 pdfWithFonts 的那一页上加批注和别的对象，8 号起是新加的
const withAnnotations = (pdf: string, annotations: string[], catalog = '') => pdf
  .replace('/MediaBox', `/Annots [${annotations.map((_, index) => `${8 + index} 0 R`).join(' ')}] /MediaBox`)
  .replace('/Type /Catalog', `/Type /Catalog ${catalog}`)
  .replace('trailer', `${annotations.map((text, index) => `${8 + index} 0 obj\n${text}\nendobj\n`).join('')}trailer`);
const utf16 = (text: string) => `<feff${Buffer.from(text, 'utf16le').swap16().toString('hex')}>`;

test('PDF：批注和表单里填的字取出来，附件说明没取；扫描页有批注还是扫描页', async t => {
  const annotations = [
    `<< /Type /Annot /Subtype /Text /Rect [10 10 30 30] /Contents ${utf16('这里要核对层高')} >>`,
    `<< /Type /Annot /Subtype /Widget /FT /Tx /T ${utf16('项目名称')} /V ${utf16('云杉路社区中心')} /Rect [10 50 200 70] >>`,
    '<< /Type /Annot /Subtype /Link /Rect [0 0 9 9] /Contents (link) >>',
    '<< /Type /Filespec /F (a.txt) /EF << /F 12 0 R >> >>',
    '<< /Type /EmbeddedFile /Length 1 >>\nstream\nx\nendstream',
  ];
  const catalog = '/AcroForm << /Fields [9 0 R] >> /Names << /EmbeddedFiles << /Names [(a.txt) 11 0 R] >> >>';
  const body = '这一页有不少于十个字的正文';
  const first = (text: string) => withAnnotations(pdfWithFonts([['SimSun', text]]), annotations, catalog).replace(/\/Annots \[[^\]]*\]/, '/Annots [8 0 R 9 0 R 10 0 R]');
  const extra = '批注：\n这里要核对层高\n表单：\n项目名称：云杉路社区中心';
  const result = await read(t, '批注.pdf', first(body));
  assert.equal(result.pages[0]!.text, `${body}\n${extra}`);
  assert.equal(result.reason, '附件没有取出来');
  const scan = await read(t, '扫描批注.pdf', first('图'));
  assert.equal(scan.state, '扫描件');
  assert.equal(scan.pages[0]!.text, `图\n${extra}`);
  assert.equal(scan.reason, '是图片，只能搜到少量文字；附件没有取出来');
});

// ── 其他审查里的 ────────────────────────────────────

test('“常规”格式不把整数部分的数字抹掉', () => {
  const show = numberFormat('General', false);
  assert.deepEqual([12345678901.5, -123456789012.25, 1234567890.5, 98765.432109876, 0.123456789012, 12345.5].map(show),
    ['12345678902', '-123456789012', '1234567891', '98765.43211', '0.123456789', '12345.5']);
});

test('文字文件里夹着零星的零字节，照常读；没有标记的 UTF-16 也认得', async t => {
  const line = '编号,停车位,120\n';
  const some = Buffer.concat([Buffer.from(line.repeat(500)), Buffer.from([0]), Buffer.from(line.repeat(500))]);
  const result = await read(t, '零.csv', some);
  assert.equal(result.state, '已读');
  assert.equal(result.pages.map(page => page.text).join('\n'), line.repeat(1000).trimEnd());
  const gbk = Buffer.from([0xcd, 0xa3, 0xb3, 0xb5, 0xce, 0xbb, 0x31]); // 停车位1
  const mixed = Buffer.concat([gbk, gbk, Buffer.from([0]), gbk, gbk]);
  assert.deepEqual(texts(await read(t, '零.txt', mixed)), ['停车位1'.repeat(4)]);
  const chinese = '容积率不大于二点五，建筑限高六十米。\n'.repeat(5);
  for (const bytes of [Buffer.from(chinese, 'utf16le'), Buffer.from(chinese, 'utf16le').swap16()]) {
    assert.deepEqual(texts(await read(t, '无标记.txt', bytes)), [chinese.trimEnd()]);
  }
});

test('PDF 结尾后面垫了很多空字节，照常读；真的没下完的还是读不了', async t => {
  const whole = readFileSync(sample('规划条件.pdf'));
  for (const padding of [Buffer.alloc(5000), Buffer.alloc(200_000, '\r\n ')]) {
    const result = await read(t, '垫过.pdf', Buffer.concat([whole, padding]));
    assert.equal(result.state, '已读');
    assert.equal(result.pages.length, 3);
  }
  unreadable(await read(t, '先占好位置.pdf', Buffer.concat([whole.subarray(0, 4000), Buffer.alloc(5000)])), /不完整/);
});

// 每行是（字距，内容）；字宽都是一个字高
function spacedPdf(lines: [spacing: number, text: string][]): string {
  const chars = [...new Set(lines.map(([, text]) => text).join(''))];
  const code = (char: string) => (chars.indexOf(char) + 1).toString(16).padStart(4, '0');
  const content = lines.map(([spacing, text], index) =>
    `BT /F0 12 Tf ${spacing} Tc 50 ${700 - index * 30} Td <${[...text].map(code).join('')}> Tj ET`).join(' ');
  return pdfWithFonts([['SimSun', chars.join('')]]).replace(/<< \/Length \d+ >>\nstream\nBT[^]*?endstream/, () => `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
}

test('PDF：字距拉开的中文不夹空格；本来就分开的词和数字不合并', async t => {
  const result = await read(t, '字距.pdf', spacedPdf([[2.3, '含地下室部分'], [1.5, '加宽1.5磅停车位'], [5, '设计总说明'], [0, '绿地率 30'], [0, '是 否'], [5, '1234'], [0, '停车位 一 二'], [0, '是 否 是 是 否'], [0, '甲 乙 丙']]));
  assert.deepEqual(result.pages[0]!.text.split('\n'), ['含地下室部分', '加宽 1.5 磅停车位', '设计总说明', '绿地率 30', '是 否', '1 2 3 4', '停车位 一 二', '是 否 是 是 否', '甲 乙 丙']);
});

test('DOCX：一行前面空着几列的，后面的格子还对着原来的列', async t => {
  const row = (before: number, ...cells: string[]) => `<w:tr>${before ? `<w:trPr><w:gridBefore w:val="${before}"/></w:trPr>` : ''}${
    cells.map(text => `<w:tc>${p(text)}</w:tc>`).join('')}</w:tr>`;
  const result = await read(t, '空列.docx', docx(`<w:tbl>${row(0, '类别', '项目', '数值')}${row(1, '绿地率', '30')}${row(2, '40')}</w:tbl>`));
  assert.equal(result.pages[0]!.text, '类别\t项目\t数值\n\t绿地率\t30\n\t\t40');
});

test('DOCX：大写数字的编号', async t => {
  const numbering = '<w:numbering><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="9"/><w:numFmt w:val="chineseLegalSimplified"/>'
    + '<w:lvlText w:val="%1、"/></w:lvl></w:abstractNum><w:num w:numId="5"><w:abstractNumId w:val="0"/></w:num></w:numbering>';
  const item = (text: string) => p(text, '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="5"/></w:numPr>');
  const result = await read(t, '大写.docx', docx(['甲', '乙', '丙'].map(item).join(''), {'word/numbering.xml': numbering}));
  assert.equal(result.pages[0]!.text, '玖、 甲\n壹拾、 乙\n壹拾壹、 丙');
});

test('快到半夜的时间不算成第二天；整点不少一分钟', () => {
  assert.equal(numberFormat('yyyy/m/d', false)(46090.9999999), '2026/3/9');
  assert.equal(numberFormat('yyyy/m/d h:mm', false)(46090.9999999), '2026/3/9 23:59');
  assert.equal(numberFormat('h:mm', false)(8 / 24), '8:00');
  assert.equal(numberFormat('h:mm', false)(46090 + 7 / 24), '7:00');
  assert.equal(numberFormat('h:mm:ss', false)(46090 + 7 / 24), '7:00:00');
});

test('XML 里奇怪的写法：没有定义的实体、注释和 CDATA 里像标签的字', async t => {
  const odd = await read(t, '实体.docx', docx(p('甲&constructor;&toString;&__proto__;乙')));
  assert.deepEqual(texts(odd), ['甲乙']);
  const long = '注'.repeat(200_000);
  const result = await read(t, '注释.docx', docx(`<!-- <w:p> 注释 > ${long} </w:p> -->${p('前')}
    <w:p><w:r><w:t><![CDATA[a <w:p> &amp; b]]></w:t></w:r><!-- </w:p> --></w:p>${p('后')}<!-- <w:p> -->`));
  assert.deepEqual(texts(result), ['前\na <w:p> &amp; b\n后']);
  const deck = await read(t, '注释.pptx', pptx([{body: ''}], {'ppt/slides/slide0.xml': '<!-- <旧> <old> --><p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>甲</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>'}));
  assert.deepEqual(texts(deck), ['甲']);
});

test('PPTX 坏了一张、XLSX 坏了一张表：只少这一张，写明是哪张', async t => {
  const shape = (text: string) => `<p:sp><p:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;
  const deck = await read(t, '坏一张.pptx', pptx([{body: shape('甲')}, {body: ''}, {body: shape('丙')}],
    {'ppt/slides/slide1.xml': `<p:sld><p:cSld><p:spTree>${shape('乙')}<p:sp><p:tx`}));
  assert.deepEqual(texts(deck), ['甲', '', '丙']);
  assert.deepEqual([deck.state, deck.reason], ['已读', '有 1 张读不出来：第 2 张']);
  const book = await read(t, '坏一张.xlsx', xlsx('<row r="1"><c r="A1"><v>7</v></c></row>', {'xl/worksheets/sheet2.xml': '<worksheet><sheetData><row r="1"><c'},
    '<sheet name="甲" sheetId="1" r:id="rId1"/><sheet name="乙" sheetId="2" r:id="rId2"/>'));
  assert.deepEqual([book.state, book.reason], ['已读', '有 1 张工作表读不出来：第 2 张工作表']);
});

test('XLSX：隐藏的行和列写明；空的隐藏列不提', async t => {
  const result = await read(t, '隐藏.xlsx', xlsx('', {'xl/worksheets/sheet1.xml': `<worksheet><cols><col min="2" max="3" hidden="1"/><col min="9" max="16384" hidden="1"/></cols>
    <sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><v>2</v></c><c r="C1"><v>3</v></c><c r="D1"><v>4</v></c></row>
    <row r="2" hidden="1"><c r="A2"><v>5</v></c></row><row r="3" hidden="1"/></sheetData></worksheet>`}));
  assert.deepEqual(labels(result), ['工作表 甲（有隐藏的行和列）']);
  assert.equal(result.pages[0]!.text, '第1行\t1\t2\t3\t4\n第2行（隐藏）\t5\n隐藏的列：B、C');
});

test('怎么都关不掉的进程：到时间就给结果，后面的照常，关闭也不会一直等', async t => {
  const file = path.join(tempDir(t).dir, '很慢.pdf');
  writeFileSync(file, bigPdf(3000));
  const stuck: ReaderChild[] = [];
  const exits: Promise<void>[] = [];
  const reader = startReader({timeoutMs: 300, start: script => {
    const child = startChild(script);
    stuck.push(child);
    exits.push(new Promise(resolve => child.onExit(resolve)));
    return {...child, kill() {}};
  }});
  closersOf(t).push({async close() {
    for (const child of stuck) child.kill();
    await Promise.all(exits);
  }});
  unreadable(await reader.extract(file, '很慢.pdf'), /太久/);
  assert.equal((await reader.extract(sample('指标表.xlsx'), '指标表.xlsx')).state, '已读');
  assert.equal(stuck.length, 2);
  const started = performance.now();
  await reader.close();
  assert.ok(performance.now() - started < 4000);
});

// ── 第二轮审查 ──────────────────────────────────────

test('用符号字体打的平常字：三种 Office 都按字体换，查不到的留记号，普通字体的不动', async t => {
  const font = (name: string, more = '') => `<w:rFonts w:ascii="${name}" w:hAnsi="${name}"${more}/>`;
  const styles = '<w:styles><w:style w:type="character" w:styleId="勾"><w:rPr><w:rFonts w:ascii="Wingdings 2" w:hAnsi="Wingdings 2"/></w:rPr></w:style></w:styles>';
  const word = await read(t, '符号字体.docx', docx([
    `<w:p>${run('R', font('Wingdings 2'))}${run('一类高层 ')}${run('£', font('Wingdings 2'))}${run('二类高层 耐火 ')}${run('³', font('Symbol'))}${run('2.0h')}</w:p>`,
    `<w:p>${run('R', '<w:rStyle w:val="勾"/>')}${run('同意，')}${run('±×', font('Symbol'))}${run('A 5', font('Wingdings'))}${run('p', font('Wingdings 3'))}</w:p>`,
    // 注明按中文字体显示的 ³，不是 Symbol 里的 ≥；名字像的字体也不是
    `<w:p>${run('m³', font('Symbol', ' w:eastAsia="宋体" w:hint="eastAsia"'))}${run('abc±', font('Symbola'))}</w:p>`,
  ].join(''), {'word/styles.xml': styles}));
  assert.equal(word.pages[0]!.text, '☑一类高层 □二类高层 耐火 ≥2.0h\n☑同意，±⋅[符号] [符号]\nμ³abc±');

  const styled = '<styleSheet><fonts><font><name val="宋体"/></font><font><name val="Wingdings 2"/></font></fonts><cellXfs><xf fontId="0"/><xf fontId="1"/></cellXfs></styleSheet>';
  const sheet = await read(t, '符号字体.xlsx', xlsx(`<row r="1"><c r="A1" t="s" s="1"><v>0</v></c><c r="B1" t="s"><v>0</v></c><c r="C1" t="s" s="1"><v>1</v></c>
    <c r="D1" t="inlineStr" s="1"><is><t>£</t></is></c></row>`, {'xl/styles.xml': styled,
    'xl/sharedStrings.xml': '<sst><si><t>R</t></si><si><r><rPr><rFont val="Symbol"/></rPr><t>³</t></r><r><rPr><rFont val="宋体"/></rPr><t>2.0h</t></r></si></sst>'}));
  assert.equal(sheet.pages[0]!.text, '第1行\t☑\tR\t≥2.0h\t□');

  const shape = (props: string, text: string) => `<a:r><a:rPr>${props}</a:rPr><a:t>${text}</a:t></a:r>`;
  const deck = await read(t, '符号字体.pptx', pptx([{body: `<p:sp><p:txBody><a:p>${shape('<a:latin typeface="Symbol"/>', '³')}${shape('', '2.0h ')}${
    shape('<a:sym typeface="Wingdings"/>', 'à 见 A 栋')}</a:p></p:txBody></p:sp>`}]));
  assert.equal(deck.pages[0]!.text, '≥2.0h → 见 A 栋');
});

test('图表的分类有两层：每个数都写全两层的名字', async t => {
  const points = (...items: [number, string | number][]) => items.map(([index, value]) => `<c:pt idx="${index}"><c:v>${value}</c:v></c:pt>`).join('');
  const levels = `<c:multiLvlStrRef><c:multiLvlStrCache><c:ptCount val="5"/><c:lvl>${points([0, '一季度'], [1, '二季度'], [2, '一季度'], [3, '二季度'])}</c:lvl>
    <c:lvl>${points([0, '2025年'], [2, '2026年'], [4, '合计'])}</c:lvl></c:multiLvlStrCache></c:multiLvlStrRef>`;
  const result = await read(t, '两层.docx', docx('<w:p><w:r><w:drawing><c:chart r:id="c1"/></w:drawing></w:r></w:p>', {
    'word/_rels/document.xml.rels': rels([['c1', 'chart', 'charts/chart1.xml']]),
    'word/charts/chart1.xml': `<c:chartSpace><c:chart><c:plotArea><c:ser><c:cat>${levels}</c:cat><c:val><c:numRef><c:numCache>${
      points([0, 1], [1, 2], [2, 3], [3, 4], [4, 10])}</c:numCache></c:numRef></c:val></c:ser></c:plotArea></c:chart></c:chartSpace>`}));
  assert.equal(result.pages[0]!.text, '图表\n2025年 一季度\t1\n2025年 二季度\t2\n2026年 一季度\t3\n2026年 二季度\t4\n合计\t10');
});

test('PDF 表单：下拉框写页面上显示的字，单选不拿内部名字当答案', async t => {
  const annotations = [
    `<< /Type /Annot /Subtype /Widget /FT /Ch /Ff 131072 /T ${utf16('耐火等级')} /Rect [30 30 90 50] /Opt [[(1) ${utf16('一级')}] [(2) ${utf16('二级')}]] /V (2) >>`,
    `<< /Type /Annot /Subtype /Widget /FT /Ch /Ff 393216 /T ${utf16('用途')} /Rect [30 60 90 80] /Opt [[(1) ${utf16('住宅')}]] /V ${utf16('自己填的')} >>`,
    '<< /Type /Annot /Subtype /Widget /Parent 11 0 R /Rect [10 10 20 20] /AS /1 /AP << /N << /1 12 0 R /Off 12 0 R >> >> >>',
    `<< /FT /Btn /Ff 32768 /T ${utf16('分类')} /V /1 /Kids [10 0 R] >>`,
    '<< /Type /XObject /Subtype /Form /BBox [0 0 10 10] /Length 0 >>\nstream\n\nendstream',
  ];
  const pdf = withAnnotations(pdfWithFonts([['SimSun', '这一页有不少于十个字的正文']]), annotations, '/AcroForm << /Fields [8 0 R 9 0 R 11 0 R] >>')
    .replace(/\/Annots \[[^\]]*\]/, '/Annots [8 0 R 9 0 R 10 0 R]');
  const result = await read(t, '表单.pdf', pdf);
  assert.equal(result.pages[0]!.text, '这一页有不少于十个字的正文\n表单：\n耐火等级：二级\n用途：自己填的\n分类：选了一项，选的是哪项要看原页');
});

test('公式里分数前后的整数不和分数连在一起；下标的数字也不和别的数连成一个', async t => {
  const m = (text: string) => `<m:r><m:t>${text}</m:t></m:r>`;
  const half = `<m:f><m:num>${m('1')}</m:num><m:den>${m('2')}</m:den></m:f>`;
  const equation = `<m:oMath>${m('3')}${half}${m('5')}</m:oMath>`;
  const log = `<m:oMath><m:sSub><m:e>${m('log')}</m:e><m:sub>${m('2')}</m:sub></m:sSub>${m('8')}</m:oMath>`;
  const lowered = '<w:vertAlign w:val="subscript"/>';
  const word = await read(t, '分数.docx', docx(`<w:p>${run('净高 ')}${equation}${run(' m')}</w:p><w:p>${log}</w:p>
    <w:p>${run('净高 3')}<m:oMath>${half}</m:oMath></w:p><w:p>${run('CO')}${run('2', lowered)}${run('，1010')}${run('2', lowered)}${run('，log')}${run('2', lowered)}${run('8')}</w:p>`));
  assert.equal(word.pages[0]!.text, '净高 3 1/2 5 m\nlog2 8\n净高 3 1/2\nCO2，1010_2，log2 8');
  const deck = await read(t, '分数.pptx', pptx([{body: `<p:sp><p:txBody><a:p><a:r><a:t>净高 3</a:t></a:r><a14:m><m:oMath>${half}</m:oMath></a14:m></a:p></p:txBody></p:sp>`}]));
  assert.equal(deck.pages[0]!.text, '净高 3 1/2');
});

test('页眉页脚：只去掉页码，比例、数字和编号都留着', async t => {
  const field = (code: string, value: string) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> ${code} </w:instrText></w:r>
    <w:r><w:fldChar w:fldCharType="separate"/></w:r>${run(value)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
  const lines = ['1/100', '1,200', '300', '第 3 页 共 9 页', '- 3 -', 'Page 3 of 9'].map(text => p(text)).join('');
  const result = await read(t, '页眉.docx', docx(p('正文'), {
    'word/_rels/document.xml.rels': rels([['h', 'header', 'header1.xml'], ['f', 'footer', 'footer1.xml']]),
    'word/header1.xml': `<w:hdr>${lines}</w:hdr>`,
    'word/footer1.xml': `<w:ftr><w:p>${field('PAGE \\* MERGEFORMAT', '12')}</w:p><w:p><w:fldSimple w:instr=" PAGE ">${run('13')}</w:fldSimple>${run('/')}${field('NUMPAGES', '40')}</w:p>
      <w:p>${field('DATE', '2026-3-9')}</w:p></w:ftr>`}));
  assert.equal(result.pages[1]!.text, '1/100\n1,200\n300\n2026-3-9');
  const sheet = await read(t, '页眉.xlsx', xlsx('', {'xl/worksheets/sheet1.xml': `<worksheet><sheetData><row r="1"><c r="A1"><v>7</v></c></row></sheetData>
    <headerFooter><oddHeader>1/100</oddHeader><oddFooter>&amp;P/&amp;N</oddFooter></headerFooter></worksheet>`}));
  assert.equal(sheet.pages[0]!.text, '第1行\t7\n页眉页脚：1/100');
});

// 真的由画图程序存出来的 PDF。每截是（文字，字号，比这一行高出多少）；给了 at 的画在那个横坐标上，不接着前一截
type Run = [text: string, size: number, rise?: number, at?: number];
function printedPdf(...pages: Run[][][]): Uint8Array {
  const fonts = path.join(path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')), 'standard_fonts');
  GlobalFonts.registerFromPath(path.join(fonts, 'LiberationSans-Regular.ttf'), 'Printed');
  const pdf = new PDFDocument();
  for (const lines of pages) {
    const context = pdf.beginPage(600, 800);
    for (const [index, runs] of lines.entries()) {
      let x = 50;
      for (const [text, size, rise = 0, at] of runs) {
        context.font = `${size}px Printed`;
        context.fillText(text, at ?? x, 60 + index * 40 - rise);
        x = (at ?? x) + context.measureText(text).width;
      }
    }
    pdf.endPage();
  }
  return pdf.close();
}

test('PDF：上标、下标和旁边的数字分得开，写法和 Word 一样；字号不一的普通一行不动', async t => {
  const result = await read(t, '上标.pdf', printedPdf([
    [['Load 10', 12], ['4', 8, 4.4], ['m', 12], ['2', 8, 4.4], [' and 10', 12], ['-3', 8, 4.4], [', CO', 12], ['2', 8, -1.4], [' in air', 12]],
    [['See the code', 12], ['1', 8, 4.4], [' for 120', 12], ['2', 10, 4.7], [' cars', 12]],
    [['Height ', 20], ['60', 12], [' m, area ', 12], ['12', 18], ['50', 9], [' and 3', 12], ['.', 9], ['5', 9]],
    [['log', 12], ['2', 8, -3], ['8, a', 12], ['1', 8, -1.4], ['2', 8, 4.4], [', 10', 12], ['2', 8, -1.4]],
    [['Net 3', 12], ['1', 8, 4.4], ['/', 12], ['2', 8, -1.4], [' m', 12]],
    [['235', 8, 4.4], ['U', 12]],
  ]));
  assert.deepEqual(result.pages[0]!.text.split('\n'), ['Load 10^4m2 and 10^-3, CO2 in air', 'See the code1 for 120^2 cars',
    'Height 60 m, area 1250 and 3.5', 'log2 8, a1^2, 10_2', 'Net 3 1/2 m', '235U']);
  assert.equal(result.reason, null);
});

test('PDF：横着放的图纸，上标照样认得', async t => {
  const upright = printedPdf([[['Load 10', 12], ['4', 8, 4.4], ['m of the steel', 12]]]);
  const pdf = new PDFDocument();
  const context = pdf.beginPage(600, 800);
  context.translate(300, 700);
  context.rotate(-Math.PI / 2);
  for (const [text, size, x, y] of [['Load 10', 12, 0, 0], ['4', 8, 0, -4.4], ['m of the steel', 12, 0, 0]] as const) {
    context.font = `${size}px Printed`;
    context.fillText(text, x, y);
    context.translate(context.measureText(text).width, 0);
  }
  pdf.endPage();
  for (const bytes of [upright, pdf.close()]) {
    assert.deepEqual(texts(await read(t, '横放.pdf', bytes)), ['Load 10^4m of the steel']);
  }
});

test('PDF：数字高低看不准的，文字不动，写明是哪几页', async t => {
  const plain: Run[] = [['This page has enough letters', 12]];
  const result = await read(t, '看不准.pdf', printedPdf(
    [plain],
    [plain, [['Load 10', 12], ['4', 12, 5], [' kN', 12]]], // 一样大，却高出一截
    [plain, [['Load 10', 12], ['4', 8, 1.4], [' kN', 12]]], // 只高出一点点
    [plain, [['Load 10', 12, 0, 50], ['m of steel', 12, 0, 96], ['4', 8, 4.4, 90.5]]], // 上标最后才画
    [plain, [['x = 10', 12, 0, 50], ['4', 8, 4.4, 83.1], ['2', 8, -2.5, 83.1]]], // 上下叠着
    [plain, [['Load 10', 12], ['4', 8, 4.4], ['m', 12]]],
  ));
  assert.equal(result.state, '已读');
  assert.equal(result.reason, '第 2、3、4、5 页有高低不齐的数字，可能连错了，请对照原文件');
  assert.match(result.pages[1]!.text, /Load 104 kN/);
  assert.match(result.pages[4]!.text, /x = 104/);
  assert.match(result.pages[5]!.text, /Load 10\^4m/);
});

// ── 第三轮审查 ──────────────────────────────────────

test('PPTX：只记了符号字体的一截里，平常打的 Ø ± × ² 不动，自动更正的箭头照样换', async t => {
  const line = (sym: string, text: string, latin = '') =>
    `<a:p><a:r><a:rPr>${latin && `<a:latin typeface="${latin}"/>`}<a:sym typeface="${sym}"/></a:rPr><a:t>${text}</a:t></a:r></a:p>`;
  const deck = await read(t, '箭头.pptx', pptx([{body: `<p:sp><p:txBody>${[
    line('Wingdings', 'à 管径Ø100 ±5 ×2 m²'), line('Wingdings', 'ßç è ä \uf0fe'), line('Symbol', '×3 à la \uf0b3 2'),
    line('Wingdings', '³ à ±5', 'Symbol'), line('Wingdings', 'à Ø100', '宋体'),
  ].join('')}</p:txBody></p:sp>`}]));
  assert.equal(deck.pages[0]!.text, '→ 管径Ø100 ±5 ×2 m²\n←⬅ ➔ ↗ ☑\n×3 à la ≥ 2\n≥ → ±5\n→ Ø100');
  assert.equal(deck.reason, null);
});

test('PDF：大号数字旁边居中的小字不是上标；小到一半左右的上标还认得', async t => {
  const plain: Run[] = [['This page has enough letters', 12]];
  const result = await read(t, '大数字.pdf', printedPdf(
    [plain, [['85', 32], ['12 items passed', 10, 8, 88.6]]],
    [plain, [['Load 10', 12], ['4', 6.5, 4.4], ['m', 12]]],
  ));
  assert.doesNotMatch(result.pages[0]!.text, /\^/);
  assert.match(result.pages[1]!.text, /Load 10\^4m/);
  assert.equal(result.reason, '第 1 页有高低不齐的数字，可能连错了，请对照原文件');
});
