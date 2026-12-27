import {createHash} from 'node:crypto';
import type {Json} from './errors.ts';

// 键排好序的 JSON，内容相同就得到同样的文字
function canonical(value: Json): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
}

export function digest(value: Json): string {
  return createHash('sha256').update(canonical(value)).digest('hex');
}
