// 用符号字体打的字：存的是编号，要看字体才知道是什么。写成平常的字，认不出的留个记号，不能悄悄丢掉
const MARK = '[符号]';

// Symbol 字体从 0x20 和 0xa0 起依次是这些字
const SYMBOL_LOW = ' !∀#∃%&∋()∗+,−./0123456789:;<=>?≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_‾αβχδεφγηιφκλμνοπθρστυϖωξψζ{|}~';
const SYMBOL_HIGH = '€ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…⏐⎯↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊〈®©™∑';

const spread = (from: number, chars: string): [number, string][] => [...chars].map((char, index) => [from + index, char]);
const TABLES: [font: RegExp, table: Map<number, string>][] = [
  [/^wingdings\s*2/i, new Map([[0x4f, '✗'], [0x50, '✓'], [0x51, '☒'], [0x52, '☑'], [0x53, '☒'], [0x54, '☒'], [0xa3, '□']])],
  [/^wingdings\s*3/i, new Map()],
  [/^wingdings/i, new Map([[0x4a, '☺'], [0x6c, '●'], [0x6e, '■'], [0x6f, '□'], [0x71, '□'], [0x72, '□'], [0x75, '◆'], [0x76, '❖'],
    ...spread(0x81, '①②③④⑤⑥⑦⑧⑨⑩'), ...spread(0x8c, '❶❷❸❹❺❻❼❽❾❿'), [0x9f, '•'], [0xa1, '○'], [0xa7, '▪'], [0xa8, '□'], [0xab, '★'], [0xd8, '➢'],
    ...spread(0xdf, '←→↑↓↖↗↙↘⬅➔'), [0xfb, '✗'], [0xfc, '✓'], [0xfd, '☒'], [0xfe, '☑']])],
  [/^webdings/i, new Map([[0x61, '✔'], [0x63, '□'], [0x72, '✖']])],
  [/^symbol(mt|\b)/i, new Map([...spread(0x20, SYMBOL_LOW), ...spread(0xa0, SYMBOL_HIGH), [0xf1, '〉'], [0xf2, '∫']])],
];

// 符号字体的字放在 F020–F0FF 这一段
export const hasSymbols = (text: string): boolean => /[\uf020-\uf0ff]/.test(text);

// 字体名字前面可能带着“ABCDEF+”
const tableOf = (font: string | undefined) => font && TABLES.find(([name]) => name.test(font.replace(/^[A-Z]{6}\+/, '')))?.[1];

// 没给字体、或字体不认识的，原样留着，由 markUnknown 处理
export function readSymbols(text: string, font: string | undefined): string {
  const table = hasSymbols(text) && tableOf(font);
  return table ? text.replace(/[\uf020-\uf0ff]/g, char => table.get(char.charCodeAt(0) - 0xf000) ?? char) : text;
}

// Office 里也常存成平常的字，换上符号字体才变样：Wingdings 2 的 R 看到的是 ☑。
// 英文数字那一段和后面 ³ £ 这一段，可以各用一种字体。表里没有的放回 F0 那一段，由 markUnknown 留记号
export function readFont(text: string, low: string | undefined, high = low): string {
  const tables = [tableOf(low), tableOf(high)] as const;
  if (!tables[0] && !tables[1]) return text;
  return text.replace(/[\x20-\x9f\xa1-\xff\uf020-\uf0ff]/g, char => {
    const code = char.charCodeAt(0);
    const table = tables[code < 0x80 ? 0 : 1];
    return table ? table.get(code % 0xf000) ?? String.fromCharCode(0xf000 + code % 0xf000) : char;
  });
}

// PPT 另外记着的符号字体：自动更正把 --> 换成 Wingdings 的 à，后面接着打的字也带着这个记录，
// 显示的却是原来的字体。所以只换 F0 那一段和箭头那几个，别的 ± × ² 照打的写
export function readArrows(text: string, font: string | undefined): string {
  const arrows = /^wingdings$/i.test(font ?? '') ? tableOf(font) : undefined;
  return readSymbols(arrows ? text.replace(/[\xdf-\xe8]/g, char => arrows.get(char.charCodeAt(0)) ?? char) : text, font);
}

// Word 插入的一个符号：编号可能带 F0，也可能不带；不是符号字体的，编号就是字本身
export function readSymbol(code: number, font: string): string {
  return Number.isInteger(code) && code > 0 && code <= 0xffff ? readFont(String.fromCharCode(code), font) : MARK;
}

// 行首那几个编号，常见符号字体里都是项目符号；其余的说不准，留个记号
export function markUnknown(text: string): string {
  if (!hasSymbols(text)) return text;
  return text.replaceAll('\uf020', ' ').replace(/^([^\S\n]*)[\uf0b7\uf06c\uf06e\uf0a7\uf075\uf076\uf0d8](?=\s)/gm, '$1•')
    .replace(/[\uf020-\uf0ff]+/g, MARK);
}
