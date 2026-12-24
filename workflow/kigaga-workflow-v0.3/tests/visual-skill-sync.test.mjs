import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const source = fileURLToPath(new URL('../../../', import.meta.url));
const sync = fileURLToPath(new URL('../scripts/sync-skills.mjs', import.meta.url));
const available = existsSync(join(source, 'architecture-analysis-diagrams/SKILL.md')) &&
  existsSync(join(source, 'workflow/skills/ki-web-graphics/SKILL.md'));

test('完整仓库同步复用审美与三维入口，保留独立 UI 工具，重复运行零改动',
  {skip: available ? false : '需要完整 Arch-Go 仓库'}, t => {
    const dir = mkdtempSync(join(tmpdir(), 'arch-go-visual-'));
    t.after(() => rmSync(dir, {recursive: true, force: true}));
    const dest = join(dir, 'skills');
    const ui = join(dest, 'impeccable');
    mkdirSync(ui, {recursive: true});
    writeFileSync(join(ui, 'SKILL.md'), 'local-only');
    const run = () => JSON.parse(execFileSync(process.execPath, [
      sync, '--source', source, '--local-source', join(source, 'workflow/skills'),
      '--dest', dest, '--mirror', join(dir, 'mirror'), '--backup', join(dir, 'backup'), '--apply',
    ], {encoding: 'utf8'}));
    assert.ok(run().changed_files > 0);
    const read = p => readFileSync(join(dest, p), 'utf8');
    assert.equal(read('impeccable/SKILL.md'), 'local-only');
    for (const p of ['ui-ux-pro-max', 'frontend-design', 'presentation-expression'])
      assert.equal(existsSync(join(dest, p)), false);
    for (const p of ['ki-archmain','concept-scheme','architecture-analysis-diagrams',
                     'urban-design-analysis','presentation-layout'])
      assert.equal(read(p+'/SKILL.md').split('../ki-aesthetics/SKILL.md').length, 2);
    assert.match(read('ki-aesthetics/SKILL.md'), /ki-web-graphics\/SKILL.md/);
    assert.ok(read('ki-web-graphics/assets/three-188.min.js').length > 0);
    assert.ok(read('presentation-layout/kit/scripts/build.py').includes('--svg'));
    const catalog = JSON.parse(read('ki-archmain/references/framework-catalog.json'));
    assert.equal(catalog.source_sha256, createHash('sha256').update(read('ki-archmain/SKILL.md')).digest('hex'));
    assert.equal(run().changed_files, 0);
  });
