import assert from 'node:assert/strict';
import test from 'node:test';
import {excerpt, foldSlices, normalize, segmentFor, wordsOf} from '../../src/local/text-match.ts';

// 和文字库一样：先存统一写法和各段从哪里开始，再只取要用的那一段做摘录
function find(text: string, query: string, size?: number) {
  const words = wordsOf(query);
  const slices = [...foldSlices(text, size)];
  const norm = slices.map(slice => slice.norm).join('');
  if (!words.every(word => norm.includes(word))) return null;
  const at = [...norm.slice(0, norm.indexOf(words[0]!))].length;
  const {from, count, lead} = segmentFor(slices.map(slice => slice.start), at, words[0]!);
  return excerpt([...text].slice(from, from + count).join(''), lead, words);
}

test('分段做统一写法，和整页一起做一样；不从一个字中间切开', () => {
  const text = 'cafe\u0301 😀Ａ　停\u200b车㎡\n'.repeat(50);
  const whole = normalize(text);
  for (const size of [1, 2, 3, 7, 64]) {
    const slices = [...foldSlices(text, size)];
    assert.ok(slices.length > 1);
    assert.equal(slices.map(slice => slice.norm).join(''), whole, `每段 ${size} 个字`);
    for (const {start: [original, folded]} of slices) {
      assert.equal(normalize([...text].slice(0, original).join('')), [...whole].slice(0, folded).join(''), '两边的起点对得上');
    }
  }
  assert.equal(normalize('容 积\n率　２．５ ㎡ CAFÉ'), '容积率2.5m2café');
});

test('乱序的字、空白和组合字符：都找得到，标出的位置都对，每段多长都一样', () => {
  const units = ['停', '车', '位', '率', '２', '．', '５', '2', '.', '5', 'Ｇ', 'G', 'b', '㎡', '²', 'ﬁ', 'ß', '½', 'é', 'e\u0301', '𠮷',
    '葛\u{e0100}', 'か\u3099', '，', ',', '（', ')', '①', 'Ω', 'İ', '㍿', '…', '<', '=\u0338'];
  const gaps = ['', '', '', ' ', '\n', '　', '\u200b', '\u00ad', ' \n  '];
  let seed = 7;
  const random = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  for (let round = 0; round < 400; round++) {
    const parts = Array.from({length: 300}, () => units[random(units.length)]!);
    const text = parts.map(unit => unit + gaps[random(gaps.length)]!).join('');
    const from = random(290);
    const query = parts.slice(from, from + 6).join('');
    for (const size of [40, 10_000]) {
      const hit = find(text, query, size);
      assert.ok(hit, `没找到 ${query}`);
      assert.ok(text.includes(hit.snippet));
      assert.ok(hit.marks.some(([a, b]) => normalize(hit.snippet.slice(a, b)).includes(normalize(query))), `${query} ${JSON.stringify(hit)}`);
    }
  }
});

test('要找的词中间隔着很长的空白，也标得出头尾', () => {
  const text = `${'甲'.repeat(5000)}停${' '.repeat(25_000)}车${'乙'.repeat(5000)}`;
  const {snippet, marks} = find(text, '停车')!;
  assert.deepEqual(marks.map(([a, b]) => [snippet[a], snippet[b - 1], b - a]), [['停', '车', 25_002]]);
});
