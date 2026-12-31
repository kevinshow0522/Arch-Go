// Word、Excel、PowerPoint 新格式共用的：一个 zip，里面是 XML。只解要用的几个文件，边解边数大小
import fs from 'node:fs/promises';
import type {FileHandle} from 'node:fs/promises';
import {posix} from 'node:path';
import {XMLParser} from 'fast-xml-parser';
import {Inflate} from 'fflate';
import {MAX_UNZIPPED, REASONS, Unreadable} from './common.ts';

const CHUNK = 64 * 1024;
const MAX_DIRECTORY = 64 * 2 ** 20;
const MAX_ELEMENT = 64 * 2 ** 20; // 一次放进内存的一块 XML，按字数算
const BATCH = 64 * 1024;

type Entry = {offset: number; packed: number; size: number; method: number; locked: boolean};
export type Relation = {id: string; type: string; target: string};
export type Package = {
  has(part: string): boolean;
  // 依次给出这个文件里最外层的这些元素，不把整个文件放进内存
  elements(part: string, names: string[]): AsyncGenerator<XmlNode>;
  // 整个读进来，只用在小文件上。没有这个文件时是空的
  tree(part: string): Promise<XmlNode[]>;
  relations(part: string): Promise<Relation[]>;
};

// ── zip ─────────────────────────────────────────────

async function readAt(handle: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const {bytesRead} = await handle.read(buffer, 0, length, position);
  if (bytesRead < length) throw new Unreadable(REASONS.broken);
  return buffer;
}

// 旧格式和加了密码的新格式都是另一种容器，加了密码的里面有这个名字
async function isEncrypted(handle: FileHandle): Promise<boolean> {
  const mark = Buffer.from('EncryptedPackage', 'utf16le');
  let tail = Buffer.alloc(0);
  for await (const chunk of handle.createReadStream({start: 0, autoClose: false})) {
    const block = Buffer.concat([tail, chunk]);
    if (block.includes(mark)) return true;
    tail = block.subarray(-mark.length);
  }
  return false;
}

async function checkKind(handle: FileHandle, size: number): Promise<void> {
  if (size === 0) throw new Unreadable(REASONS.empty);
  const head = await readAt(handle, 0, Math.min(8, size));
  if (head.toString('hex') === 'd0cf11e0a1b11ae1' && await isEncrypted(handle)) throw new Unreadable(REASONS.locked);
  if (head.toString('latin1', 0, 2) !== 'PK') throw new Unreadable(REASONS.wrongKind);
}

const partKey = (name: string) => name.replaceAll('\\', '/').replace(/^\/+/, '').toLowerCase();

// 目录在 zip 的末尾
async function readDirectory(handle: FileHandle, fileSize: number): Promise<Map<string, Entry>> {
  const tailSize = Math.min(fileSize, 22 + 0xffff);
  const tail = await readAt(handle, fileSize - tailSize, tailSize);
  const end = tail.lastIndexOf('PK\x05\x06', undefined, 'latin1');
  if (end < 0 || end + 22 > tail.length) throw new Unreadable(REASONS.cut);
  let size = tail.readUInt32LE(end + 12);
  let start = tail.readUInt32LE(end + 16);
  if (start === 0xffffffff || size === 0xffffffff) {
    // 很大的 zip 另有一份目录位置
    const locator = tail.lastIndexOf('PK\x06\x07', end, 'latin1');
    if (locator < 0) throw new Unreadable(REASONS.broken);
    const wide = await readAt(handle, Number(tail.readBigUInt64LE(locator + 8)), 56);
    size = Number(wide.readBigUInt64LE(40));
    start = Number(wide.readBigUInt64LE(48));
  }
  if (size > MAX_DIRECTORY) throw new Unreadable(REASONS.tooBig);
  const directory = await readAt(handle, start, size);
  const entries = new Map<string, Entry>();
  for (let at = 0; at + 46 <= size;) {
    if (directory.toString('latin1', at, at + 4) !== 'PK\x01\x02') throw new Unreadable(REASONS.broken);
    const nameEnd = at + 46 + directory.readUInt16LE(at + 28);
    const extraEnd = nameEnd + directory.readUInt16LE(at + 30);
    const entry = {locked: (directory.readUInt16LE(at + 8) & 1) === 1, method: directory.readUInt16LE(at + 10),
      packed: directory.readUInt32LE(at + 20), size: directory.readUInt32LE(at + 24), offset: directory.readUInt32LE(at + 42)};
    readWideSizes(entry, directory.subarray(nameEnd, extraEnd));
    entries.set(partKey(directory.toString('utf8', at + 46, nameEnd)), entry);
    at = extraEnd + directory.readUInt16LE(at + 32);
  }
  return entries;
}

