/**
 * 打包「原生 OmniBox 投屏补丁」。
 *
 *   node scripts/build-patch.mjs
 *
 * 产出：
 *   dist/omnibox-cast-patch-<version>/
 *   dist/omnibox-cast-patch-<version>.tar.gz
 *
 * 补丁目录挂进官方镜像即可，不需要构建新镜像。
 */
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('../', import.meta.url);
const OUT = fileURLToPath(new URL('dist/', ROOT));

const pkg = JSON.parse(await readFile(new URL('package.json', ROOT), 'utf8'));
const version = String(pkg.version || '0.0.0');

// 和 Dockerfile 保持同一个上游版本
const dockerfile = await readFile(new URL('Dockerfile', ROOT), 'utf8');
const baseImage =
  /ARG\s+BASE_IMAGE=(\S+)/.exec(dockerfile)?.[1] || 'lampon/omnibox:v3.2.1-beta.1';

const name = `omnibox-cast-patch-${version}`;
const dir = `${OUT}${name}`;

await rm(OUT, { recursive: true, force: true });
await mkdir(dir, { recursive: true });

await cp(new URL('src/', ROOT), `${dir}/src`, { recursive: true });
await cp(new URL('web/', ROOT), `${dir}/web`, { recursive: true });
await cp(new URL('package.json', ROOT), `${dir}/package.json`);
await cp(new URL('scripts/patch/boot.mjs', ROOT), `${dir}/boot.mjs`);
await cp(new URL('scripts/patch/README.md', ROOT), `${dir}/README.md`);
await cp(new URL('spiders/', ROOT), `${dir}/spiders`, { recursive: true });
await mkdir(`${dir}/scripts`, { recursive: true });
await cp(new URL('scripts/seed-spiders.py', ROOT), `${dir}/scripts/seed-spiders.py`);

const compose = `# 给已经装好的原生 OmniBox 加投屏：挂载本目录 + 改 entrypoint
# 数据目录、镜像版本换成你自己的即可
services:
  omnibox:
    image: ${baseImage}
    container_name: omnibox
    restart: unless-stopped
    ports:
      - "7023:7023"   # OmniBox 网页
      - "7024:7024"   # 投屏服务（电视要能访问）
    volumes:
      - ./data:/app/data
      - ./omnibox-cast-patch-${version}:/opt/cast-patch:ro
    entrypoint: ["node", "/opt/cast-patch/boot.mjs"]
    environment:
      TZ: Asia/Shanghai
      CAST_PREFER_DIRECT: "1"
      CAST_AUTO_FALLBACK: "1"
`;
await writeFile(`${dir}/docker-compose.yml`, compose, 'utf8');

execFileSync('tar', ['-czf', `${name}.tar.gz`, name], { cwd: OUT });

const tarPath = `${OUT}${name}.tar.gz`;
const buf = await readFile(tarPath);
const sha256 = createHash('sha256').update(buf).digest('hex');

// 稳定文件名，供 install.sh / docker-compose.oneclick.yml 直接下载
const stableDir = fileURLToPath(new URL('patch/', ROOT));
await mkdir(stableDir, { recursive: true });
await writeFile(`${stableDir}omnibox-cast-patch.tar.gz`, buf);
await writeFile(`${stableDir}omnibox-cast-patch.tar.gz.sha256`, `${sha256}  omnibox-cast-patch.tar.gz\n`);

const { size } = await import('node:fs/promises').then((fs) => fs.stat(tarPath));
console.log(`✅ 补丁包：${tarPath}（${(Number(size) / 1024).toFixed(0)} KB）`);
console.log(`   稳定副本：patch/omnibox-cast-patch.tar.gz  sha256=${sha256.slice(0, 16)}…`);
console.log(`   解压后挂载：-v /你的路径/${name}:/opt/cast-patch:ro`);
console.log(`   entrypoint：["node", "/opt/cast-patch/boot.mjs"]`);
console.log(`   上游镜像：${baseImage}`);
