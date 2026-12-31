// 纯文字文件：认出编码，每 200 行一段
import fs from 'node:fs/promises';
import {MAX_TEXT, REASONS, Unreadable} from './common.ts';
import type {FoundPage} from './common.ts';

const LINES = 200;

// 坏掉的字很少就还是这种编码，只是个别地方坏了；很多就是认错了。
// 文字里也不该有控制字符，除了换行、制表这几个
function tryDecode(bytes: Uint8Array, encoding: string): string | null {
  const text = new TextDecoder(encoding).decode(bytes);
  let bad = 0;
  let wide = 0; // 不是英文数字的字
  let control = 0;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code > 0x7f) wide++;
    if (code === 0xfffd) bad++;
    if (code < 0x20 && (code < 0x09 || code > 0x0d) && code !== 0x1a && code !== 0x1b) control++;
  }
  return (bad === 0 || bad * 20 < wide) && control * 100 <= text.length ? text : null;
}

// UTF-16 几乎什么都能“解出来”，所以还要看解出来的是不是常用的字
function tryUtf16(bytes: Uint8Array, encoding: string): string | null {
  const text = tryDecode(bytes, encoding);
  const usual = text?.match(/[\t\r\n -~\u2010-\u2026\u3000-\u301f\u4e00-\u9fff\uff01-\uff5e]/g)?.length ?? 0;
  return text && usual * 10 > text.length * 9 ? text : null;
}

// 英文、数字和换行在 UTF-16 里各带一个零字节，都在同一边。只夹着几个零字节的，是别的编码里混进来的
function encodingOfWide(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  const start = bytes.subarray(0, 64 * 1024);
  let even = 0;
  let odd = 0;
  for (let index = 0; index < start.length; index++) if (start[index] === 0) index % 2 ? odd++ : even++;
  if ((even + odd) * 10 <= start.length || Math.min(even, odd) * 20 > even + odd) return null;
  return odd > even ? 'utf-16le' : 'utf-16be';
}

function decode(bytes: Uint8Array): string {
  const wide = encodingOfWide(bytes);
  const solid = wide || !bytes.includes(0) ? bytes : bytes.filter(byte => byte !== 0);
  const text = wide ? tryDecode(bytes, wide) : tryDecode(solid, 'utf-8') ?? tryDecode(solid, 'gb18030')
    ?? tryUtf16(bytes, 'utf-16le') ?? tryUtf16(bytes, 'utf-16be');
  if (text === null) throw new Unreadable(REASONS.wrongKind);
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
