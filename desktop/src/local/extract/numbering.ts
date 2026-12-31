// Word 的自动编号不写在文字里，按 numbering.xml 的规则算出来，条文号才能搜、能引用
import {attr, child, descendants, kidsOf, nameOf} from './office.ts';
import type {XmlNode} from './office.ts';

type Level = {start: number; format: string; text: string; style: string | undefined; plain: boolean};
type List = {levels: Map<number, Level>; base: string; restarts: Map<number, number>};
export type Numbering = {
  // 下一个用这个编号的段落写什么，没有编号就是空的
  next(listId: string, level: number | null, style: string | undefined): string;
};

function chinese(value: number): string {
  if (value <= 0 || value >= 10_000) return String(value);
  let out = '';
  for (const [unit, name] of [[1000, '千'], [100, '百'], [10, '十'], [1, '']] as const) {
    const digit = Math.floor(value / unit) % 10;
    if (digit) out += '零一二三四五六七八九'[digit] + name;
    else if (out && !out.endsWith('零') && value % unit) out += '零';
  }
  return out;
}

// 大写数字，十也写成“壹拾”
const legal = (value: number) => chinese(value).replace(/[一二三四五六七八九十百千]/g, char => '壹贰叁肆伍陆柒捌玖拾佰仟'['一二三四五六七八九十百千'.indexOf(char)]!);

function roman(value: number): string {
  let out = '';
  for (const [size, mark] of [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
    [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as const) {
    for (; value >= size; value -= size) out += mark;
  }
  return out;
}

// 26 个字母用完后是 AA、BB
const letter = (value: number) => String.fromCharCode(65 + (value - 1) % 26).repeat(Math.ceil(value / 26));

function show(value: number, format: string): string {
  if (value < 1 || value > 9999) return format === 'none' ? '' : String(value);
  switch (format) {
    case 'none': return '';
    case 'upperLetter': return letter(value);
    case 'lowerLetter': return letter(value).toLowerCase();
    case 'upperRoman': return roman(value);
    case 'lowerRoman': return roman(value).toLowerCase();
    case 'decimalZero': return String(value).padStart(2, '0');
    case 'decimalEnclosedCircle':
    case 'decimalEnclosedCircleChinese': return value <= 20 ? String.fromCharCode(0x2460 + value - 1) : String(value);
    case 'chineseCounting':
    case 'chineseCountingThousand':
    case 'ideographDigital':
    case 'japaneseCounting':
    case 'taiwaneseCounting':
    case 'taiwaneseCountingThousand': return chinese(value).replace(/^一十/, '十');
    case 'chineseLegalSimplified':
    case 'ideographLegalTraditional': return legal(value);
    case 'ideographTraditional': return '甲乙丙丁戊己庚辛壬癸'[value - 1] ?? String(value);
    default: return String(value);
  }
}

const numberAt = (node: XmlNode | undefined, fallback: number) => {
  const value = Number(attr(node, 'val'));
  return Number.isInteger(value) && attr(node, 'val') !== undefined ? value : fallback;
};

function readLevel(node: XmlNode): Level {
  return {start: numberAt(child(node, 'start'), 1), format: attr(child(node, 'numFmt'), 'val') ?? 'decimal',
    text: attr(child(node, 'lvlText'), 'val') ?? '', style: attr(child(node, 'pStyle'), 'val'), plain: child(node, 'isLgl') !== undefined};
}

function readLevels(node: XmlNode): Map<number, Level> {
  const levels = new Map<number, Level>();
  for (const kid of kidsOf(node)) if (nameOf(kid) === 'lvl') levels.set(Number(attr(kid, 'ilvl')), readLevel(kid));
  return levels;
}

export function readNumbering(tree: XmlNode[]): Numbering {
  const bases = new Map<string, Map<number, Level>>();
  const links = new Map<string, string>(); // 只写了“用某个列表样式”的，转到真正写了规则的那份
  const styles = new Map<string, string>();
  for (const node of descendants(tree, 'abstractNum')) {
    const id = attr(node, 'abstractNumId') ?? '';
    bases.set(id, readLevels(node));
    const link = attr(child(node, 'numStyleLink'), 'val');
    const style = attr(child(node, 'styleLink'), 'val');
    if (link) links.set(id, link);
    if (style) styles.set(style, id);
  }
  const lists = new Map<string, List>();
  for (const node of descendants(tree, 'num')) {
    const written = attr(child(node, 'abstractNumId'), 'val') ?? '';
    const base = styles.get(links.get(written) ?? '') ?? written;
    const list: List = {levels: new Map(bases.get(base)), base, restarts: new Map()};
    for (const change of kidsOf(node).filter(kid => nameOf(kid) === 'lvlOverride')) {
      const level = Number(attr(change, 'ilvl'));
      const own = child(change, 'lvl');
      if (own) list.levels.set(level, readLevel(own));
      const start = child(change, 'startOverride');
      if (start) list.restarts.set(level, numberAt(start, 1));
    }
    lists.set(attr(node, 'numId') ?? '', list);
  }

  const counters = new Map<string, number[]>(); // 用同一份规则的几个列表接着数
  const restarted = new Set<string>();

  return {
    next(listId, wanted, style) {
      const list = lists.get(listId);
      if (!list) return '';
      const at = wanted ?? [...list.levels].find(([, item]) => style !== undefined && item.style === style)?.[0] ?? 0;
      const level = list.levels.get(at);
      if (!level) return '';
      if (level.format === 'bullet') return '•';
      const counts = counters.get(list.base) ?? [];
      counters.set(list.base, counts);
      const restart = list.restarts.get(at);
      const isRestart = restart !== undefined && !restarted.has(`${listId}/${at}`);
      if (isRestart) restarted.add(`${listId}/${at}`);
      counts[at] = isRestart ? restart : counts[at] === undefined ? level.start : counts[at] + 1;
      counts.length = at + 1; // 下级从头数
      return level.text.replace(/%([1-9])/g, (_, digit) => {
        const index = Number(digit) - 1;
        const part = list.levels.get(index);
        if (index > at) return '';
        counts[index] ??= part?.start ?? 1;
        return show(counts[index], level.plain ? 'decimal' : part?.format ?? 'decimal');
      }).trim();
    },
  };
}