// 超过 4 GB 的数写在附加栏里，只写装不下的那几个
function readWideSizes(entry: Entry, extra: Buffer): void {
  for (let at = 0; at + 4 <= extra.length; at += 4 + extra.readUInt16LE(at + 2)) {
    if (extra.readUInt16LE(at) !== 1) continue;
    let value = at + 4;
    for (const key of ['size', 'packed', 'offset'] as const) {
      if (entry[key] !== 0xffffffff || value + 8 > extra.length) continue;
      entry[key] = Number(extra.readBigUInt64LE(value));
      value += 8;
    }
    return;
  }
}

type Budget = {left: number};

async function* unpack(handle: FileHandle, entry: Entry, budget: Budget): AsyncGenerator<Uint8Array> {
  if (entry.locked) throw new Unreadable(REASONS.locked);
  if (entry.method !== 0 && entry.method !== 8) throw new Unreadable(REASONS.broken);
  if (entry.size > budget.left) throw new Unreadable(REASONS.tooBig);
  const header = await readAt(handle, entry.offset, 30);
  let at = entry.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
  const end = at + entry.packed;
  let ready: Uint8Array[] = [];
  const inflate = entry.method === 8 ? new Inflate(data => { ready.push(data); }) : null;
  while (at < end) {
    const packed = await readAt(handle, at, Math.min(CHUNK, end - at));
    at += packed.length;
    if (inflate) inflate.push(packed, at === end);
    else ready.push(packed);
    for (const data of ready) {
      // 文件自己报的大小不能信，按真解出来的算
      budget.left -= data.length;
      if (budget.left < 0) throw new Unreadable(REASONS.tooBig);
      yield data;
    }
    ready = [];
  }
}

async function* decode(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  let decoder: TextDecoder | undefined;
  for await (const chunk of chunks) {
    if (!chunk.length) continue;
    decoder ??= new TextDecoder(chunk[0] === 0xff ? 'utf-16le' : chunk[0] === 0xfe ? 'utf-16be' : 'utf-8');
    yield decoder.decode(chunk, {stream: true});
  }
  if (decoder) yield decoder.decode();
}

// ── XML ─────────────────────────────────────────────

// 解析器给的样子：{'w:p': 子节点, ':@': 属性}，文字是 {'#text': …}
export type XmlNode = {[key: string]: XmlNode[] | string | Record<string, string>};

// 实体自己换，只认标准的五个和字符编号；文件里自带的实体不展开
const parser = new XMLParser({preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '', parseTagValue: false,
  trimValues: false, processEntities: false, ignoreDeclaration: true, ignorePiTags: true, jPath: false, maxNestedTags: 500});
const ENTITIES: Record<string, string> = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"};

