// 图片：一页，没有文字
import fs from 'node:fs/promises';
import {REASONS, Unreadable} from './common.ts';
import type {FoundPage} from './common.ts';

export type Picture = {png: Uint8Array; width: number; height: number};

const isPicture = (head: string) => head.startsWith('\x89PNG') || head.startsWith('\xff\xd8\xff')
  || (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP');

async function checkKind(file: string): Promise<void> {
  const handle = await fs.open(file);
  try {
    const {bytesRead, buffer} = await handle.read(Buffer.alloc(12), 0, 12, 0);
    if (!bytesRead) throw new Unreadable(REASONS.empty);
    if (!isPicture(buffer.toString('latin1'))) throw new Unreadable(REASONS.wrongKind);
  } finally {
    await handle.close();
  }
}

export async function* readImage(file: string): AsyncGenerator<FoundPage> {
  await checkKind(file);
  yield {label: '第 1 页', text: '', scanned: true};
}

export async function renderImage(file: string, page: number, maxSide: number): Promise<Picture> {
  if (page !== 1) throw new Unreadable(REASONS.noPage);
  await checkKind(file);
  const {createCanvas, loadImage} = await import('@napi-rs/canvas');
  const image = await loadImage(await fs.readFile(file)); // 手机照片该转的方向，这里已经转好
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
  const width = Math.max(1, Math.floor(image.width * scale));
  const height = Math.max(1, Math.floor(image.height * scale));
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, width, height);
  return {png: new Uint8Array(await canvas.encode('png')), width, height};
}
