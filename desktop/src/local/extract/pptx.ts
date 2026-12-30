// PPT：一张一页，按放映顺序。只读每张自己的文字，母版上的不要
import type {FoundPage} from './common.ts';
import {REASONS, Unreadable} from './common.ts';
import {attr, child, chooseAlternative, descendants, kidsOf, nameOf, relationId, textOf, withPackage} from './office.ts';
import type {Package, XmlNode} from './office.ts';

function paragraphText(node: XmlNode): string {
  let text = '';
  for (const kid of kidsOf(node)) {
    const name = nameOf(kid);
    if (name === 'br') text += '\n';
    else if (name === 'tab') text += '\t';
    else if (name === 't') text += textOf(kid);
    else if (name !== 'pPr' && name !== 'rPr') text += paragraphText(kid);
  }
  return text;
}

const paragraphs = (nodes: XmlNode[]) => [...descendants(nodes, 'p')].map(node => paragraphText(node).trim()).filter(Boolean);

function tableLines(table: XmlNode): string[] {
  return [...descendants(kidsOf(table), 'tr')].map(row => [...descendants(kidsOf(row), 'tc')]
    .map(cell => paragraphs(kidsOf(cell)).join(' ').replace(/[\n\t]/g, ' ')).join('\t').trimEnd()).filter(Boolean);
}

const placeholder = (shape: XmlNode) => {
  const [found] = descendants(kidsOf(shape).filter(kid => nameOf(kid).startsWith('nv')), 'ph');
  return found && (attr(found, 'type') ?? 'body');
};

// 形状一个个往下读，组合里的也读
function shapeLines(nodes: XmlNode[], wanted: (type: string | undefined) => boolean): string[] {
  return nodes.flatMap(node => {
    const name = nameOf(node);
    if (name === 'AlternateContent') return shapeLines(chooseAlternative(node, kids => shapeLines(kids, wanted).length > 0), wanted);
    if (name === 'tbl') return tableLines(node);
    if (name === 'sp') return wanted(placeholder(node)) ? paragraphs(kidsOf(node)) : [];
    return shapeLines(kidsOf(node), wanted);
  });
}

async function notesOf(parts: Package, part: string | undefined): Promise<string[]> {
  if (!part) return [];
  const lines = shapeLines(await parts.tree(part), type => type === 'body');
  return lines.length ? ['备注：', ...lines] : [];
}

async function readSlide(parts: Package, part: string): Promise<{text: string; hidden: boolean; picture: boolean}> {
  const tree = await parts.tree(part);
  const [slide] = descendants(tree, 'sld');
  if (!slide) throw new Unreadable(REASONS.broken);
  const relations = await parts.relations(part);
  const lines = shapeLines(kidsOf(slide), type => type !== 'sldNum');
  // SmartArt 的文字单独存
  for (const item of relations.filter(relation => relation.type === 'diagramData')) {
    lines.push(...paragraphs([...descendants(await parts.tree(item.target), 'pt')]));
  }
  lines.push(...await notesOf(parts, relations.find(item => item.type === 'notesSlide')?.target));
  return {text: lines.join('\n'), hidden: ['0', 'false'].includes(attr(slide, 'show') ?? ''),
    picture: !descendants(tree, 'blip').next().done};
}

export const readPptx = (file: string): AsyncGenerator<FoundPage> => withPackage(file, 'presentation', async function* (parts, main) {
  const targets = new Map((await parts.relations(main)).map(item => [item.id, item.target]));
  const [deck] = descendants(await parts.tree(main), 'presentation');
  const order = kidsOf(child(deck, 'sldIdLst') ?? {}).filter(node => nameOf(node) === 'sldId');
  let count = 0;
  for (const item of order) {
    const part = targets.get(relationId(item) ?? '');
    const label = `第 ${++count} 张`;
    if (!part || !parts.has(part)) {
      yield {label, text: '', scanned: false, failed: true};
      continue;
    }
    const {text, hidden, picture} = await readSlide(parts, part);
    // 整张只有图的，和扫描页一样搜不到
    yield {label: hidden ? `${label}（隐藏）` : label, text, scanned: !text && picture};
  }
});
