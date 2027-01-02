// 打包应用，放进 dist/：主进程、预加载、读文件进程、计算进程各一个文件，界面一个文件夹，再加上要用的资源
import {cpSync, existsSync, mkdirSync, rmSync} from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import {build} from 'vite';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const at = (...names) => path.join(root, ...names);

// electron 由 Electron 自己提供；画布是编译好的程序，打不进来，运行时从 node_modules 载入
const EXTERNAL = ['electron', '@napi-rs/canvas'];

const common = {configFile: false, root, logLevel: 'warn'};

function buildNode(entry, fileName, {format = 'es', external = EXTERNAL} = {}) {
  return build({
    ...common,
    ssr: {noExternal: true, external: EXTERNAL},
    build: {ssr: at(entry), outDir: dist, emptyOutDir: false, target: 'node24', minify: false,
      rolldownOptions: {external, output: {format, entryFileNames: fileName, codeSplitting: false}}},
  });
}

rmSync(dist, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});

// 主进程只用到取字规则的版本号，不读 PDF，所以不带 pdf.js
await buildNode('src/app/main.ts', 'main.js', {external: [...EXTERNAL, /^pdfjs-dist/]});
// 沙箱里的预加载脚本只能是 CommonJS
await buildNode('src/app/preload.ts', 'preload.cjs', {format: 'cjs'});
await buildNode('src/local/extract/child.ts', 'reader.js');
await buildNode('src/things/child.ts', 'things.js');
await build({...common, root: at('src/ui'), plugins: [react()],
  build: {outDir: path.join(dist, 'ui'), emptyOutDir: true, target: 'chrome156', modulePreload: {polyfill: false}, assetsInlineLimit: 0}});

for (const name of ['cmaps', 'standard_fonts', 'wasm']) cpSync(at('node_modules/pdfjs-dist', name), path.join(dist, 'pdf', name), {recursive: true});
// 方法正本只在仓库里有一份，打包时带上
cpSync(at('../workflow/skills'), path.join(dist, 'skills'), {recursive: true});
mkdirSync(path.join(dist, 'modules'));
if (existsSync(at('modules'))) cpSync(at('modules'), path.join(dist, 'modules'), {recursive: true});
