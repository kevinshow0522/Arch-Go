// 上标和公式写成一行，不能让 10⁴ 变成 104
import {attr, child, kidsOf, nameOf} from './office.ts';
import type {XmlNode} from './office.ts';

// 一截字比旁边高、比旁边低，或者是一个式子
export type Shift = '' | '上' | '下' | '式子';

// Word 和 Excel 都这样叫
export const shiftNamed = (name: string | undefined): Shift => (name === 'superscript' ? '上' : name === 'subscript' ? '下' : '');

// 两截字之间要补什么，高低不同的数字才不会连成另一个数。last 是前一截的高低，一样就是同一个数的后半截。
// 只管数字挨着数字的，m² 这种照旧写成 m2
export function between(before: string, text: string, shift: Shift, last: Shift): string {
  if (!/\d$/.test(before)) return '';
  if (shift === '式子') return /^\d/.test(text) ? ' ' : '';
  if (shift === last) return '';
  if (!shift) return /^\d/.test(text) ? ' ' : '';
  return /^(\d|[-−+](\d|$))/.test(text) ? (shift === '上' ? '^' : '_') : '';
}

const group = (text: string) => (/^[\p{L}\d.]*$/u.test(text) ? text : `(${text})`);

// 不是公式里的东西就返回 null，由外面按普通内容读
export function mathText(node: XmlNode, read: (nodes: XmlNode[]) => string): string | null {
  const part = (name: string) => read(kidsOf(child(node, name) ?? {}));
  const props = (name: string, key: string) => attr(child(child(node, name), key), 'val');
  const lowered = () => part('e') + between(part('e'), part('sub'), '下', '') + part('sub');
  switch (nameOf(node)) {
    case 'f': return child(node, 'num') ? `${group(part('num'))}/${group(part('den'))}` : null;
    case 'sSup': return `${part('e')}^${group(part('sup'))}`;
    case 'sSub': return lowered();
    case 'sSubSup': return `${lowered()}^${group(part('sup'))}`;
    case 'rad': return child(node, 'e') ? `√${part('deg') && `[${part('deg')}]`}(${part('e')})` : null;
    case 'd': {
      const inside = kidsOf(node).filter(kid => nameOf(kid) === 'e').map(kid => read(kidsOf(kid)));
      return inside.length ? (props('dPr', 'begChr') ?? '(') + inside.join(props('dPr', 'sepChr') ?? '|') + (props('dPr', 'endChr') ?? ')') : null;
    }
    case 'nary': return `${props('naryPr', 'chr') ?? '∫'}${part('sub') && `_(${part('sub')})`}${part('sup') && `^(${part('sup')})`}${part('e')}`;
    default: return null;
  }
}

// 把一个式子接在后面：3 后面跟 ½ 是 3 1/2，不是 31/2
export const addMath = (before: string, math: string, node: XmlNode, last: Shift): string =>
  before + between(before, math, nameOf(node) === 'f' ? '式子' : last, last) + math;
