#!/usr/bin/env node
/**
 * Android 云端发布入口。
 *
 * 本机不再打包 APK：提交并推送 main 后，运行 `pnpm release`（或
 * `node scripts/release-android.mjs`），由它触发 GitHub Actions：
 *   .github/workflows/build-android-apk.yml
 *
 * workflow 会完成：
 *   · 还原 GitHub Secrets 里的签名密钥
 *   · 构建 Web 产物 + Capacitor sync
 *   · Gradle assembleRelease
 *   · 创建/更新 GitHub Release，上传 APK 与 android-latest.json
 *
 * 发布前必须：
 *   1. package.json / android/app/build.gradle 的版本号一致（versionCode 递增）
 *   2. docs/release-notes/v<version>.md 已写好
 *   3. 工作区干净，且已经 push 到 main（workflow 从 main checkout）
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = String(pkg.version ?? '').trim();
const tag = `v${version}`;

const run = (cmd, args, options = {}) => {
  console.log(`\n> ${cmd} ${args.join(' ')}`);
  const result = spawnSync(cmd, args, {
    stdio: 'inherit',
    cwd: ROOT,
    ...options,
  });
  if (result.status !== 0) {
    throw new Error(`${cmd} exited with code ${result.status}`);
  }
};

const capture = (cmd, args) =>
  execFileSync(cmd, args, {
    cwd: ROOT,
    encoding: 'utf8',
  }).trim();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  if (!version) throw new Error('package.json 缺少 version');

  const notesPath = path.join(ROOT, 'docs', 'release-notes', `v${version}.md`);
  if (!existsSync(notesPath)) {
    throw new Error(`缺少发布说明：docs/release-notes/v${version}.md`);
  }

  const branch = capture('git', ['branch', '--show-current']);
  if (branch !== 'main') {
    throw new Error(`发布必须从 main 分支触发，当前是 ${branch || '(detached)'}`);
  }

  const dirty = capture('git', ['status', '--porcelain']);
  if (dirty) {
    throw new Error(`工作区有未提交改动，先提交并 push 再发布：\n${dirty}`);
  }

  console.log(`=== HppMusic Android Release ${tag} ===`);
  console.log('APK 将由 GitHub Actions 云端构建并上传到 Release。\n');

  if (dryRun) {
    console.log('[dry-run] 版本、分支、发布说明与工作区检查通过，未触发 workflow。');
    return;
  }

  run('gh', [
    'workflow',
    'run',
    'build-android-apk.yml',
    '--ref',
    'main',
    '-f',
    `release_tag=${tag}`,
  ]);

  // 刚 trigger 时 run 记录可能还没出现在列表里，短暂重试
  let runInfo = null;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    await sleep(2000);
    try {
      const list = JSON.parse(
        capture('gh', [
          'run',
          'list',
          '--workflow',
          'build-android-apk.yml',
          '--limit',
          '1',
          '--json',
          'databaseId,status,conclusion,url',
        ]) || '[]',
      );
      if (list[0]?.databaseId) {
        runInfo = list[0];
        break;
      }
    } catch {
      // 继续重试
    }
  }

  if (!runInfo) {
    console.warn(`\n未自动找到本次运行，请到 Actions 页面确认：`);
    console.warn(`https://github.com/xhaoh94/HppMusic/actions/workflows/build-android-apk.yml`);
    return;
  }

  console.log(`\nWorkflow run: ${runInfo.url}`);
  run('gh', ['run', 'watch', String(runInfo.databaseId), '--exit-status', '--interval', '15']);

  const release = JSON.parse(
    capture('gh', ['release', 'view', tag, '--json', 'assets,url']),
  );
  const names = (release.assets ?? []).map((asset) => asset.name);
  const expected = [`HppMusic-${tag}.apk`, 'android-latest.json'];
  let missing = false;
  console.log('\nRelease assets:');
  for (const name of expected) {
    const ok = names.includes(name);
    console.log(`  ${ok ? '✓' : '✗'} ${name}`);
    if (!ok) missing = true;
  }
  if (missing) {
    throw new Error('Release 资产不完整，请检查 workflow 日志');
  }

  console.log(`\n=== Release ${tag} published: ${release.url} ===`);
}

main().catch((error) => {
  console.error('\nFATAL:', error instanceof Error ? error.message : error);
  process.exit(1);
});