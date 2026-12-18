import { mkdirSync, writeFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, type Rectangle, screen, shell } from 'electron'
import { AUTO, type DiagramEdit, type ExportRequest, type Layout, type LLMTest, type Settings } from '@shared/types'
import appIcon from '../../build/icon.png?asset'
import { type LLM, makeLLM } from './claude'
import { listModels } from './openai'
import { Engine, resolveEngine } from './engine'
import { History } from './history'
import { detectTurnCommand } from '@shared/round'
import { makeMinutes } from './minutes'
import { ensureVoiceModel } from './voices'
import { loadModes, type Mode, modeInfo } from './modes'
import { saveExport } from './pdf'
import { loadSettings, saveSettings } from './settings'
import { fixShellPath } from './shellPath'
import { PROTOCOL, parseJoinLink, ShareSession } from './share/session'
import { Sketcher } from './sketcher'
import { Store } from './store'
import { Validator } from './validator'

fixShellPath() // antes de procurar o claude e de iniciar o motor

// um app so: clicar num link callsketch:// com o app aberto cai aqui na mesma instancia
if (!app.requestSingleInstanceLock()) app.exit(0) // ja tem um aberto: ele recebe o link
if (app.isPackaged) app.setAsDefaultProtocolClient(PROTOCOL)
else if (process.argv[1]) app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [resolve(process.argv[1])])


const settingsFile = join(app.getPath('userData'), 'settings.json')
const userModesDir = join(app.getPath('userData'), 'modes')
const builtinModesDir = app.isPackaged
  ? join(process.resourcesPath, 'modes')
  : join(app.getAppPath(), 'resources', 'modes')

let settings: Settings = loadSettings(settingsFile)
let modes: Map<string, Mode> = loadModes(builtinModesDir, userModesDir)
let llm: LLM | null = null
let mainWin: BrowserWindow | null = null
let overlayWin: BrowserWindow | null = null

const store = new Store(AUTO)
const historyDir = join(app.getPath('userData'), 'historico')
const history = new History(historyDir, store, () => settings.history)
const engine = new Engine()
const share = new ShareSession(store, {
  webDir: join(__dirname, '../renderer'), // o renderer compilado (tem a viewer.html)
  binDir: join(app.getPath('userData'), 'bin'),
  modeName: (id) => modes.get(id)?.name ?? id,
  suggestions: () => settings.suggestions,
  tunnel: () => settings.tunnel,
  onCursors: (c) => {
    if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('cursors', c)
  },
})

function getLLM(): LLM {
  llm ??= makeLLM(settings)
  return llm
}

const sketcher = new Sketcher(store, {
  gap: () => settings.drawGap,
  llm: getLLM,
  modes: () => modes,
})
const validator = new Validator(store, getLLM, () => settings.checkEvery)

// ------------------------------------------------------------------ motor

const voicesDir = join(app.getPath('userData'), 'modelos')
let voiceModel: Promise<string> | null = null
let engineRun = 0

async function startEngine(): Promise<void> {
  const run = ++engineRun
  const command = resolveEngine(settings, { resourcesPath: process.resourcesPath, appPath: app.getAppPath() })
  if (!command) {
    store.setEngine({ state: 'error', msg: 'Motor de áudio não encontrado. Configure o Python nas configurações.' })
    return
  }
  store.setEngine({ state: 'starting', msg: 'iniciando o motor de áudio...' })
  let speakers: string | undefined
  if (settings.speakers) {
    voiceModel ??= ensureVoiceModel(voicesDir, (pct) =>
      store.setEngine({ state: 'starting', msg: `baixando o modelo de vozes (só na primeira vez)... ${pct}%` }),
    )
    try {
      speakers = await voiceModel
    } catch (e) {
      voiceModel = null // tenta de novo na proxima vez
      console.error('modelo de vozes:', e)
    }
  }
  if (run !== engineRun) return // mudaram a configuracao enquanto baixava
  engine.start(command, settings, { speakers })
}

