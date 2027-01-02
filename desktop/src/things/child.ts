// 单独的计算进程，由 local/calculator.ts 启动，不要在别处引用
import {THINGS} from './index.ts';
import {serve} from './serve.ts';

serve(THINGS);
