// Excel 里存的是数字和格式代码，这里把数字写成表里看到的样子。常见的都认；少见的（分数之类）按普通数字写

type Token = {kind: 'text' | 'digit' | 'date' | 'elapsed' | 'percent' | 'exponent' | 'general' | 'fraction'; text: string};
type Section = {tokens: Token[]; test: ((value: number) => boolean) | null; chinese: boolean; longDate: boolean};
export type Show = (value: number) => string;

// 没写在文件里的内置格式。27 以后的是中文版 Excel 的日期
const YMD = 'yyyy"年"m"月"d"日"';
const YM = 'yyyy"年"m"月"';
const MD = 'm"月"d"日"';
const HM = 'h"时"mm"分"';
const HMS = 'h"时"mm"分"ss"秒"';
const BUILT_IN: Record<number, string> = {
  1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 5: '"¥"#,##0;"¥"-#,##0', 6: '"¥"#,##0;"¥"-#,##0', 7: '"¥"#,##0.00;"¥"-#,##0.00',
  8: '"¥"#,##0.00;"¥"-#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 14: 'yyyy/m/d', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy',
  18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'yyyy/m/d h:mm', 27: YM, 28: MD, 29: MD, 30: 'm/d/yy',
  31: YMD, 32: HM, 33: HMS, 34: `上午/下午${HM}`, 35: `上午/下午${HMS}`, 36: YM, 37: '#,##0;-#,##0', 38: '#,##0;-#,##0',
  39: '#,##0.00;-#,##0.00', 40: '#,##0.00;-#,##0.00', 41: '#,##0;-#,##0;"-"', 42: '"¥"#,##0;"¥"-#,##0;"¥-"', 43: '#,##0.00;-#,##0.00;"-"',
  44: '"¥"#,##0.00;"¥"-#,##0.00;"¥-"', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 48: '##0.0E+0', 50: YM, 51: MD, 52: YM, 53: MD,
  54: MD, 55: `上午/下午${HM}`, 56: `上午/下午${HMS}`, 57: YM, 58: MD,
};
export const builtInFormat = (id: number): string => BUILT_IN[id] ?? 'General';

const PIECE = /"([^"]*)"|\\(.)|[_*](.)|\[([^\]]*)\]|(General|G\/通用格式)|(AM\/PM|A\/P|上午\/下午)|(E[+-])|(y+|m+|d+|h+|s+|a{3,}|e)|([0#?.,])|(%)|(\/)|(;)|(.)/giu;

function readBracket(section: Section, text: string): void {
  const condition = /^(<=|>=|<>|=|<|>)(-?[\d.]+)$/.exec(text);
  if (condition) {
    const limit = Number(condition[2]);
    const tests: Record<string, (value: number) => boolean> = {'<': v => v < limit, '>': v => v > limit, '=': v => v === limit,
      '<=': v => v <= limit, '>=': v => v >= limit, '<>': v => v !== limit};
    section.test = tests[condition[1]!]!;
  } else if (text.startsWith('$')) {
    // [$¥-804]：前面是货币符号，后面是地区
    const [symbol, locale = ''] = text.slice(1).split('-');
    if (symbol) section.tokens.push({kind: 'text', text: symbol});
    if (/804$/.test(locale)) section.chinese = true;
    if (/^F800$/i.test(locale)) section.longDate = true;
  } else if (/^(h+|m+|s+)$/i.test(text)) {
    section.tokens.push({kind: 'elapsed', text: text.toLowerCase()});
  }
}

function readSections(code: string): Section[] {
  const blank = (): Section => ({tokens: [], test: null, chinese: false, longDate: false});
  const sections = [blank()];
  for (const [whole, quoted, escaped, padding, bracket, general, noon, exponent, date, digit, percent, slash, end, other] of code.matchAll(PIECE)) {
    const section = sections.at(-1)!;
    const add = (kind: Token['kind'], text: string) => { section.tokens.push({kind, text}); };
    if (end) sections.push(blank());
    else if (bracket !== undefined) readBracket(section, bracket);
    else if (padding !== undefined) continue; // 只是留空或填满格子
    else if (general) add('general', '');
    else if (noon) add('date', noon.toLowerCase());
    else if (exponent) add('exponent', whole);
    else if (date) add('date', date.toLowerCase());
    else if (digit) add('digit', digit);
    else if (percent) add('percent', '%');
    else if (slash) add('fraction', '/');
    else add('text', quoted ?? escaped ?? other ?? '');
  }
  return sections;
}

// ── 数字 ────────────────────────────────────────────

// 格子里最多显示 11 个字，存的 0.30000000000000004 看到的是 0.3。只舍小数，整数部分一位不少
function general(value: number): string {
  if (Number.isInteger(value)) return String(value);
  const whole = String(Math.trunc(Math.abs(value))).length;
  return String(Number(Math.abs(value) < 1 ? value.toPrecision(10) : value.toFixed(Math.max(0, 10 - whole))));
}

