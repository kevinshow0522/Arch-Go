// Reproduce the self-contained demo without installing packages or fetching assets.
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {Script} from 'node:vm';
const local = name => new URL(name, import.meta.url);
const source = name => readFileSync(local('src/' + name), 'utf8');
const styles = ['style', 'panels', 'navigation', 'workspace', 'object-style'];
const scripts = [
  'core', 'views', 'panels', 'edit', 'events', 'submit', 'products', 'feature-view',
  'workspace-icons', 'desk', 'conversation', 'actions', 'navigation', 'objects',
  'operation', 'interactive', 'object-events'
];
const images = {};
for (const id of ['A', 'B']) {
  images[id] = 'data:image/svg+xml;base64,' + readFileSync(local('assets/' + id + '.svg')).toString('base64');
}
const blank = '<svg viewBox="0 0 450 200" stroke="#998574" opacity=".35" fill="none">'+
  Array.from({length:12},(_,i)=>'<path d="M30 '+(60+i*7)+'l170 -56 210 56-170 62z"/>').join('')+'</svg>';
const code = 'const {chapters,packs}=' + source('catalog.json') +
  ';\nconst images=' + JSON.stringify(images) + ';\nconst blankArt=' + JSON.stringify(blank) +
  ';\n' + scripts.map(s => source(s + '.js')).join('\n');
const html = source('base.html')
  .replace('/*STYLE*/', () => styles.map(s => source(s + '.css')).join(''))
  .replace('/*APP*/', () => code);
new Script(html.split('<script>')[1].split('</script>')[0], {filename:'ki-project.js'});
const target = local('index.html');
if (process.argv.includes('--check')) {
  if (html !== readFileSync(target, 'utf8')) throw new Error('Source and index.html differ. Run node build.mjs.');
  console.log('OK: the bundled HTML is reproducible.');
} else {
  writeFileSync(target, html);
  console.log('Built ' + fileURLToPath(target));
}
