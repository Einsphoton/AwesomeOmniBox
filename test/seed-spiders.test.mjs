/**
 * 内置爬虫注入测试：用临时 SQLite 库验证「接管已有源 + 新建缺失源 + 幂等」。
 *
 * 需要宿主机有 python3（CI 的 ubuntu-latest 自带）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SEED = join(ROOT, 'scripts', 'seed-spiders.py');
const SPIDERS = join(ROOT, 'spiders');

const SCHEMA = `
CREATE TABLE spider_source (
  id text, name text NOT NULL, type text NOT NULL, language text, time datetime,
  tags text, script_path text, remark text, is_active integer DEFAULT 1,
  is_home_nav integer DEFAULT 0, is_searchable integer DEFAULT 1,
  is_push integer DEFAULT 0, is_push_site integer DEFAULT 0, priority integer DEFAULT 0,
  PRIMARY KEY (id)
);
`;

function python(code, env = process.env) {
  return execFileSync('python3', ['-c', code], { env, encoding: 'utf8' });
}

function seed(env) {
  return execFileSync('python3', [SEED], { env, encoding: 'utf8' });
}

test('内置爬虫注入：接管已有源、补建缺失源、重复执行幂等', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'obx-seed-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const db = join(dir, 'data.sqlite');
  python(
    `import sqlite3
conn = sqlite3.connect(${JSON.stringify(db)})
conn.executescript(${JSON.stringify(SCHEMA)})
conn.execute("INSERT INTO spider_source (id,name,type,language,time,tags,script_path,remark,is_active,is_home_nav,is_searchable,is_push,is_push_site,priority) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
             ('2128107971194916864','电影人生','js','javascript','2026-12-02 20:44:13','[]','2128107971194916864/index.js','',1,0,1,0,0,0))
conn.commit(); conn.close()`,
  );

  const env = {
    ...process.env,
    DATABASE_TYPE: 'sqlite',
    CAST_SEED_SPIDERS: '1',
    OMNIBOX_DATA: dir,
    CAST_SPIDERS: SPIDERS,
    CAST_SEED_WAIT: '3',
  };

  const first = seed(env);
  assert.match(first, /接管已有源 id=2128107971194916864/);
  assert.match(first, /新建内置源 id=cast_dytt/);

  const rows = JSON.parse(
    python(
      `import sqlite3, json
conn = sqlite3.connect(${JSON.stringify(db)})
print(json.dumps(conn.execute("select id,name,script_path,is_home_nav,is_searchable from spider_source order by name").fetchall()))
conn.close()`,
      env,
    ),
  );
  assert.equal(rows.length, 2);
  const byName = Object.fromEntries(rows.map((r) => [r[1], r]));
  assert.equal(byName['电影人生'][0], '2128107971194916864');
  assert.equal(byName['电影人生'][2], '2128107971194916864/index.js');
  assert.equal(byName['电影人生'][3], 1);
  assert.equal(byName['电影天堂'][0], 'cast_dytt');

  const content = await readFile(join(dir, 'spiders', '2128107971194916864', 'index.js'), 'utf8');
  assert.match(content, /@name 电影人生/);
  assert.match(content, /@version 2\.0\.0/);
  assert.match(content, /attack_key/);

  const second = seed(env);
  assert.match(second, /unchanged/);
  const count = Number(
    python(`import sqlite3;print(sqlite3.connect(${JSON.stringify(db)}).execute('select count(*) from spider_source').fetchone()[0])`, env),
  );
  assert.equal(count, 2);
});

test('自定义爬虫：放进 data/cast-spiders 就能自动注入，同名覆盖内置', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'obx-seed-custom-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const db = join(dir, 'data.sqlite');
  python(
    `import sqlite3
conn = sqlite3.connect(${JSON.stringify(db)})
conn.executescript(${JSON.stringify(SCHEMA)})
conn.commit(); conn.close()`,
  );

  // 用户自己的脚本：myspider + 覆盖内置 dytt
  const { mkdir, writeFile } = await import('node:fs/promises');
  await mkdir(join(dir, 'cast-spiders', 'myspider'), { recursive: true });
  await writeFile(join(dir, 'cast-spiders', 'myspider', 'index.js'), '// @name 我的源\nexport default {};\n');
  await mkdir(join(dir, 'cast-spiders', 'dytt'), { recursive: true });
  await writeFile(join(dir, 'cast-spiders', 'dytt', 'index.js'), '// @name 电影天堂\n// 自定义覆盖版\n');
  await writeFile(
    join(dir, 'cast-spiders', 'manifest.json'),
    JSON.stringify([{ name: '我的自定义源', slug: 'myspider', home_nav: 1 }]),
  );

  const env = {
    ...process.env,
    DATABASE_TYPE: 'sqlite',
    CAST_SEED_SPIDERS: '1',
    OMNIBOX_DATA: dir,
    CAST_SPIDERS: SPIDERS,
    CAST_SEED_WAIT: '3',
  };

  const out = seed(env);
  assert.match(out, /自定义/);
  assert.match(out, /完成：3 个源（内置 1，自定义 2）/);

  const rows = JSON.parse(
    python(
      `import sqlite3, json
conn = sqlite3.connect(${JSON.stringify(db)})
print(json.dumps(conn.execute("select id,name,script_path,is_home_nav from spider_source order by id").fetchall()))
conn.close()`,
      env,
    ),
  );
  const byId = Object.fromEntries(rows.map((r) => [r[0], r]));
  assert.equal(byId.cast_myspider[1], '我的自定义源');
  assert.equal(byId.cast_myspider[2], 'cast_myspider/index.js');
  assert.equal(byId.cast_myspider[3], 1);

  const override = await readFile(join(dir, 'spiders', 'cast_dytt', 'index.js'), 'utf8');
  assert.match(override, /自定义覆盖版/);
});
