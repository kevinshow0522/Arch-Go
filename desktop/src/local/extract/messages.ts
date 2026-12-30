// 主进程和读文件进程之间的消息。都是普通数据，能原样复制过去
import type {Extraction, Page, Picture} from './index.ts';

export type Request =
  | {type: 'setup'; pdfData: string | null}
  | {type: 'extract'; id: number; path: string; name: string}
  | {type: 'render'; id: number; path: string; name: string; page: number; maxSide: number};

export type Answer =
  | {type: 'ready'}
  | {type: 'pages'; id: number; pages: Page[]}
  | {type: 'extracted'; id: number; result: Omit<Extraction, 'pages'>}
  | {type: 'rendered'; id: number; picture: Picture}
  | {type: 'failed'; id: number; message: string};
