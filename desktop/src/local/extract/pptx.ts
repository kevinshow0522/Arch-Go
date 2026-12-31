// PPT：一张一页，按放映顺序。只读每张自己的文字，母版上的不要
import type {FoundPage} from './common.ts';
import {isOnlyThisPart, optional, REASONS, Unreadable} from './common.ts';
import {embeddedName, paragraphs, relatedText, shapeLines} from './drawing.ts';
import {attr, child, descendants, kidsOf, nameOf, relationId, textOf, withPackage} from './office.ts';
import type {Package} from './office.ts';

async function notesOf(parts: Package, part: string | undefined): Promise<string[]> {
  if (!part) return [];
  const lines = shapeLines(await parts.tree(part), type => type === 'body');
  return lines.length ? ['备注：', ...lines] : [];
}

// 批注有新旧两种存法
async function commentsOf(parts: Package, part: string): Promise<string[]> {
  const tree = await parts.tree(part);
  const lines = [...[...descendants(tree, 'text')].map(node => textOf(node).trim()), ...paragraphs(tree)].filter(Boolean);
  return lines.length ? ['批注：', ...lines] : [];
}

async function readSlide(parts: Package, part: string, missed: Set<string>): Promise<{text: string; hidden: boolean; picture: boolean}> {
  const tree = await parts.tree(part);
  const [slide] = descendants(tree, 'sld');
  if (!slide) throw new Unreadable(REASONS.broken);
  const relations = await parts.relations(part);
  const lines = shapeLines(kidsOf(slide), type => type !== 'sldNum');
  for (const item of relations) lines.push(...await relatedText(parts, item, missed));
  for (const node of descendants(tree, 'oleObj')) missed.add(embeddedName(attr(node, 'progId')));
  for (const item of relations.filter(relation => relation.type === 'comments')) {
    lines.push(...await optional(commentsOf(parts, item.target), '批注', missed) ?? []);
  }
  const notes = relations.find(item => item.type === 'notesSlide')?.target;
  lines.push(...await optional(notesOf(parts, notes), '备注', missed) ?? []);
  return {text: lines.join('\n'), hidden: ['0', 'false'].includes(attr(slide, 'show') ?? ''),
    picture: !descendants(tree, 'blip').next().done};
}

export const readPptx = (file: string, missed: Set<string>): AsyncGenerator<FoundPage> => withPackage(file, 'presentation', async function* (parts, main) {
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
    try {
      const {text, hidden, picture} = await readSlide(parts, part, missed);
      // 整张只有图的，和扫描页一样搜不到
      yield {label: hidden ? `${label}（隐藏）` : label, text, scanned: !text && picture};
    } catch (error) {
      if (!isOnlyThisPart(error)) throw error;
      yield {label, text: '', scanned: false, failed: true};
    }
  }
});