// 四舍五入到几位小数，返回整数部分和小数部分的数字。按十进制算，1.005 才会进成 1.01
function roundTo(value: number, places: number): [whole: string, fraction: string] {
  const [digits, power = '0'] = String(Number(value.toPrecision(15))).split('e');
  const scaled = Math.round(Number(`${digits}e${Number(power) + places}`));
  const text = scaled.toLocaleString('en-US', {useGrouping: false, maximumFractionDigits: 0}).padStart(places + 1, '0');
  return [text.slice(0, text.length - places), text.slice(text.length - places)];
}

// 把数字从右往左填进占位符。中间夹着的字（000-0000）留在原位
function fillWhole(tokens: Token[], digits: string, grouped: boolean): string {
  let left = digits === '0' ? '' : digits;
  let out = '';
  let count = 0;
  const put = (digit: string) => {
    if (grouped && count > 0 && count % 3 === 0) out = `,${out}`;
    out = digit + out;
    count++;
  };
  const first = tokens.findIndex(token => token.kind === 'digit' && token.text !== ',');
  for (let index = tokens.length - 1; index >= 0; index--) {
    const {kind, text} = tokens[index]!;
    if (kind !== 'digit') out = text + out;
    else if (text !== ',') {
      if (left) put(left.at(-1)!);
      else if (text === '0') put('0');
      left = left.slice(0, -1);
    }
    if (index === first) for (; left; left = left.slice(0, -1)) put(left.at(-1)!);
  }
  return out;
}

function fillFraction(tokens: Token[], digits: string): string {
  let out = '';
  let used = 0;
  let needed = 0; // 到哪里为止必须写出来，后面多余的 0 不写
  for (const {kind, text} of tokens) {
    if (kind !== 'digit') {
      out += text;
      needed = out.length;
    } else if (text !== ',') {
      const digit = digits[used++] ?? '0';
      out += digit;
      if (text === '0' || digit !== '0') needed = out.length;
    }
  }
  return out.slice(0, needed);
}

function showNumber(tokens: Token[], value: number): string {
  if (tokens.some(token => token.kind === 'fraction') || tokens.some(token => token.kind === 'general')) {
    return tokens.some(token => token.kind === 'general')
      ? tokens.map(token => (token.kind === 'general' ? general(value) : token.text)).join('')
      : general(value);
  }
  const isPlace = (token: Token) => token.kind === 'digit' && /[0#?]/.test(token.text);
  if (!tokens.some(isPlace)) return tokens.map(token => (token.kind === 'digit' ? '' : token.text)).join('');
  const point = tokens.findIndex(token => token.kind === 'digit' && token.text === '.');
  const whole = point < 0 ? tokens : tokens.slice(0, point);
  const fraction = point < 0 ? [] : tokens.slice(point + 1);
  const exponent = fraction.findIndex(token => token.kind === 'exponent');
  const places = (exponent < 0 ? fraction : fraction.slice(0, exponent)).filter(isPlace).length;

  if (tokens.some(token => token.kind === 'exponent')) {
    const [digits, power] = value.toExponential(places).split('e');
    return `${digits}E${power![0]}${power!.slice(1).padStart(2, '0')}`;
  }
  // 逗号在数字中间是千分位，在最后一个数字后面是缩小一千倍
  const lastPlace = tokens.findLastIndex(isPlace);
  const lastWhole = whole.findLastIndex(isPlace);
  const isComma = (token: Token) => token.kind === 'digit' && token.text === ',';
  const grouped = whole.some((token, index) => isComma(token) && index < lastWhole);
  const thousands = tokens.filter((token, index) => isComma(token) && (index > lastPlace || (index > lastWhole && index < whole.length))).length;
  const percents = tokens.filter(token => token.kind === 'percent').length;
  const [wholeDigits, fractionDigits] = roundTo(value * 100 ** percents / 1000 ** thousands, places);
  const tail = fillFraction(fraction, fractionDigits);
  return fillWhole(whole, wholeDigits, grouped) + (/^\d/.test(tail) ? '.' : '') + tail;
}

// ── 日期 ────────────────────────────────────────────

const DAY = 86_400;
const LAST_DAY = 2_958_465; // 9999 年最后一天
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAYS_ZH = '日一二三四五六';

type Moment = {year: number; month: number; day: number; weekday: number; seconds: number; total: number};

function momentOf(value: number, date1904: boolean, places: number): Moment {
  const total = Number((value * DAY).toFixed(places));
  const days = Math.floor(total / DAY) + (date1904 ? 1462 : 0);
  // Excel 当 1900 年有 2 月 29 日（第 60 天），之前的日子都差一天
  const date = new Date(Date.UTC(1899, 11, days < 60 ? 31 : 30) + days * DAY * 1000);
  const moment = {year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), weekday: date.getUTCDay(),
    seconds: total - Math.floor(total / DAY) * DAY, total};
  return days === 60 ? {...moment, month: 2, day: 29} : moment;
}