engine.on('event', (e) => {
  switch (e.type) {
    case 'status':
      store.setEngine({ ...store.state.engine, state: 'starting', msg: e.msg })
      break
    case 'ready':
      store.setEngine({ state: 'ready', device: e.device, sources: e.sources })
      break
    case 'line': {
      const { type: _, speaker, ...line } = e
      store.addLine(speaker ? { ...line, speaker } : line)
      passTurnByVoice(line.text)
      break
    }
    case 'remove':
      store.removeLines(e.ids)
      break
    case 'speaking':
      store.setSpeaking(e.on ? e.text : null)
      break
    case 'error':
      store.setEngine({ ...store.state.engine, msg: e.msg })
      break
  }
})

engine.on('exit', (code, stderr) => {
  if (store.state.engine.state === 'stopped') return
  const last = stderr.split('\n').filter(Boolean).pop()
  store.setEngine({ state: 'error', msg: `O motor de áudio parou (código ${code}). ${last ?? ''}`.trim() })
})

// ---------------------------------------------------------------- janelas

function loadRenderer(win: BrowserWindow): void {
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

function createMainWindow(): void {
  mainWin = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 900,
    minHeight: 560,
    show: false,
    backgroundColor: '#0a0a0c',
    title: 'Call Sketch',
    icon: appIcon,
    titleBarStyle: 'hidden',
    // Windows/Linux: os botoes de janela ficam na direita, dentro da barra. No macOS ficam a esquerda, centrados na barra de 48px.
    ...(process.platform === 'darwin'
      ? { trafficLightPosition: { x: 16, y: 17 } }
      : { titleBarOverlay: { color: '#00000000', symbolColor: '#a1a1aa', height: 48 } }),
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: true },
  })
  mainWin.once('ready-to-show', () => mainWin?.show())
  mainWin.on('closed', () => {
    mainWin = null
    overlayWin?.close()
  })
  mainWin.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url) // so links web, nunca file:// e afins
    return { action: 'deny' }
  })
  loadRenderer(mainWin)

  // so em dev: CS_SHOT=arquivo.png grava um print da janela a cada 4s (pra conferir a UI sem olhar a tela)
  const shot = !app.isPackaged && process.env.CS_SHOT
  if (shot) {
    const timer = setInterval(() => {
      if (!mainWin) return clearInterval(timer)
      void mainWin.webContents.capturePage().then((img) => writeFileSync(shot, img.toPNG()))
        .catch(() => {})
    }, 4000)
  }
}

function toggleOverlay(): void {
  if (overlayWin) {
    overlayWin.close()
    return
  }
  overlayWin = new BrowserWindow({
    width: 480,
    height: 360,
    minWidth: 280,
    minHeight: 200,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    title: 'Call Sketch',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      additionalArguments: ['--overlay'],
    },
  })
  overlayWin.setAlwaysOnTop(true, 'floating')
  overlayWin.once('ready-to-show', () => overlayWin?.showInactive())
  overlayWin.on('closed', () => (overlayWin = null))
  loadRenderer(overlayWin)
}

// ----------------------------------------------------------- sessao de outra pessoa

const viewerWins = new Set<BrowserWindow>()
let pausedByViewer = false
const floatBounds = new Map<BrowserWindow, Rectangle>() // tamanho de antes de flutuar

const FLOAT = { width: 520, height: 360, margin: 16 }

/** Janela de quem assiste: pequena no canto e sempre por cima (on) ou de volta ao normal. */
function setViewerFloating(win: BrowserWindow, on: boolean): boolean {
  if (on && !floatBounds.has(win)) {
    floatBounds.set(win, win.getBounds())
    const area = screen.getDisplayMatching(win.getBounds()).workArea
    win.setMinimumSize(320, 200)
    win.setBounds({
      x: area.x + area.width - FLOAT.width - FLOAT.margin,
      y: area.y + area.height - FLOAT.height - FLOAT.margin,
      width: FLOAT.width,
      height: FLOAT.height,
    })
    win.setAlwaysOnTop(true, 'floating')
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  } else if (!on && floatBounds.has(win)) {
    win.setAlwaysOnTop(false)
    win.setVisibleOnAllWorkspaces(false)
    win.setMinimumSize(480, 320)
    win.setBounds(floatBounds.get(win)!)
    floatBounds.delete(win)
  }
  return floatBounds.has(win)
}
let pendingLink: string | null = null

