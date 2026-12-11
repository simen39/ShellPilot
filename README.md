# ShellPilot

一个面向 Windows 的轻量 SSH 桌面客户端，重点解决大量快捷命令编辑/新增时界面卡顿的问题。

## 功能

- SSH 连接管理：密码/私钥认证、分组、编辑、删除和多个交互式 Shell 标签页。
- 快捷命令：SQLite 存储、搜索（180ms 防抖）、分类、收藏、分页、增量保存。
- 参数模板：`{参数名}` 占位符，支持文本、数字、下拉选项、默认值和执行前预览。
- JSON/CSV 导入导出。JSON 兼容 `commands`、`shortcuts`、`data` 数组以及 `name/title/label`、`command/cmd/shell/content` 等常见字段名。
- 执行历史。
- SSH 系统监控：启动时间、运行时长、CPU、内存和可选网卡的实时收发速率。
- 双栏 SFTP 文件管理：本地与远程目录浏览、拖放上传/下载、文件选择上传；远程路径跟随终端中输入的 `cd` 命令。
- 设置：内置背景图或本地图片、中文/英文字体分别选择、界面和终端字号。
- 终端中选中文本自动复制，右键粘贴剪贴板内容。

## 环境要求

- Windows 10/11 x64
- Node.js 20 或更新的 LTS 版本（建议 Node.js 22 LTS）
- npm

## 安装与开发运行

在 PowerShell 或 Windows Terminal 中进入项目目录：

```powershell
npm install
npm start
```

如果 `better-sqlite3` 原生模块与 Electron ABI 不匹配，先执行：

```powershell
npm install
npx electron-rebuild -f -w better-sqlite3
npm start
```

若采用第二种方式，需要额外安装：

```powershell
npm install --save-dev electron-rebuild
```

## 打包

生成 Windows 安装程序（NSIS）：

```powershell
npm run dist
```

生成便携版：

```powershell
npm run portable
```

打包产物位于 `release` 目录。

## 数据存储

应用数据默认位于 Electron 的 `app.getPath('userData')/data/shellpilot.db`，Windows 下通常是 `%APPDATA%\shellpilot\data\shellpilot.db`。快捷命令和服务器配置不会随应用升级被覆盖。

建议在升级/重装前备份该数据库。导出命令功能只导出快捷命令，不导出 SSH 密码或私钥。

## 参数模板示例

命令模板：

```bash
docker logs --tail {行数} {容器名}
```

参数：

- `行数`，数字，默认 `200`
- `容器名`，文本，默认 `scada-server`

保存后点击执行，填写参数并选择当前已连接的 SSH 会话。

## FinalShell 迁移说明

目前实现的是通用 JSON/CSV 导入，不宣称已兼容 FinalShell 的全部私有配置格式。若 FinalShell 版本没有可用的命令导出功能，需要用户提供脱敏后的快捷命令配置文件或样例，才能准确开发针对该版本的解析器。请不要上传包含服务器密码、私钥或其他凭据的完整配置。

## 安全注意事项

- 第一版将 SSH 密码和私钥口令保存在本机 SQLite 数据库中，当前尚未启用 Windows DPAPI 加密。请先在测试环境使用，不建议直接存储生产环境高权限凭据。
- 命令模板会在远程 Shell 执行。参数会被当作 Shell 命令的一部分，执行前请检查预览，尤其是删除、重启、权限变更等命令。
- 私钥文件本身不会复制到应用数据库，只保存文件路径。

## 当前版本限制

- 交互终端使用 xterm.js 处理 ANSI 控制序列、颜色、光标和终端尺寸；支持在终端下方按自定义分组选择快捷命令并填写参数。
- SSH 主机密钥校验策略尚未实现严格的 known_hosts 信任提示，生产使用前应补充主机指纹确认。
- FinalShell 原生配置解析需要实际脱敏样本才能完成。
