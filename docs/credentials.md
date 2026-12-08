# 发布凭证与续期教程

本项目发版涉及两个凭证。GitHub Actions 的构建本身使用每次运行自动生成的 `GITHUB_TOKEN`，不依赖下面两个凭证；它们只在「推送代码」和「同步到 Gitee」时使用。

| 凭证 | 用途 | 保存位置 |
| --- | --- | --- |
| GitHub PAT（classic） | 本机命令行 `git push` 到 GitHub | macOS Keychain（`git credential-osxkeychain`） |
| Gitee 私人令牌 | ① GitHub Actions 的 `gitee-sync` 任务<br>② 本机 `git push` 到 Gitee | ① 仓库 Secret `GITEE_TOKEN`<br>② macOS Keychain |

> 两个令牌都设置了有效期，具体到期时间以 GitHub / Gitee 设置页显示为准。

## 过期后会发生什么

| 场景 | 现象 |
| --- | --- |
| GitHub PAT 过期 | 本机 `git push origin main` 报 `Authentication failed` / 403；GitHub 网页、已有 Release 和下载都不受影响；打 tag 触发的 Actions 构建照常工作 |
| Gitee 令牌过期 | GitHub Actions 的 `gitee-sync` 任务失败（`git push` 401，或 Gitee API 返回 `401 Unauthorized`）；本机 `git push gitee` 认证失败；Gitee 上已有发行版和安装包不受影响 |

> 结论：凭证过期只会阻断「推送/同步」，不会影响已经发布的内容，也不会影响下次构建本身（构建用的 `GITHUB_TOKEN` 是每次运行临时生成的）。

## 续期 GitHub PAT

1. 打开 GitHub → 头像 → **Settings → Developer settings → Personal access tokens → Tokens (classic)**，新建 token：
   - Note：`photo_group push`（可自行修改）
   - Expiration：按需选择（30 天 / 90 天 / 自定义）
   - Scopes：勾选 **`public_repo`** 和 **`workflow`**（推送 `.github/workflows/` 文件必须有 `workflow`）
2. 生成后复制 token（只显示一次）。
3. 在本机更新 Keychain（把 `<你的GitHub用户名>` 和 `<新Token>` 替换为实际值，注意不要有多余空格）：

```sh
printf 'protocol=https\nhost=github.com\nusername=<你的GitHub用户名>\npassword=<新Token>\n\n' | git credential-osxkeychain store
```

4. 验证（在仓库目录执行，dry-run 只验证认证，不真正推送）：

```sh
git push --dry-run origin main
```

5. 旧 token 如已泄露或不再使用，在 GitHub 的 Tokens 设置页删除。

## 续期 Gitee 私人令牌

### 方式一：延长现有令牌有效期（不换 token）

1. 打开 Gitee → 头像 → **设置 → 安全设置 → 私人令牌**
2. 找到对应令牌 → 点「修改」→ 点「重新设定时间」→ 选择新的过期时间（如 90 天）→ 点「修 改」
3. 令牌值不变，无需更新 Secret 和 Keychain

### 方式二：重新生成令牌（会换 token）

1. 在 Gitee 的「私人令牌」页面点「生成新令牌」（或在编辑页点「重新生成令牌」）：
   - 令牌描述：`photo_group CI sync`
   - 权限：**`projects`**（`user_info` 为必选项）
   - 过期时间：按需选择
2. 复制新令牌（只显示一次）。
3. 更新仓库 Secret：
   - 打开 GitHub 仓库 → **Settings → Secrets and variables → Actions**
   - 点 `GITEE_TOKEN` → Update → 粘贴新令牌 → Save
   - 注意：正在运行的 workflow 不会读取新值，更新后需要重新触发一次才会生效
4. 在本机更新 Keychain（把 `<你的Gitee用户名>` 和 `<新令牌>` 替换为实际值）：

```sh
printf 'protocol=https\nhost=gitee.com\nusername=<你的Gitee用户名>\npassword=<新令牌>\n\n' | git credential-osxkeychain store
```

5. 验证：
   - 本机：`git push --dry-run gitee main`
   - 线上：GitHub → **Actions → Release → 失败的运行 → Re-run failed jobs**（只重跑 `gitee-sync`，不必重新构建三个平台）；或下次打 tag 时观察 `Sync to Gitee` 任务是否成功

## 常见报错对照

| 报错 | 原因 | 处理 |
| --- | --- | --- |
| `remote: Invalid username or password` / `403` | GitHub PAT 过期或 scope 不足 | 按上文续期 GitHub PAT |
| Gitee API：`401 Unauthorized: no 'projects' scope` | Gitee 令牌没有勾选 `projects` | 编辑令牌权限，补勾 `projects` |
| Gitee API：`401 Unauthorized`（无具体 scope 提示） | Gitee 令牌已过期、被删除或被重新生成 | 按上文方式二重新生成并更新 Secret/Keychain |
| Actions `Sync to Gitee` 步骤中 `git push` 401 | Secret `GITEE_TOKEN` 已失效 | 更新 Secret 后 Re-run failed jobs |

## 安全提示

- 不要把 token 写进仓库、Issue、PR 或聊天记录；本教程中只使用占位符。
- 如果怀疑 token 泄露，立即在 GitHub/Gitee 设置页删除或重新生成，并更新 Secret 和 Keychain。
- 删除本机 Keychain 中的凭据：

```sh
# 删除 GitHub 凭据
printf 'protocol=https\nhost=github.com\n\n' | git credential-osxkeychain erase

# 删除 Gitee 凭据
printf 'protocol=https\nhost=gitee.com\n\n' | git credential-osxkeychain erase
```

## 续期检查清单

- [ ] GitHub PAT：新建/重新生成，勾选 `public_repo` + `workflow`
- [ ] GitHub PAT：更新本机 Keychain，`git push --dry-run origin main` 通过
- [ ] Gitee 令牌：延长有效期或重新生成，勾选 `projects`
- [ ] Gitee 令牌：更新仓库 Secret `GITEE_TOKEN`
- [ ] Gitee 令牌：更新本机 Keychain，`git push --dry-run gitee main` 通过
- [ ] 线上验证：Re-run failed jobs 或下次发版，`Sync to Gitee` 成功
