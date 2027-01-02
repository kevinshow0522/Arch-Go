// 一件假的事：一行一个数，每个数翻一倍。写“约 12”的要问算不算数
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {ApiError} from '../../../src/core/errors.ts';
import type {Files, Thing} from '../../../src/things/thing.ts';

type Setup = {约数: '算' | '不算'};
type Found = {count: number; about: number};

const places = (files: Files) => files.数!.map(file => file.path).join('、');
type Trouble = Record<string, (files: Files) => unknown>;
// 文件里写着这些词，就照着出事：上面的认的时候就出，下面的算的时候才出
const ON_LOOK: Trouble = {
  慢: () => sleep(60_000),
  看不懂: () => { throw new ApiError('invalid', '第 1 行看不懂，请改好再放进来。'); },
};
const ON_RUN: Trouble = {
  卡住: () => { for (;;); },
  没了: () => process.exit(1),
  报错: files => { throw Object.assign(new Error(`打不开 ${places(files)}`), {code: 'EIO'}); },
  报错带位置: files => { throw new ApiError('invalid', `打不开 ${places(files)}。`); },
  带位置: files => places(files),
  带位置大写: files => places(files).toUpperCase(),
  带位置换斜杠: files => places(files).replace(/[\\/]/g, slash => slash === '/' ? '\\' : '/'),
  带旁边的位置: files => path.join(files.数![0]!.path, '..', '..', '工作文件', '草稿.txt'),
};

async function read(files: Files, trouble: Trouble) {
  const lines = (await Promise.all(files.数!.map(async file =>
    (await readFile(file.path, 'utf8')).split('\n').filter(Boolean).map(line => ({line, file}))))).flat();
  const place = await trouble[lines[0]?.line ?? '']?.(files);
  const numbers = lines.map(({line, file}) => ({value: Number(line.replace('约', '')), about: line.startsWith('约'), file}));
  return {place, numbers};
}

export const double: Thing<Setup, Found> = {
  module_id: 'k-double',
  engine: {name: '翻一倍', version: '1'},
  slots: [
    {id: '数', title: '要翻倍的数', hint: '一行一个数的文字文件', extensions: ['.txt'], required: true},
    {id: '备注', title: '备注', hint: '没有也行', extensions: ['.txt', '.md'], required: false},
  ],
  about: ask => ask === '约数' ? ['数'] : undefined,
  async look(files) {
    const {numbers} = await read(files, ON_LOOK);
    const about = numbers.filter(item => item.about).length;
    return {found: {count: numbers.length, about}, asks: about ? [{id: '约数', question: '写着“约”的算不算？', why: `有 ${about} 个数写着“约”。`,
      options: [{value: '算', label: '照算'}, {value: '不算', label: '跳过', hint: '结果里不列'}], suggested: '算'}] : []};
  },
  async run(files, {约数}) {
    const {place, numbers} = await read(files, ON_RUN);
    const used = numbers.filter(item => !item.about || 约数 === '算');
    const total = used.reduce((sum, item) => sum + item.value * 2, 0);
    return {
      headline: `${used.length} 个数，翻倍后一共 ${total}`,
      result: {title: '翻一倍', narrative: '', facts: [], assumptions: ['每个数乘 2'], questions: numbers.length > used.length ? ['写着“约”的没有算'] : [], actions: [],
        data: {tables: {结果: {columns: ['原来', '翻倍'], rows: used.map(({value, file}) =>
          ({cells: {原来: value, 翻倍: value * 2}, source: {material_id: file.material_id, page: null, grade: 'A' as const}}))}}}},
      view: {bars: used.map(item => item.value * 2), ...place ? {place: String(place)} : {}},
    };
  },
  sheets: ({result}) => [{name: '结果', columns: [{title: '原来', width: 12, kind: '数字'}, {title: '翻倍', width: 12, kind: '数字'}],
    rows: result.data!.tables.结果!.rows.map(({cells}) => [cells.原来!, cells.翻倍!])}],
};
