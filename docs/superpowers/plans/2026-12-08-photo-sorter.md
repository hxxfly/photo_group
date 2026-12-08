# Photo Sorter Implementation Plan

> **For agentic workers:** Execute tasks sequentially with superpowers:executing-plans; check each item after verification.

**Goal:** 将已确认的 H5 交互实现为 Windows 和 macOS 照片分类桌面应用。

**Architecture:** Tauri 后端负责扫描、RAW 预览和安全复制，前端沿用现有 H5 风格并调用桌面命令。分类选择在确认前只保存在前端状态；复制任务由后端逐文件执行并报告结果。

**Tech Stack:** Tauri 2、Rust、HTML/CSS/JavaScript、LibRaw 兼容的 RAW 解码组件。

**Spec:** `docs/superpowers/specs/2026-12-08-photo-classifier-design.md`

## Global Constraints

- 支持 Windows 和 macOS；源文件不移动、不删除、不覆盖。
- 同目录同名 JPG/JPEG 与 RAW 合并，同一组可选择多个目标目录。
- RAW 复制到目标下预先创建的 RAW 文件夹；浏览过程不复制。
- 保留当前 `index.html` 的视觉风格，数据及操作替换为真实桌面能力。

## Review Focus

- 只有 RAW、只有 JPG、多个同名 RAW 均可独立或合并处理。
- 目标已存在同名文件时跳过，复制途中不能覆盖新出现的文件。
- 外接盘断开、权限不足、空间不足时逐项记录错误，不删除源文件。
- RAW 子目录缺失时在复制前提示并阻止相关复制。
- 图片方向、中文路径、文件名大小写及不支持的 RAW 格式应有明确结果。

### Task 1: 扫描和配对

**Files:** 创建 `src-tauri/` 框架、`src-tauri/src/catalog.rs` 和对应单元测试。

- [ ] 定义可序列化照片组：名称、JPG 路径、RAW 路径列表；实现直接目录扫描。
- [ ] 测试 JPG 与 RAW 配对、孤立文件、多 RAW、不同扩展名大小写和中文文件名。
- [ ] 运行 Rust 测试并修复失败，提供 Tauri 扫描命令。

### Task 2: 预览

**Files:** 创建 `src-tauri/src/preview.rs`，配置 RAW 解码依赖和平台打包所需文件。

- [ ] 有 JPG 时使用 JPG；无 JPG 时提取 RAW 内嵌预览，失败时尝试解码并返回可展示的结果。
- [ ] 测试无预览和损坏文件返回明确错误；以实际样本验证支持的 RAW，记录相机与格式。
- [ ] 检查依赖许可证及 Windows、macOS 打包方式，避免依赖开发机安装的外部工具。

### Task 3: 安全复制

**Files:** 创建 `src-tauri/src/copy.rs` 和对应单元测试。

- [ ] 定义复制计划、预检和逐文件执行结果，使用独占创建防止覆盖并处理部分文件清理。
- [ ] 测试多目标、缺 RAW 目录、目标已存在、源和目标相同、复制出错以及统计结果。
- [ ] 暴露进度与结果给前端，确保错误不删除已完成的文件和源文件。

### Task 4: 桌面界面

**Files:** 修改 `index.html`，按职责拆分界面代码与样式，配置 Tauri 对话框权限。

- [ ] 实现来源和多个目标文件夹选择、照片浏览、滑动和键盘切换、分类多选。
- [ ] 用真实数据替换演示数据；显示预览加载、失败与已选状态。
- [ ] 实现复制预检、确认、进度及逐项结果；关闭或更换来源前提示未提交的选择。
- [ ] 以真实临时目录验证整个流程，包含多分类和冲突。

### Task 5: 构建与验收

**Files:** 创建 `README.md` 和必要的 Tauri 打包配置。

- [ ] 运行前端与 Rust 检查、单元测试和本机桌面构建。
- [ ] 使用实际 JPG/RAW 样本检查预览、方向、配对和复制内容。
- [ ] 分别在 Windows 和 macOS 验证构建、触控板、外接磁盘和权限；缺少环境或样本时记录未验证项。
- [ ] 编写安装、运行、支持格式和限制说明。
