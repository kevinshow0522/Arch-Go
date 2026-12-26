// 给会真的启动程序的测试预先加载：打不开浏览器，也连不到任何地方
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { Socket } from 'node:net';

const refuse = () => { throw new Error('测试里不准连到外面'); };
childProcess.spawn = refuse;
Socket.prototype.connect = refuse;
syncBuiltinESMExports();