/** Abre a sessao de outra pessoa numa janela: e a mesma pagina do navegador, isolada (o preload so sabe flutuar). */
function joinSession(link: string): void {
  const url = parseJoinLink(link)
  if (!url) throw new Error('Link de sessão inválido. Ele tem o formato https://…/s/código/')
  const origin = new URL(url).origin
  const win = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 480,
    minHeight: 320,
    title: 'Call Sketch · sessão',
    icon: appIcon,
    backgroundColor: '#0a0a0c',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/viewer.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e, to) => {
    if (new URL(to).origin !== origin) e.preventDefault() // nao sai da sessao
  })
  viewerWins.add(win)
  // assistindo a sessao de outra pessoa: pausa a sua escuta pra nao gastar o seu Claude
  if (!store.state.paused) {
    store.setPaused(true)
    pausedByViewer = true
  }
  win.on('closed', () => {
    viewerWins.delete(win)
    floatBounds.delete(win)
    if (viewerWins.size === 0 && pausedByViewer) {
      pausedByViewer = false
      store.setPaused(false)
    }
  })
  // link recem-criado pode ainda nao existir no DNS, ou a rede piscou: tenta de novo por um tempo
  let tries = 0
  win.webContents.on('did-fail-load', (_e, code, _desc, _url, isMainFrame) => {
    if (!isMainFrame || code === -3 || win.isDestroyed()) return // -3: navegacao cancelada
    if (++tries > 15) return
    setTimeout(() => {
      if (!win.isDestroyed()) void win.loadURL(`${url}?app=1`)
    }, 2000)
  })
  win.webContents.on('did-finish-load', () => (tries = 0))
  void win.loadURL(`${url}?app=1`)
}

function handleLink(argv: string[]): void {
  const link = argv.find((a) => a.startsWith(`${PROTOCOL}:`))
  if (!link) return
  if (!app.isReady()) {
    pendingLink = link
    return
  }
  try {
    joinSession(link)
  } catch (e) {
    console.error(e)
  }
}

app.on('second-instance', (_e, argv) => {
  if (mainWin) {
    if (mainWin.isMinimized()) mainWin.restore()
    mainWin.focus()
  }
  handleLink(argv)
})
app.on('open-url', (e, url) => {
  e.preventDefault() // macOS
  handleLink([url])
})
handleLink(process.argv) // Windows/Linux: o app foi aberto pelo link

store.on('change', (s) => {
  for (const w of [mainWin, overlayWin]) if (w && !w.isDestroyed()) w.webContents.send('state', s)
})

/** Na rodada, "proximo" ou "passo pra Ana" passa a vez. */
function passTurnByVoice(text: string): void {
  const r = store.state.round
  if (!r || r.done) return
  const cmd = detectTurnCommand(text, r.people)
  if (cmd === 'next') store.nextTurn()
  else if (cmd !== null) store.setTurn(cmd)
}

// -------------------------------------------------------------------- IPC

function selectMode(mode: string): void {
  if (mode !== AUTO && !modes.has(mode)) throw new Error(`modo desconhecido: ${mode}`)
  store.setMode(mode)
}

/** Pergunta algo bobo pra conferir conexao, chave e modelo antes de salvar. */
async function testLLM(s: Settings): Promise<LLMTest> {
  const t = Date.now()
  try {
    const out = await makeLLM(s).ask('Responda apenas com a palavra OK.', 'Teste de conexão.')
    const secs = ((Date.now() - t) / 1000).toFixed(1).replace('.', ',')
    return { ok: true, msg: `Funcionou em ${secs}s. Resposta: "${out.slice(0, 40)}"` }
  } catch (e) {
    return { ok: false, msg: e instanceof Error ? e.message : String(e) }
  }
}

function applySettings(next: Settings): void {
  const prev = settings
  settings = next
  saveSettings(settingsFile, next)
  llm = null // recria com o backend/modelo novo
  store.setError(null)
  validator.start()
  share.refreshSuggestions()
  const engineKeys: (keyof Settings)[] = ['whisper', 'language', 'mic', 'pythonPath', 'speakers']
  if (engineKeys.some((k) => prev[k] !== next[k])) void startEngine()
}

