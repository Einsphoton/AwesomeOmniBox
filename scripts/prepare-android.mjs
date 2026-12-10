import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const required = [
  'android/app/src/main/jniLibs/arm64-v8a/libnode.so',
  'android/app/src/main/jniLibs/armeabi-v7a/libnode.so',
  'android/app/src/main/cpp/include/node/node.h',
];

const missing = required.filter((item) => !fs.existsSync(path.join(root, item)));
if (missing.length > 0) {
  console.error('缺少 nodejs-mobile 运行时文件：');
  for (const item of missing) console.error('  -', item);
  console.error('\n先运行：bash scripts/fetch-nodejs-mobile.sh');
  process.exit(1);
}

const embed = spawnSync(process.execPath, [path.join(root, 'scripts/embed-builtin.mjs')], { stdio: 'inherit', cwd: root });
if (embed.status !== 0) process.exit(embed.status ?? 1);
const result = spawnSync(process.execPath, [path.join(root, 'scripts/build-mobile-engine.mjs')], {
  stdio: 'inherit',
  cwd: root,
});
if (result.status !== 0) process.exit(result.status ?? 1);
console.log('✓ Android 引擎资源已就绪：android/app/src/main/assets/nodejs-project/main.js');
