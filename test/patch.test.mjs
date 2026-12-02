/**
 * 构建期注入脚本的单元测试。
 *
 * 这个脚本是整条链路里唯一「改上游文件」的地方，出错的表现是线上按钮直接消失，
 * 所以单独覆盖：插到 </head>、端口可配、幂等、没有已知锚点时明确报错。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../scripts/patch-static.mjs', import.meta.url));
const MARKER = 'omnibox-cast-loader';

async function fixture(html) {
  const dir = await mkdtemp(join(tmpdir(), 'obx-patch-'));
  const file = join(dir, 'index.html');
  await writeFile(file, html, 'utf8');
  return { dir, file };
}

function patch(file, port = '7024') {
  return spawnSync(process.execPath, [SCRIPT, file, port], { encoding: 'utf8' });
}

test('注入到 </head> 之前，并带上构建时端口', async (t) => {
  const { dir, file } = await fixture('<!doctype html><html><head><title>x</title></head><body><div id="root"></div></body></html>');
  t.after(() => rm(dir, { recursive: true, force: true }));

  const result = patch(file, '17024');
  assert.equal(result.status, 0, result.stderr);

  const html = await readFile(file, 'utf8');
  const headEnd = html.indexOf('</head>');
  const markerAt = html.indexOf(MARKER);
  assert.ok(markerAt > 0, '应该写入 marker');
  assert.ok(markerAt < headEnd, 'loader 必须位于 </head> 之前');
  assert.match(html, /"17024"/);
  assert.ok(html.includes('<div id="root"></div>'), '原有内容不能丢');
  assert.ok(html.includes('</body>'), '原有结构不能丢');

  // 原始文件留一份备份，方便排查
  assert.equal(await readFile(`${file}.orig`, 'utf8'), '<!doctype html><html><head><title>x</title></head><body><div id="root"></div></body></html>');
});

test('重复注入是幂等的，不会叠加两段 loader', async (t) => {
  const { dir, file } = await fixture('<html><head></head><body></body></html>');
  t.after(() => rm(dir, { recursive: true, force: true }));

  assert.equal(patch(file).status, 0);
  const first = await readFile(file, 'utf8');
  const second = patch(file);
  assert.equal(second.status, 0);
  assert.match(second.stdout, /已注入过/);
  assert.equal(await readFile(file, 'utf8'), first);
  assert.equal(first.split(MARKER).length - 1, 2, 'start/end 各一次，共 2 个 marker');
});

test('没有 </head> 时退化到 </body>', async (t) => {
  const { dir, file } = await fixture('<html><body><div id="root"></div></body></html>');
  t.after(() => rm(dir, { recursive: true, force: true }));

  const result = patch(file);
  assert.equal(result.status, 0, result.stderr);
  const html = await readFile(file, 'utf8');
  assert.ok(html.indexOf(MARKER) < html.indexOf('</body>'));
});

test('两个锚点都没有时明确失败，不悄悄跳过', async (t) => {
  const { dir, file } = await fixture('<html><div id="root"></div></html>');
  t.after(() => rm(dir, { recursive: true, force: true }));

  const result = patch(file);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /找不到/);
});