ipcMain.handle('state:get', () => store.state)
ipcMain.handle('modes:get', () => {
  modes = loadModes(builtinModesDir, userModesDir) // pega modos novos da pasta do usuario
  return [...modes.values()].map(modeInfo)
})
ipcMain.handle('settings:get', () => settings)
ipcMain.handle('settings:save', (_, s: Settings) => applySettings(s))
ipcMain.handle('llm:models', (_, s: Settings) => listModels(s.llmUrl, s.llmKey))
ipcMain.handle('llm:test', (_, s: Settings) => testLLM(s))
ipcMain.handle('mode:set', (_, mode: string) => selectMode(mode))
ipcMain.handle('tab:add', (_, mode: string) => {
  if (mode !== AUTO && !modes.has(mode)) throw new Error(`modo desconhecido: ${mode}`)
  store.addTab(mode)
})
ipcMain.handle('tab:select', (_, id: string) => store.selectTab(String(id)))
ipcMain.handle('tab:close', (_, id: string) => store.closeTab(String(id)))
ipcMain.handle('diagram:edit', (_, edit: DiagramEdit) => {
  if (!edit || typeof edit.tabId !== 'string') throw new Error('edicao invalida')
  const layout = edit.layout && typeof edit.layout === 'object' ? cleanLayout(edit.layout) : undefined
  store.editTab({
    tabId: edit.tabId,
    mermaid: typeof edit.mermaid === 'string' ? edit.mermaid.slice(0, 50_000) : undefined,
    layout,
    locked: Array.isArray(edit.locked) ? edit.locked.filter((x) => typeof x === 'string').slice(0, 500) : undefined,
  })
})

ipcMain.handle('export:save', (e, req: ExportRequest) => saveExport(BrowserWindow.fromWebContents(e.sender), req))

