// 上标和公式写成一行，不能让 10⁴ 变成 104
import {attr, child, kidsOf, nameOf} from './office.ts';
import type {XmlNode} from './office.ts';

// 数字后面跟着上标的数字，中间加 ^；m² 这种照旧写成 m2。前一截也是上标时，是同一个幂的后半截
export function addRaised(before: string, raised: string, isContinued: boolean): string {
  return before + (!isContinued && /\d$/.test(before) && /^(\d|[-−+](\d|$))/.test(raised) ? '^' : '') + raised;
}

const group = (text: string) => (/^[\p{L}\d.]*$/u.test(text) ? text : `(${text})`);

// 不是公式里的东西就返回 null，由外面按普通内容读
export function mathText(node: XmlNode, read: (nodes: XmlNode[]) => string): string | null {
  const part = (name: string) => read(kidsOf(child(node, name) ?? {}));
  const props = (name: string, key: string) => attr(child(child(node, name), key), 'val');
  switch (nameOf(node)) {
    case 'f': return child(node, 'num') ? `${group(part('num'))}/${group(part('den'))}` : null;
    case 'sSup': return `${part('e')}^${group(part('sup'))}`;
    case 'sSubSup': return `${part('e')}${part('sub')}^${group(part('sup'))}`;
    case 'rad': return child(node, 'e') ? `√${part('deg') && `[${part('deg')}]`}(${part('e')})` : null;
    case 'd': {
      const inside = kidsOf(node).filter(kid => nameOf(kid) === 'e').map(kid => read(kidsOf(kid)));
      return inside.length ? (props('dPr', 'begChr') ?? '(') + inside.join(props('dPr', 'sepChr') ?? '|') + (props('dPr', 'endChr') ?? ')') : null;
    }
    case 'nary': return `${props('naryPr', 'chr') ?? '∫'}${part('sub') && `_(${part('sub')})`}${part('sup') && `^(${part('sup')})`}${part('e')}`;
    default: return null;
  }
}
