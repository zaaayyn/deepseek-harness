'use strict'

// The app needs the real Electron API: with ELECTRON_RUN_AS_NODE set in the
// environment (a polluted shell, a wrapper), require('electron') resolves to
// the executable path instead of the API and the app crashes at startup.
// The harness child re-sets the flag explicitly at spawn time.
delete process.env.ELECTRON_RUN_AS_NODE

/**
 * dsh-desktop — Electron main process.
 *
 * A local desktop shell for the DeepSeek Harness web UI:
 *  - runs the harness with Electron's own embedded Node (ELECTRON_RUN_AS_NODE),
 *    so no system Node.js installation is required;
 *  - rebuilds workspace artifacts first when they are missing or stale
 *    (same freshness rules as launcher/start-dsh-web.ps1);
 *  - hosts the web UI in a native window with a system tray;
 *  - owns the harness process: quitting the app stops the server.
 *
 * Local-only tool under launcher/; not part of the repo workspace.
 */

const { app, BrowserWindow, Tray, Menu, dialog, nativeImage } = require('electron')
const { spawn, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')

const PORT = Number(process.env.DSH_WEB_PORT || 3080)
const REPO_MARKER = path.join('apps', 'cli', 'src', 'bin.ts')
const STAMP_FILE = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
  'dsh-launcher',
  'build.stamp',
)
const ICON_FILE = fs.existsSync(path.join(__dirname, 'dsh-web.ico'))
  ? path.join(__dirname, 'dsh-web.ico')
  : path.join(__dirname, '..', 'dsh-web.ico')

const LOG_FILE = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
  'dsh-launcher',
  'desktop.log',
)
// In the packaged GUI app stdout/stderr are pipes that can be closed (EPIPE);
// with error listeners attached, console writes are dropped instead of thrown.
process.stdout.on('error', () => {})
process.stderr.on('error', () => {})
function log(message) {
  const line = `[${new Date().toISOString()}] ${message}`
  try { console.log(line) } catch { /* stdout broken */ }
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true })
    fs.appendFileSync(LOG_FILE, line + '\n')
  } catch { /* log file unwritable */ }
}
// File-only, re-entrancy-guarded crash logging: console writes may throw here,
// and a throwing handler would recurse into itself forever.
let crashLogging = false
function logCrash(kind, value) {
  if (crashLogging) return
  crashLogging = true
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true })
    fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${kind}: ${value && value.stack || value}\n`)
  } catch { /* nothing */ }
  crashLogging = false
}
process.on('uncaughtException', (error) => logCrash('uncaughtException', error))
process.on('unhandledRejection', (reason) => logCrash('unhandledRejection', reason))

const LOADING_HTML = `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html>
<html><head><meta charset="utf-8"><style>
body{margin:0;display:flex;flex-direction:column;align-items:center;justify-content:center;
height:100vh;background:#0b1220;color:#c8d3ea;font-family:"Segoe UI",sans-serif;gap:14px}
.spinner{width:36px;height:36px;border:3px solid #22304d;border-top-color:#4f8cff;border-radius:50%;
animation:spin 1s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
</style></head><body><div class="spinner"></div><div>正在启动 DeepSeek Harness...</div></body></html>`)}`

let mainWindow = null
let tray = null
let harnessChild = null
let harnessOwned = false
let quitting = false
let restarting = false
let readyShown = false

// ---- helpers ---------------------------------------------------------------

/** Resolve the repo root by walking up until apps/cli/src/bin.ts is found. */
function findRepoRoot(start) {
  let dir = start
  for (let i = 0; i < 16; i++) {
    if (fs.existsSync(path.join(dir, REPO_MARKER))) return dir
    const next = path.dirname(dir)
    if (next === dir) return null
    dir = next
  }
  return null
}

function checkPort(port) {
  return new Promise(resolve => {
    const req = http.get({ host: '127.0.0.1', port, path: '/', timeout: 1500 }, res => {
      res.destroy()
      resolve(true)
    })
    req.on('error', () => resolve(false))
    req.on('timeout', () => {
      req.destroy()
      resolve(false)
    })
  })
}

function waitForPort(port, timeoutMs, onTick) {
  const deadline = Date.now() + timeoutMs
  return new Promise(resolve => {
    const poll = async () => {
      if (await checkPort(port)) return resolve(true)
      if (Date.now() > deadline) return resolve(false)
      if (onTick) onTick()
      setTimeout(poll, 1500)
    }
    poll()
  })
}

const SOURCE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs', '.css', '.vue', '.json',
])

/** Newest LastWriteTime under the given directory tree (sync walk). */
function newestUnder(dir, filter) {
  let newest = 0
  let stack = [dir]
  while (stack.length > 0) {
    const current = stack.pop()
    let entries
    try {
      entries = fs.readdirSync(current, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) {
        stack.push(full)
      } else if (entry.isFile() && filter(entry.name)) {
        try {
          const mtime = fs.statSync(full).mtimeMs
          if (mtime > newest) newest = mtime
        } catch { /* race with build */ }
      }
    }
  }
  return newest
}

