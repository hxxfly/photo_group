# 光影归档

跨平台照片分类桌面应用（开发测试版）。选择照片来源并按名称创建最多 12 个分类，使用方向键或触控板切换照片，通过 123 / QWE / ASD / ZXC 或悬浮按钮选择一个或多个类别。分类按创建顺序分配快捷键，删除分类后后续快捷键依次前移。确认时可选择复制或移动，默认复制。选择总目录后，应用为已使用的分类创建子目录，并在需要时创建 `RAW` 子目录；目标同名文件跳过。移动时，只有所有目标复制并校验成功后才移除源文件，遇到重名或复制失败则保留整组源文件。

## 开发运行

需要 Node.js、Rust 和 Tauri 2 对应平台的构建工具。

```sh
npm install
npm run tauri -- dev
```

清理可重新生成的构建缓存：`npm run clean`；仅预览清理范围和文件大小：`npm run clean -- --dry-run`。清理会移除 `dist`、Vite 缓存及 Rust 编译中间文件，保留已打包应用、可执行文件、`node_modules` 依赖和源文件。下次构建需要重新编译。

macOS 测试构建：`npm run tauri -- build --debug --bundles app`。Windows 构建需在 Windows 环境配置 Tauri 依赖后执行 `npm run tauri -- build`。

## 发布

推送 `v*` tag（如 `v0.1.0`）会触发 GitHub Actions 自动构建，三平台安装包会发布到 GitHub Releases，并自动同步代码、tag 和安装包到 Gitee：

- GitHub Releases：https://github.com/hxxfly/photo_group/releases
- Gitee 发行版：https://gitee.com/hxxfly/photo_group/releases

- macOS (Apple Silicon)：`photo_group_*_aarch64.dmg`
- macOS (Intel)：`photo_group_*_x64.dmg`
- Windows (x64)：`photo_group_*_x64-setup.exe`

发版前请同步 `src-tauri/tauri.conf.json` 与 `src-tauri/Cargo.toml` 中的版本号。安装包未做代码签名：macOS 首次打开请右键点击应用 →「打开」；Windows 如遇 SmartScreen 提示，点击「更多信息」→「仍要运行」。

发布用的 GitHub PAT / Gitee 令牌过期后的续期方法见 [docs/credentials.md](docs/credentials.md)。

## 许可证

[Unlicense](LICENSE)：公有领域，可自由使用、修改、商用和再分发，不要求署名。本项目不接受 Pull Request。

## 当前范围

支持添加多个照片来源并切换浏览。每个来源的“展示子文件夹照片”默认关闭，开启后递归扫描；仅将同一目录下文件名相同的 JPG 和 RAW 配对。支持识别 JPG、JPEG、ARW、CR2、CR3、NEF、NRW、RAF、DNG、RW2、ORF、PEF、SRW；RAW 解码采用 LGPL-2.1 的 rawler，实际可读取的相机和格式取决于库支持情况。RAW 优先读取嵌入预览，必要时尝试解码。

照片来源、各来源的子文件夹设置、分类及选择仅保存在当前运行期间。确认分类时汇总所有来源中已选择的照片，包括关闭子文件夹展示前已选择的照片；重叠来源中的同一照片只处理一次。此版本尚未通过真实相机 RAW、外接硬盘、Windows 和触控板的端到端验证，请先使用副本试用。
