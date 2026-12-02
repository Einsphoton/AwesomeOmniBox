/**
 * 内置爬虫脚本的静态检查：语法、元数据、以及局域网扫描的私有网段判定。
 * 不访问外网，CI 里可以稳定跑。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lanPrefixFromBase, isPrivateIPv4 } from '../src/dlna/scan.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SCRIPTS = [
  ['电影人生', 'spiders/dyrsok/index.js', /@version 2\.0\.0/],
  ['电影天堂', 'spiders/dytt/index.js', /@version 1\.0\.6/],
];

for (const [name, rel, version] of SCRIPTS) {
  test(`内置脚本「${name}」语法与元数据`, () => {
    const file = `${ROOT}${rel}`;
    const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);

    const text = readFileSync(file, 'utf8');
    assert.match(text, new RegExp(`@name ${name}`));
    assert.match(text, version);
    assert.match(text, /module\.exports/);
    assert.match(text, /runner\.run/);
  });
}

test('局域网扫描只接受私有 IPv4 网段', () => {
  assert.equal(lanPrefixFromBase('http://192.168.31.205:7024'), '192.168.31');
  assert.equal(lanPrefixFromBase('http://10.0.0.5:7024'), '10.0.0');
  assert.equal(lanPrefixFromBase('http://172.16.8.9:7024'), '172.16.8');
  assert.equal(lanPrefixFromBase('http://172.32.0.1:7024'), '');
  assert.equal(lanPrefixFromBase('http://127.0.0.1:7024'), '');
  assert.equal(lanPrefixFromBase('http://example.com:7024'), '');

  assert.equal(isPrivateIPv4('192.168.1.1'), true);
  assert.equal(isPrivateIPv4('10.1.2.3'), true);
  assert.equal(isPrivateIPv4('172.31.255.255'), true);
  assert.equal(isPrivateIPv4('172.32.0.1'), false);
  assert.equal(isPrivateIPv4('8.8.8.8'), false);
});