/** Collect each package/app/vendor src directory below the given roots. */
function sourceRoots(repo) {
  const roots = []
  const collect = (parent) => {
    let groups
    try {
      groups = fs.readdirSync(parent, { withFileTypes: true })
    } catch {
      return
    }
    for (const group of groups) {
      if (!group.isDirectory()) continue
      const src = path.join(parent, group.name, 'src')
      if (fs.existsSync(src)) roots.push(src)
    }
  }
  collect(path.join(repo, 'packages'))
  collect(path.join(repo, 'apps'))
  collect(path.join(repo, 'vendor'))
  return roots
}

/** Newest mtime among all package/app/vendor lib+dist directories. */
function newestArtifactTime(repo) {
  let newest = 0
  const consider = (dir) => {
    try {
      const mtime = fs.statSync(dir).mtimeMs
      if (mtime > newest) newest = mtime
    } catch { /* missing */ }
  }
  const scan = (parent, subDirs) => {
    let groups
    try {
      groups = fs.readdirSync(parent, { withFileTypes: true })
    } catch {
      return
    }
    for (const group of groups) {
      if (!group.isDirectory()) continue
      for (const sub of subDirs) consider(path.join(parent, group.name, sub))
    }
  }
  scan(path.join(repo, 'packages'), ['lib'])
  scan(path.join(repo, 'apps'), ['lib', 'dist'])
  scan(path.join(repo, 'vendor'), ['lib'])
  return newest
}

/** Same freshness rules as launcher/start-dsh-web.ps1. */
function buildNeeded(repo) {
  // any package missing its lib dir
  try {
    for (const group of fs.readdirSync(path.join(repo, 'packages'), { withFileTypes: true })) {
      if (!group.isDirectory()) continue
      for (const pkg of fs.readdirSync(path.join(repo, 'packages', group.name), { withFileTypes: true })) {
        if (pkg.isDirectory() && !fs.existsSync(path.join(repo, 'packages', group.name, pkg.name, 'lib'))) {
          return true
        }
      }
    }
  } catch {
    return true
  }
  if (!fs.existsSync(path.join(repo, 'apps', 'web', 'dist', 'index.html'))) return true

  const newestSource = Math.max(0, ...sourceRoots(repo).map(root => newestUnder(root, name => SOURCE_EXTENSIONS.has(path.extname(name)))))
  let stampTime = 0
  try {
    stampTime = Date.parse(fs.readFileSync(STAMP_FILE, 'utf8').trim())
  } catch { /* no stamp */ }
  if (stampTime > 0) return newestSource > stampTime
  return newestSource > newestArtifactTime(repo)
}

function runPnpm(args) {
  return new Promise(resolve => {
    const child = spawn('pnpm', args, { cwd: repoRoot, shell: true, stdio: 'inherit' })
    child.on('error', () => resolve(-1)) // pnpm not found
    child.on('exit', code => resolve(code ?? 1))
  })
}

