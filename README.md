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

发版前请同步 `src-tauri/tauri.conf.json` 与 `src-tauri/Cargo.toml` 中的版本号。安装包未做 Apple 开发者签名与公证（打包时仅做 ad-hoc 签名）：macOS 若提示「已损坏」或「无法验证开发者」，见下文《macOS 提示「已损坏」怎么办》；Windows 如遇 SmartScreen 提示，点击「更多信息」→「仍要运行」。

发布用的 GitHub PAT / Gitee 令牌过期后的续期方法见 [docs/credentials.md](docs/credentials.md)。

## macOS 提示「已损坏」怎么办

安装包未做 Apple 开发者签名和公证。从浏览器下载后，macOS Gatekeeper 可能提示：

> 「光影归档.app」已损坏，无法打开。你应该将它移到废纸篓。

这是下载隔离标记和应用签名不完整导致的，不代表安装包真的损坏。按下面步骤修复：

1. 把应用从 DMG 拖入「应用程序」（`/Applications`）。
2. 打开「终端」，执行：

```sh
# 移除浏览器下载添加的隔离标记
xattr -cr "/Applications/光影归档.app"

# 重新做 ad-hoc 签名（修复签名不包含资源导致的「已损坏」）
codesign --force --deep --sign - "/Applications/光影归档.app"

# 启动应用
open "/Applications/光影归档.app"
```

3. 首次启动如果仍提示「无法验证开发者」，在 Finder 里右键应用 →「打开」→ 再点「打开」；或到「系统设置 → 隐私与安全性」点「仍要打开」。

也可以合并成一条命令：

```sh
xattr -cr "/Applications/光影归档.app" && codesign --force --deep --sign - "/Applications/光影归档.app" && open "/Applications/光影归档.app"
```

验证签名是否修复（返回 0 即成功，不再输出错误）：

```sh
codesign --verify --deep --strict "/Applications/光影归档.app"
```

说明：

- **顺序很重要**：先 `xattr -cr` 清理隔离标记，再 `codesign` 重新签名；只做其中一步，应用仍可能无法打开。
- 如果 `codesign` 报 `resource fork, Finder information, or similar detritus not allowed`，重新执行一次 `xattr -cr` 后再试。
- 应用不在 `/Applications` 时，把命令里的路径换成实际位置。
- 这些命令只修改本机的这一个应用副本，不影响其他文件。
- 新构建的安装包会在打包时自动做 ad-hoc 签名，「已损坏」问题通常不再出现；较早下载的包仍可用上述命令修复。未公证的应用首次打开仍需手动放行。

## 许可证

[Unlicense](LICENSE)：公有领域，可自由使用、修改、商用和再分发，不要求署名。本项目不接受 Pull Request。

## 当前范围

支持添加多个照片来源并切换浏览。每个来源的“展示子文件夹照片”默认关闭，开启后递归扫描；仅将同一目录下文件名相同的 JPG 和 RAW 配对。支持 JPG、JPEG，以及 IIQ、3FR 等 48 种 RAW 扩展名的识别、分类和文件复制/移动。RAW 扩展名识别包含 rawler 0.8.0 的静态图像扩展名，以及常见相机 RAW 的补充列表；识别扩展名不代表能够预览该文件。RAW 解码采用 LGPL-2.1 的 rawler，能否预览取决于相机型号、文件格式及压缩方式；优先读取嵌入预览，必要时尝试解码。 如果 RAW 含标准 EXIF 方向信息，预览会按该方向展示；右上角旋转按钮只调整当前预览，不修改原文件。部分 RAW 的内嵌预览分辨率较低，界面会提示；若没有可读取的内嵌预览，完整 RAW 解码可能较慢。 如果系统无法生成 RAW 缩略图，应用会尝试从文件内嵌预览生成；没有可读取的内嵌预览时保留 RAW 占位，不为缩略图触发整张 RAW 的解码。

当前可识别的 RAW 扩展名（不包含 RAW 视频）：`3FR`、`ARI`、`ARW`、`BAY`、`BMQ`、`CAP`、`CR2`、`CR3`、`CRW`、`CS1`、`DC2`、`DCR`、`DCS`、`DNG`、`DRF`、`EIP`、`ERF`、`FFF`、`GPR`、`IIQ`、`K25`、`KC2`、`KDC`、`MDC`、`MEF`、`MFW`、`MOS`、`MRW`、`NEF`、`NRW`、`ORF`、`ORI`、`PEF`、`PTX`、`PXN`、`QTK`、`RAF`、`RAW`、`RDC`、`RW1`、`RW2`、`RWL`、`RWZ`、`SR2`、`SRF`、`SRW`、`STI`、`X3F`。扩展名列表供分类使用，不代表所有格式均支持预览。


照片来源、各来源的子文件夹设置、分类及选择仅保存在当前运行期间。确认分类时汇总所有来源中已选择的照片，包括关闭子文件夹展示前已选择的照片；重叠来源中的同一照片只处理一次。此版本尚未通过真实相机 RAW、外接硬盘、Windows 和触控板的端到端验证，请先使用副本试用。