function datePart(text: string, moment: Moment, isMinute: boolean, half: boolean, chinese: boolean): string {
  const pad = (value: number) => String(value).padStart(Math.min(text.length, 2), '0');
  const hour = Math.floor(moment.seconds / 3600);
  switch (text[0]) {
    case 'y': return text.length > 2 ? String(moment.year) : String(moment.year % 100).padStart(2, '0');
    case 'e': return String(moment.year);
    case 'm':
      if (isMinute) return pad(Math.floor(moment.seconds / 60) % 60);
      if (text.length < 3) return pad(moment.month);
      if (chinese) return `${moment.month}月`;
      return text.length === 3 ? MONTHS[moment.month - 1]!.slice(0, 3) : text.length === 5 ? MONTHS[moment.month - 1]![0]! : MONTHS[moment.month - 1]!;
    case 'd':
      if (text.length < 3) return pad(moment.day);
      if (chinese) return `${text.length === 3 ? '周' : '星期'}${WEEKDAYS_ZH[moment.weekday]}`;
      return text.length === 3 ? WEEKDAYS[moment.weekday]!.slice(0, 3) : WEEKDAYS[moment.weekday]!;
    case 'h': return pad(half ? hour % 12 || 12 : hour);
    case 's': return pad(Math.floor(moment.seconds) % 60);
    case '上': return hour < 12 ? '上午' : '下午';
    default:
      if (text === 'am/pm') return hour < 12 ? 'AM' : 'PM';
      if (text === 'a/p') return hour < 12 ? 'A' : 'P';
      return `${text.length === 3 ? '' : '星期'}${WEEKDAYS_ZH[moment.weekday]}`;
  }
}

function showDate(section: Section, value: number, date1904: boolean): string {
  if (section.longDate) return showDate(readSections(YMD)[0]!, value, date1904);
  const {tokens} = section;
  const marks = tokens.filter(token => token.kind === 'date' || token.kind === 'elapsed');
  const half = marks.some(token => /^(am|a\/|上)/.test(token.text));
  // 秒后面的 .0 是零点几秒
  const point = tokens.findIndex((token, index) => token.text === '.' && token.kind === 'digit' && tokens[index + 1]?.text === '0');
  const places = point < 0 ? 0 : tokens.slice(point + 1).findIndex(token => token.text !== '0');
  // 显示到秒才进位到秒；只显示到分或日的，23:59:59.99 还是当天。留三位是因为 8:00 可能存成 7:59:59.99999999
  const showsSeconds = marks.some(token => token.text[0] === 's');
  const moment = momentOf(value, date1904, point >= 0 ? (places < 0 ? tokens.length - point - 1 : places) : showsSeconds ? 0 : 3);
  let out = '';
  for (const [index, token] of tokens.entries()) {
    if (token.kind === 'elapsed') {
      const unit = {h: 3600, m: 60, s: 1}[token.text[0] as 'h' | 'm' | 's'];
      out += String(Math.floor(moment.total / unit)).padStart(token.text.length, '0');
    } else if (token.kind === 'date') {
      const at = marks.indexOf(token);
      // m 挨着时或秒就是分钟
      const isMinute = token.text.length < 3 && (marks[at - 1]?.text[0] === 'h' || marks[at + 1]?.text[0] === 's');
      out += datePart(token.text, moment, isMinute, half, section.chinese);
    } else if (token.kind === 'digit' && token.text === '0' && point >= 0 && index > point) {
      const digit = index - point;
      out += Math.floor(Number(((moment.seconds % 1) * 10 ** digit).toFixed(3))) % 10;
    } else {
      out += token.text;
    }
  }
  return out;
}

// ── 选哪一段 ────────────────────────────────────────

// 格式代码最多四段：正数、负数、零、文字；也可以自己写条件
export function numberFormat(code: string, date1904: boolean): Show {
  const sections = readSections(code).filter((section, index) => index < 3 && !section.tokens.some(token => token.text === '@'));
  if (!sections.length) return general;
  const conditional = sections.some(section => section.test);
  const choose = (value: number): number => {
    if (conditional) {
      const at = sections.findIndex((section, index) => (section.test ? section.test(value) : index === sections.length - 1 || value > 0));
      return at < 0 ? sections.length - 1 : at;
    }
    if (value < 0 && sections.length > 1) return 1;
    return value === 0 && sections.length > 2 ? 2 : 0;
  };
  return value => {
    const at = choose(value);
    const section = sections[at]!;
    if (section.longDate || section.tokens.some(token => token.kind === 'date' || token.kind === 'elapsed')) {
      const onlyElapsed = !section.tokens.some(token => /^[ymde]/.test(token.text) && token.kind === 'date');
      const outside = value + (date1904 ? 1462 : 0) > LAST_DAY && !onlyElapsed;
      return value < 0 || outside ? general(value) : showDate(section, value, date1904);
    }
    if (!section.tokens.length) return code === '' ? general(value) : '';
    const shown = showNumber(section.tokens, Math.abs(value));
    const signed = value < 0 && (at !== 1 || conditional) && /[1-9]/.test(shown);
    return signed ? `-${shown}` : shown;
  };
}
