// 纯文字文件：认出编码，每 200 行一段
import fs from 'node:fs/promises';
import {MAX_TEXT, REASONS, Unreadable} from './common.ts';
import type {FoundPage} from './common.ts';

const LINES = 200;

// 坏掉的字很少就还是这种编码，只是个别地方坏了；很多就是认错了
function tryDecode(bytes: Uint8Array, encoding: string): string | null {
  const text = new TextDecoder(encoding).decode(bytes);
  if (!text.includes('\ufffd')) return text;
  let bad = 0;
  let wide = 0; // 不是英文数字的字
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code > 0x7f) wide++;
    if (code === 0xfffd) bad++;
  }
  return bad * 20 < wide ? text : null;
}

// UTF-16 几乎什么都能“解出来”，所以要有开头的标记，或者有只在 UTF-16 里才出现的零字节
function encodingOfWide(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  const zeros = [0, 0];
  for (const [index, byte] of bytes.subarray(0, 64 * 1024).entries()) if (byte === 0) zeros[index % 2]!++;
  if (zeros[0] === zeros[1]) return null;
  return zeros[1]! > zeros[0]! ? 'utf-16le' : 'utf-16be';
}

function decode(bytes: Uint8Array): string {
  const wide = encodingOfWide(bytes);
  const text = wide ? tryDecode(bytes, wide) : tryDecode(bytes, 'utf-8') ?? tryDecode(bytes, 'gb18030');
  if (text === null || text.includes('\0')) throw new Unreadable(REASONS.wrongKind);
  return text;
}

export async function* readPlain(file: string): AsyncGenerator<FoundPage> {
  if ((await fs.stat(file)).size > MAX_TEXT * 2) throw new Unreadable(REASONS.tooBig);
  const text = decode(await fs.readFile(file));
  const lines = text.split(/\r\n|\r|\n/);
  if (lines.length > 1 && lines.at(-1) === '') lines.pop();
  for (let from = 0; from < lines.length; from += LINES) {
    const part = lines.slice(from, from + LINES);
    // 只有一段就不用写行号
    const range = lines.length > LINES ? `（${from + 1}–${from + part.length} 行）` : '';
    yield {label: `第 ${from / LINES + 1} 段${range}`, text: part.join('\n'), scanned: false};
  }
}