function cleanLayout(raw: Layout): Layout {
  const out: Layout = {}
  for (const [id, p] of Object.entries(raw).slice(0, 2000))
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) out[id] = { x: Math.round(p.x), y: Math.round(p.y) }
  return out
}
ipcMain.handle('redraw', () => sketcher.requestNow())
ipcMain.handle('reset', () => {
  store.reset()
  engine.resetSpeakers()
})
ipcMain.handle('round:start', (_, people: unknown, daily: boolean) => {
  if (!Array.isArray(people)) return
  if (!store.startRound(people.map(String))) return
  if (daily === true && modes.has('daily') && store.state.mode !== 'daily') selectMode('daily')
})
ipcMain.handle('round:turn', (_, index: number) => store.setTurn(Number(index)))
ipcMain.handle('round:next', () => store.nextTurn())
ipcMain.handle('round:end', () => store.endRound())
ipcMain.handle('speaker:rename', (_, n: number, name: string) => {
  if (Number.isInteger(n) && n > 0 && n < 100) store.renameSpeaker(n, String(name ?? ''))
})
ipcMain.handle('note', (_, text: string) => text.trim() && store.addNote(text.trim()))
ipcMain.handle('paused:set', (_, paused: boolean) => store.setPaused(paused))
ipcMain.handle('render:error', (_, err: string | null) => store.setRenderError(err))
ipcMain.handle('overlay:toggle', () => toggleOverlay())
ipcMain.handle('share:start', () => share.start())
ipcMain.handle('share:stop', () => share.stop())
ipcMain.handle('suggestion:resolve', (_, id: string, accept: boolean) => share.resolve(String(id), accept === true))
ipcMain.handle('session:join', (_, link: string) => joinSession(link))
ipcMain.handle('viewer:float', (e, on: boolean) => {
  const win = BrowserWindow.fromWebContents(e.sender)
  if (!win || !viewerWins.has(win)) return false // so as janelas de quem assiste
  return setViewerFloating(win, on === true)
})
ipcMain.handle('history:list', () => history.list())
ipcMain.handle('history:get', (_, id: string) => history.get(String(id)))
ipcMain.handle('history:delete', (_, id: string) => history.delete(String(id)))
ipcMain.handle('history:open-folder', () => {
  mkdirSync(historyDir, { recursive: true })
  return shell.openPath(historyDir)
})
/** Nome de arquivo sem caractere que o Windows/mac recusa. */
const cleanName = (s: string) =>
  [...s]
    .map((ch) => (ch < ' ' || '\\/:*?"<>|'.includes(ch) ? ' ' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)

ipcMain.handle('minutes:make', async (_, id: string) => {
  const rec = history.get(String(id))
  if (!rec) throw new Error('call nao encontrada')
  const md = await makeMinutes(rec, getLLM(), (m) => modes.get(m)?.name ?? m)
  history.setMinutes(rec.id, md)
  return md
})
ipcMain.handle('minutes:save', async (e, id: string, md: string, name: string) => {
  const text = String(md).slice(0, 2_000_000)
  history.setMinutes(String(id), text)
  const safe = cleanName(String(name)) || 'ata'
  const opts = {
    title: 'Salvar ata',
    defaultPath: join(app.getPath('documents'), `${safe}.md`),
    filters: [{ name: 'Markdown', extensions: ['md'] }],
  }
  const parent = BrowserWindow.fromWebContents(e.sender)
  const { canceled, filePath } = parent ? await dialog.showSaveDialog(parent, opts) : await dialog.showSaveDialog(opts)
  if (canceled || !filePath) return null
  await writeFile(filePath, text, 'utf-8')
  return filePath
})
ipcMain.handle('modes:open-folder', () => {
  mkdirSync(userModesDir, { recursive: true })
  return shell.openPath(userModesDir)
})

// ------------------------------------------------------------------ ciclo

app.whenReady().then(() => {
  // no macOS o icone do Dock vem do pacote; rodando pelo codigo (npm run dev) ele seria o do Electron
  if (process.platform === 'darwin') app.dock?.setIcon(appIcon)
  createMainWindow()
  void startEngine()
  sketcher.start()
  validator.start()

  if (pendingLink) handleLink([pendingLink])

  // so em dev, pra testar a sessao sem clicar: CS_AUTOSHARE=1 compartilha ao abrir; CS_DEMO=1 poe um desenho
  if (!app.isPackaged && process.env.CS_DEMO) {
    const demo = ['flowchart TD', '  A["Cliente"] --> B["API Gateway"]', '  B --> C["Auth"]', '  B --> D[("Postgres")]']
    store.setDiagram(demo.join('\n'), 'arquitetura')
  }
  if (!app.isPackaged && process.env.CS_AUTOSHARE) {
    void share.start().then(() => {
      console.log('[sessao]', JSON.stringify(store.state.share))
      // CS_SELFJOIN=arquivo.png: o proprio app entra pelo link publico e grava um print da janela
      const shotFile = process.env.CS_SELFJOIN
      const url = store.state.share.publicUrl
      if (!shotFile || !url) return
      joinSession(url)
      const win = [...viewerWins].at(-1)
      win?.webContents.on('did-fail-load', (_e, code, desc) => console.log('[sessao] falhou ao carregar', code, desc))
      win?.webContents.on('console-message', (e) => console.log('[sessao] viewer:', e.message))
      setTimeout(() => {
        win?.webContents
          .executeJavaScript('[document.body.innerText, document.querySelectorAll("svg g.node").length].join(" | ")')
          .then((txt: string) => console.log('[sessao] janela de quem assiste:', txt.replace(/\s+/g, ' ')))
          .catch((err: unknown) => console.log('[sessao] leitura falhou', err))
        win?.webContents
          .capturePage()
          .then((img) => writeFileSync(shotFile, img.toPNG()))
          .catch(() => {}) // sem GPU o print pode falhar; o texto acima ja confirma
      }, 12_000)
    })
  }

  globalShortcut.register('CommandOrControl+Shift+D', () => sketcher.requestNow())
  globalShortcut.register('CommandOrControl+Shift+O', () => toggleOverlay())
  globalShortcut.register('CommandOrControl+Shift+P', () => store.setPaused(!store.state.paused))
  globalShortcut.register('CommandOrControl+Shift+N', () => store.nextTurn())

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
  })
})

app.on('window-all-closed', () => app.quit())

app.on('before-quit', () => {
  globalShortcut.unregisterAll()
  sketcher.stop()
  validator.stop()
  store.setEngine({ state: 'stopped' })
  engine.stop()
  void share.stop(false)
  history.flush()
})