function decodeEntities(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([\w.-]+));/gi, (_, hex, decimal, name) => {
    if (name) return Object.hasOwn(ENTITIES, name) ? ENTITIES[name]! : '';
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

// CDATA 里的字都是原样的，换成普通写法；注释去掉
const plainXml = (xml: string): string => xml.replace(/<!--[^]*?-->|<!\[CDATA\[([^]*?)\]\]>/g,
  (_, text: string | undefined) => (text ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'));

// 解析器不管有没有写完，断在半截的要自己认出来：最外层的元素得有结尾
function isWhole(xml: string): boolean {
  const root = /<([\w.:-]+)(?:\s[^>]*?)?(\/?)>/.exec(xml);
  return root !== null && (root[2] === '/' || xml.includes(`</${root[1]}`));
}

const localName = (name: string) => name.slice(name.indexOf(':') + 1);

// 不带前缀的名字；文字是 #text
export function nameOf(node: XmlNode): string {
  for (const key in node) if (key !== ':@') return localName(key);
  return '';
}

export function kidsOf(node: XmlNode): XmlNode[] {
  for (const key in node) if (key !== ':@') return key === '#text' ? [] : node[key] as XmlNode[];
  return [];
}

export function textOf(node: XmlNode): string {
  let text = '';
  for (const kid of kidsOf(node)) if ('#text' in kid) text += kid['#text'];
  return decodeEntities(text);
}

export function attr(node: XmlNode | undefined, name: string): string | undefined {
  const attrs = node?.[':@'] as Record<string, string> | undefined;
  if (!attrs) return undefined;
  const key = name in attrs ? name : Object.keys(attrs).find(item => localName(item) === name);
  return key === undefined ? undefined : decodeEntities(attrs[key]!);
}

// r:id 这种，和同一个元素上的 id 是两回事
export function relationId(node: XmlNode): string | undefined {
  const attrs = node[':@'] as Record<string, string> | undefined;
  const key = Object.keys(attrs ?? {}).find(item => /:id$/.test(item));
  return key && attrs![key];
}

export const child = (node: XmlNode | undefined, name: string): XmlNode | undefined =>
  node && kidsOf(node).find(kid => nameOf(kid) === name);

export function* descendants(nodes: XmlNode[], name: string): Generator<XmlNode> {
  for (const node of nodes) {
    if (nameOf(node) === name) yield node;
    else yield* descendants(kidsOf(node), name);
  }
}

// Word 和 PPT 会把同一样东西存两遍，新的一份和给旧版本看的一份，只用一份
export function chooseAlternative(node: XmlNode, isUseful: (nodes: XmlNode[]) => boolean): XmlNode[] {
  const versions = kidsOf(node).filter(kid => ['Choice', 'Fallback'].includes(nameOf(kid))).map(kidsOf);
  return versions.find(isUseful) ?? versions[0] ?? [];
}

// 从一段段文字里切出最外层的这些元素，攒够一批解析一次。注释和 CDATA 里像标签的字不算
async function* outermost(chunks: AsyncIterable<string>, names: string[]): AsyncGenerator<XmlNode> {
  const tag = new RegExp(`(<!--)|(<!\\[CDATA\\[)|<(/?)(?:[\\w.-]+:)?(?:${names.join('|')})(?=[\\s/>])[^>]*?(/?)>`, 'g');
  let ready: string[] = [];
  let size = 0;
  let depth = 0;
  let rest = '';
  let until: string | null = null; // 正在注释或 CDATA 里，等它的结尾
  const keep = (piece: string) => {
    ready.push(piece);
    size += piece.length;
    if (size > MAX_ELEMENT) throw new Unreadable(REASONS.tooBig);
  };
  const parse = (): XmlNode[] => {
    const xml = ready.join('');
    ready = [];
    size = 0;
    return parser.parse(plainXml(xml));
  };
  for await (const chunk of chunks) {
    const text = rest + chunk;
    let from = 0; // 正在读的元素从哪里开始
    let done = 0;
    // 跳到注释或 CDATA 的后面，这一块里没有结尾就返回 false
    const skip = (): boolean => {
      const end = text.indexOf(until!, done);
      if (end < 0) return false;
      done = end + until!.length;
      until = null;
      return true;
    };
    while (until === null || skip()) {
      tag.lastIndex = done;
      const match = tag.exec(text);
      if (!match) break;
      done = tag.lastIndex;
      const [whole, comment, cdata, closing, selfClosing] = match;
      if (comment || cdata) {
        until = comment ? '-->' : ']]>';
      } else if (selfClosing) {
        if (depth === 0) keep(whole);
      } else if (!closing) {
        if (depth++ === 0) from = match.index;
      } else if (depth === 0) {
        throw new Unreadable(REASONS.broken);
      } else if (--depth === 0) {
        keep(text.slice(from, done));
        if (size >= BATCH) yield* parse();
      }
    }
    // 末尾可能是半个标签、半个结尾，留给下一块
    const last = text.lastIndexOf('<');
    const cut = until !== null ? Math.max(done, text.length - 2) : last >= done && !text.includes('>', last) ? last : text.length;
    if (depth > 0) keep(text.slice(from, cut));
    rest = text.slice(cut);
    if (rest.length > MAX_ELEMENT) throw new Unreadable(REASONS.tooBig);
  }
  if (depth > 0) throw new Unreadable(REASONS.broken);
  if (size) yield* parse();
}

// ── 打开 ────────────────────────────────────────────

function openParts(handle: FileHandle, entries: Map<string, Entry>): Package {
  const budget: Budget = {left: MAX_UNZIPPED};
  async function* text(part: string): AsyncGenerator<string> {
    const entry = entries.get(partKey(part));
    if (entry) yield* decode(unpack(handle, entry, budget));
  }
  async function tree(part: string): Promise<XmlNode[]> {
    const pieces: string[] = [];
    let size = 0;
    for await (const piece of text(part)) {
      size += piece.length;
      if (size > MAX_ELEMENT) throw new Unreadable(REASONS.tooBig);
      pieces.push(piece);
    }
    const xml = plainXml(pieces.join(''));
    if (xml && !isWhole(xml)) throw new Unreadable(REASONS.broken);
    return parser.parse(xml);
  }
  return {
    has: part => entries.has(partKey(part)),
    elements: (part, names) => outermost(text(part), names),
    tree,
    async relations(part) {
      const {dir, base} = posix.parse(part);
      const found: Relation[] = [];
      for (const node of descendants(await tree(posix.join(dir, '_rels', `${base}.rels`)), 'Relationship')) {
        const target = attr(node, 'Target') ?? '';
        if (attr(node, 'TargetMode') === 'External' || !target) continue;
        found.push({id: attr(node, 'Id') ?? '', type: attr(node, 'Type')?.split('/').at(-1) ?? '',
          target: target.startsWith('/') ? target.slice(1) : posix.join(dir, target)});
      }
      return found;
    },
  };
}

// 主文件在哪里由包里的关系说了算。kind 是主文件最外层元素的名字，用来认出改过后缀的
export async function* withPackage<T>(file: string, kind: 'document' | 'presentation' | 'workbook',
  read: (parts: Package, main: string) => AsyncGenerator<T>): AsyncGenerator<T> {
  const handle = await fs.open(file);
  try {
    const {size} = await handle.stat();
    await checkKind(handle, size);
    const entries = await readDirectory(handle, size);
    const parts = openParts(handle, entries);
    const main = (await parts.relations('')).find(item => item.type === 'officeDocument')?.target;
    if (!main || !parts.has(main)) throw new Unreadable(REASONS.wrongKind);
    // 只看开头一小块，另记大小，不占后面的
    for await (const head of decode(unpack(handle, entries.get(partKey(main))!, {left: MAX_UNZIPPED}))) {
      if (!new RegExp(`<(?:[\\w.-]+:)?${kind}[\\s>]`).test(head)) throw new Unreadable(REASONS.wrongKind);
      break;
    }
    yield* read(parts, main);
  } finally {
    await handle.close();
  }
}
