// 各种文件共用的：一页是什么样、最多读多少、读不了时怎么说

export type Page = {n: number; label: string; text: string; scanned: boolean}; // label 如“第 3 页”“工作表 指标”
export type Unit = '页' | '张' | '工作表' | '段';
export type Extraction = {state: '已读' | '扫描件' | '未读' | '读不了';
  unit: Unit | null; pages: Page[]; reason: string | null;
  retry?: true}; // 读得太久、读的进程没了：文件不一定坏，再读一次可能就好

// 各种格式的读法交出来的一页。failed 是这一页读不出来，别的页还能读；unsure 是有的数字可能连错了
export type FoundPage = {label: string; text: string; scanned: boolean; failed?: boolean; unsure?: boolean};

export const MAX_PAGES = 3000;
export const MAX_TEXT = 100_000_000; // 一份文件取出的文字，按字数算
export const MAX_UNZIPPED = 500 * 2 ** 20; // 一份 Office 文件里要用的部分，解压后的字节数

// 读不了，message 就是给人看的原因
export class Unreadable extends Error {}

export const REASONS = {
  broken: '文件坏了，读不出来',
  cut: '文件不完整，请重新下载或复制一份',
  empty: '文件是空的',
  locked: '有密码，请去掉密码后再导入',
  wrongKind: '里面的内容不是这种文件，可能改过后缀名',
  tooBig: '内容太大，请拆成几份再导入',
  tooLong: '内容太多，请拆成几份再导入',
  noPage: '没有这一页',
  gone: '打不开，文件可能被移走了，或者正被别的程序占着',
};

// 系统读文件时报的错：不在了、没权限、硬盘拔了
export const isFileError = (error: unknown): boolean =>
  error instanceof Error && 'syscall' in error && 'errno' in error;

// 只是这一处坏了，别处还能接着读。文件打不开、内容太大之类的，整份都读不下去
export const isOnlyThisPart = (error: unknown): boolean =>
  !isFileError(error) && !(error instanceof Unreadable && error.message !== REASONS.broken);

// 附带的东西坏了，不影响正文
export async function optional<T>(read: Promise<T>, name: string, missed: Set<string>): Promise<T | null> {
  try {
    return await read;
  } catch (error) {
    if (!isOnlyThisPart(error)) throw error;
    missed.add(name);
    return null;
  }
}