function spawnHarness(port) {
  // --expose-internals: the vendored loader's ModuleLoader.fromInternal() falls
  // back to the node-addon-require-builtin native addon, which does not load
  // under Electron's embedded Node; the flag lets it use plain require() for
  // the internal ESM loader, keeping plugin resolution against the profile
  // node_modules fallback working.
  const args = ['--expose-internals', '--import', 'tsx/esm', path.join('apps', 'cli', 'src', 'bin.ts'), 'web']
  if (port !== 3080) args.push('--port', String(port))
  const child = spawn(process.execPath, args, {
    cwd: repoRoot,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let logTail = ''
  const capture = (chunk) => {
    const text = chunk.toString()
    process.stdout.write(text)
    logTail = (logTail + text).slice(-8000)
  }
  child.stdout.on('data', capture)
  child.stderr.on('data', capture)
  child.on('exit', (code) => {
    // A deliberate restart kills the tree on purpose: the exit is the plan,
    // not a crash, and the restart path owns recovery.
    if (quitting || restarting) return
    log(`harness exited with code ${code}`)
    checkPort(PORT).then(up => {
      if (!up) {
        dialog.showErrorBox(
          'DeepSeek Harness 服务已退出',
          `本地服务异常退出（exit code ${code}）。\n\n最近日志：\n${logTail || '(无输出)'}`,
        )
        app.quit()
      }
    })
  })
  return child
}

function killHarnessTree() {
  if (harnessChild && harnessChild.pid) {
    try { harnessChild.kill() } catch { /* already gone */ }
    try { spawnSync('taskkill', ['/pid', String(harnessChild.pid), '/T', '/F'], { windowsHide: true }) } catch { /* gone */ }
  }
}

/**
 * Restart the harness service in place: kill the current tree, spawn a fresh
 * one on the same port, and reload the window when it answers. Sessions are
 * durable, so conversations resume; an in-flight agent run is interrupted.
 */
function restartService() {
  if (restarting) return
  if (!harnessOwned || !harnessChild) {
    dialog.showErrorBox(
      '无法重启服务',
      '当前连接的是外部托管的 DeepSeek Harness 实例，桌面端无法重启它。请重启外部实例。',
    )
    return
  }
  restarting = true
  log('restarting harness service')
  if (mainWindow) {
    mainWindow.loadURL(LOADING_HTML).catch(error => log(`loading page failed: ${error.message}`))
  }
  killHarnessTree()
  harnessChild = spawnHarness(PORT)
  waitForPort(PORT, 180000).then((up) => {
    restarting = false
    if (!up) {
      dialog.showErrorBox(
        '重启失败',
        '服务重启后 180 秒内未就绪。请检查日志，或从托盘退出后重新启动桌面端。',
      )
      return
    }
    log('harness restarted')
    if (mainWindow) {
      mainWindow.loadURL(`http://127.0.0.1:${PORT}`).catch(error => log(`ui load failed: ${error.message}`))
    }
  })
}

// ---- window / tray ----------------------------------------------------------

function showWindow() {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function createTray() {
  try {
    tray = new Tray(ICON_FILE)
    tray.setToolTip('DeepSeek Harness Desktop')
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '打开', click: showWindow },
      { label: '重启', click: restartService },
      { type: 'separator' },
      { label: '退出', click: () => { quitting = true; app.quit() } },
    ]))
    tray.on('double-click', showWindow)
  } catch (error) {
    log(`tray unavailable: ${error.message}`)
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    icon: ICON_FILE,
    autoHideMenuBar: true,
    title: 'DeepSeek Harness Desktop',
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  })
  mainWindow.webContents.on('did-fail-load', (_event, code, description, url) => {
    log(`did-fail-load ${code} ${description} ${url}`)
  })
  mainWindow.webContents.on('page-title-updated', (_event, title) => {
    log(`page title: ${title}`)
  })
  mainWindow.loadURL(LOADING_HTML).catch(error => log(`loading page failed: ${error.message}`))
  mainWindow.on('close', (event) => {
    if (!quitting) {
      event.preventDefault()
      mainWindow.hide()
      if (!readyShown) {
        readyShown = true
        try {
          tray.displayBalloon({ title: 'DeepSeek Harness Desktop', content: '仍在后台运行，双击托盘图标恢复。' })
        } catch { /* balloon unsupported */ }
      }
    }
  })
  mainWindow.on('closed', () => { mainWindow = null })
}

// ---- lifecycle --------------------------------------------------------------

const repoRoot = process.env.DSH_REPO_ROOT || findRepoRoot(app.getAppPath())

app.setAppUserModelId('com.dsh.desktop')

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', showWindow)

  app.whenReady().then(async () => {
    if (!repoRoot) {
      dialog.showErrorBox(
        '找不到仓库',
        `无法从 ${app.getAppPath()} 向上定位 DeepSeek Harness 仓库（缺少 ${REPO_MARKER}）。\n` +
        '请保持 launcher/desktop 位于仓库的 launcher/ 目录下，或用环境变量 DSH_REPO_ROOT 指定仓库路径。',
      )
      app.quit()
      return
    }
    log(`repo root: ${repoRoot}`)

    // 1. build when artifacts are missing or stale
    if (buildNeeded(repoRoot)) {
      log('artifacts stale - running pnpm run build')
      const code = await runPnpm(['run', 'build'])
      if (code !== 0) {
        dialog.showErrorBox(
          '构建失败',
          '`pnpm run build` 未成功完成。请先运行 launcher\\start-dsh-web.ps1 完成一次构建，再启动桌面应用。',
        )
        app.quit()
        return
      }
      try {
        fs.mkdirSync(path.dirname(STAMP_FILE), { recursive: true })
        fs.writeFileSync(STAMP_FILE, new Date().toISOString())
      } catch { /* stamp is advisory */ }
    } else {
      log('artifacts up to date')
    }

    createWindow()
    createTray()

    // 2. connect to an already-running instance, or start the harness
    if (await checkPort(PORT)) {
      log(`existing server on ${PORT} - connecting`)
      harnessOwned = false
    } else {
      harnessOwned = true
      log(`spawning harness on port ${PORT} via embedded node`)
      harnessChild = spawnHarness(PORT)
      const up = await waitForPort(PORT, 180000)
      if (!up) {
        if (harnessChild && harnessChild.exitCode === null) killHarnessTree()
        dialog.showErrorBox(
          '启动超时',
          '本地服务 180 秒内未就绪。请检查 launcher/desktop 控制台日志，或先运行 launcher\\start-dsh-web.ps1 验证。',
        )
        app.quit()
        return
      }
    }

    mainWindow.loadURL(`http://127.0.0.1:${PORT}`).catch(error => log(`ui load failed: ${error.message}`))
  })

  app.on('window-all-closed', () => { /* tray app: keep running */ })

  app.on('before-quit', () => { quitting = true })
  app.on('will-quit', () => {
    if (harnessOwned) killHarnessTree()
  })
}
