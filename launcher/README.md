# DSH Web 一键启动器（本地专用）

这个 `launcher/` 文件夹是**本地专用**工具，不属于仓库内容：它不会被提交，对
GitHub 上的 deepseek-harness 仓库没有任何影响（除非你手动 `git add` 它）。
不想要了，删除整个文件夹和桌面快捷方式即可。

## 文件

| 文件 | 作用 |
|---|---|
| `start-dsh-web.ps1` | 一键启动器：依赖检查 → 构建检查 → 启动 `dsh web` → 自动打开浏览器 |
| `install-desktop-shortcut.ps1` | 生成图标 `dsh-web.ico` 并在桌面创建快捷方式 |
| `dsh-web.ico` | 快捷方式图标（自动生成） |
| `desktop/` | **桌面端应用**（Electron）：原生窗口 + 系统托盘，无需安装 Node.js |
| `desktop/dist/` | 打包好的独立 exe（electron-packager 产物） |

## 桌面端应用（推荐）

类似 Codex 桌面端：双击 **DeepSeek Harness Desktop** 桌面快捷方式即可打开原生窗口，
自动完成构建检查、启动本地服务、加载 Web UI，退出时自动停掉服务。

- 使用 **Electron 内置的 Node 运行时**（`ELECTRON_RUN_AS_NODE`）启动 harness，
  机器上不需要安装 Node.js；
- 关闭窗口 = 最小化到系统托盘（双击托盘图标恢复）；托盘菜单"退出"才真正退出；
- 托盘菜单**"重启"**：原地重启本地服务（杀进程树 → 重新拉起 → 刷新窗口），
  插件/配置改动不用关应用；会话数据持久，可恢复（进行中的任务会被中断）；
- 如果 Web UI 已在运行（如 3080 已被占用），应用直接连接现有实例
  （连接模式下"重启"不可用）；
- 服务日志写在 `%LOCALAPPDATA%\dsh-launcher\desktop.log`；
- 环境变量：`DSH_WEB_PORT`（端口，默认 3080）、`DSH_REPO_ROOT`（仓库路径，默认自动向上查找）。

重新打包（修改 `desktop/main.js` 后）：

```
cd launcher\desktop
npm install        # 首次
npm run pack       # 产物在 dist\DeepSeek Harness Desktop-win32-x64\
```

> 说明：应用通过 `--expose-internals` 让 vendored loader 用内置模块路径解析插件
> （Electron 内置 Node 无法加载 `node-addon-require-builtin` 原生插件）。

## 使用（启动器版）

1. 首次运行（或仓库移动位置后）：
   ```
   powershell -ExecutionPolicy Bypass -File launcher\install-desktop-shortcut.ps1
   ```
   或者直接双击该文件。
2. 之后双击桌面上的 **DeepSeek Harness Web** 即可一键进入 Web UI。

启动器每次会自动：

- 依赖缺失或 `pnpm-lock.yaml` 更新时执行 `pnpm install`；
- 源码比上次构建新（或构建产物缺失）时执行 `pnpm run build`（首次可能几分钟）；
- 启动 `pnpm dsh web`，就绪后自动打开浏览器 `http://127.0.0.1:3080`；
- 如果 Web UI 已经在运行，则直接打开浏览器，不再启动第二个实例。

启动窗口保持打开即表示服务器在运行，按 `Ctrl+C` 或关闭窗口即可停止服务器。

## 参数（start-dsh-web.ps1）

| 参数 | 作用 |
|---|---|
| `-SkipInstall` | 跳过依赖安装检查 |
| `-SkipBuild` | 跳过构建检查 |
| `-ForceBuild` | 强制重新构建 |
| `-NoBrowser` | 不自动打开浏览器 |
| `-Port 3080` | 指定 Web 端口 |

示例：`powershell -ExecutionPolicy Bypass -File launcher\start-dsh-web.ps1 -Port 3000`

## 备注

- 构建时间戳保存在 `%LOCALAPPDATA%\dsh-launcher\build.stamp`（仓库之外），
  删除它后，下次启动会按"源码 vs 构建产物"的比对决定是否重新构建。
- 需要真实对话/任务能力时，请在仓库根目录的 `.env` 中配置
  `DEEPSEEK_API_KEY`（Web UI 的模型设置里也可以配置）。
- 脚本兼容 Windows PowerShell 5.1（本机默认），以 UTF-8 带 BOM 保存。
