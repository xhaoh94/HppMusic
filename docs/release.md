# HppMusic 发布手册

> **APK 一律由 GitHub Actions 云端构建并上传**，本机不再打包或上传 APK。
> 一键发布：`pnpm release`（等价于 `node scripts/release-android.mjs`）。

## 0. 快速发布

```powershell
# 1. 改版本号
#    package.json 的 version
#    android/app/build.gradle 的 versionName（与 package.json 一致）
#    android/app/build.gradle 的 versionCode（每次 +1）

# 2. 写发布说明（必须基于本次实际改动）
#    docs/release-notes/v<version>.md

# 3. 提交并推送 main
git add -A
git commit -m "release: v<version>"
git push origin main

# 4. 触发云端构建并等待发布完成
pnpm release
```

`pnpm release` 会：

1. 校验版本号、发布说明、当前分支和工作区是否干净；
2. 触发 `.github/workflows/build-android-apk.yml`；
3. 等待 workflow 结束；
4. 验收 Release 里是否同时有 APK 和 `android-latest.json`。

只做检查、不触发构建：

```powershell
node scripts/release-android.mjs --dry-run
```

## 1. 云端构建做什么

`.github/workflows/build-android-apk.yml`：

- 从 `main` checkout 源码；
- 安装 pnpm 依赖、JDK 21；
- 从 GitHub Secrets 还原签名密钥，写入 `android/local.properties`；
- `pnpm build`：生成 KuGou API 打包产物、类型检查、vite 构建、CSS/启动顺序检查；
- `pnpm exec cap sync android`；
- `bash ./gradlew assembleRelease`；
- 用 `apksigner` 校验签名，生成 `android-latest.json`；
- 创建/更新 `v<version>` Release，上传：
  - `HppMusic-v<version>.apk`
  - `android-latest.json`

## 2. GitHub Secrets（一次性配置）

仓库 → **Settings → Secrets and variables → Actions** 添加四个 Secret：

| Secret | 值 |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | 历史发布所用 debug keystore 的 base64 |
| `ANDROID_KEYSTORE_PASSWORD` | `android` |
| `ANDROID_KEY_ALIAS` | `androiddebugkey` |
| `ANDROID_KEY_PASSWORD` | `android` |

生成 base64 并直接写入 Secret（PowerShell）：

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\.android\debug.keystore")) |
  gh secret set ANDROID_KEYSTORE_BASE64 -R xhaoh94/HppMusic

gh secret set ANDROID_KEYSTORE_PASSWORD -R xhaoh94/HppMusic --body android
gh secret set ANDROID_KEY_ALIAS -R xhaoh94/HppMusic --body androiddebugkey
gh secret set ANDROID_KEY_PASSWORD -R xhaoh94/HppMusic --body android
```

> ⚠️ v0.1.0 ~ v0.1.6 的公开 APK 都是用**这台机器上的 Android debug keystore** 签名的。
> CI 必须还原同一份 keystore，否则老用户无法覆盖升级。后续如果要换成正式发布密钥，
> 需要单独设计迁移方案（例如让用户卸载重装，或用签名轮换），不能直接换。

## 3. 手动补发

workflow 只保留 `workflow_dispatch`，由脚本显式触发，避免和 Release 事件双跑。

```powershell
gh workflow run build-android-apk.yml --ref main -f release_tag=v0.1.7
gh run list --workflow=build-android-apk.yml --limit 3
gh run watch <run-id> --exit-status
```

如果只是某个资产上传失败，优先重跑 workflow；不要让本机重新打包上传。

## 4. 发布后验收

```powershell
gh release view v0.1.7 --json assets -q '.assets[].name'
gh release view v0.1.7 --json url -q .url
```

应至少包含：

- `HppMusic-v0.1.7.apk`
- `android-latest.json`

签名指纹应与上一版一致：

```powershell
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
& "$env:LOCALAPPDATA\Android\Sdk\build-tools\36.1.0\apksigner.bat" verify --print-certs HppMusic-v0.1.7.apk
```

历史版本的证书 SHA-256：

```text
14ADF2FB1D74EE2265DAD219B5DFE2FD4C5E936CD9341F101826C5F9416E9CAA
```

## 5. 常见问题

### `Resource not accessible by personal access token`

当前 `GH_TOKEN` 是 fine-grained PAT，缺 **Actions: Read and write** 权限：

- 到 GitHub → Settings → Developer settings → Fine-grained tokens → 对应 token；
- Repository access 包含 `xhaoh94/HppMusic`；
- Permissions → Repository permissions → **Actions: Read and write**。

或者用有 `repo` / `workflow` scope 的 classic token 执行 secrets 配置和 workflow 触发。

### workflow 失败在签名步骤

检查四个 Secrets 是否存在、名字是否正确、`ANDROID_KEY_ALIAS` 是否为 `androiddebugkey`。

### `versionName != package.json version`

版本号必须两处一致；`versionCode` 必须比上一版大，否则 Android 不允许覆盖安装。