import { app, BrowserWindow, ipcMain, Menu } from 'electron'
import path from 'path'
import { execFile, spawn, type ChildProcess } from 'child_process'
import { promisify } from 'util'

const exec = promisify(execFile)

let pullProcess: ChildProcess | null = null

// Electron GUI apps on macOS don't inherit the shell PATH
const PATH = ['/opt/homebrew/bin', '/usr/local/bin', process.env.PATH].join(':')
const env = { ...process.env, PATH }

function createWindow() {
  const win = new BrowserWindow({
    width: 1100,
    height: 700,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  win.once('ready-to-show', () => win.show())

  const menu = Menu.buildFromTemplate([
    {
      label: app.name,
      submenu: [{ role: 'quit' }],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
  ])
  Menu.setApplicationMenu(menu)

  if (process.env.NODE_ENV === 'development') {
    win.loadURL('http://localhost:5173')
    win.webContents.openDevTools()
  } else {
    win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

// Shell helpers — run colima/docker CLI commands
async function run(cmd: string, args: string[]): Promise<string> {
  const { stdout } = await exec(cmd, args, { env })
  return stdout
}

function parseJsonLines(output: string): any[] {
  return output.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let i = -1
  let val = bytes
  do { val /= 1024; i++ } while (val >= 1024 && i < units.length - 1)
  return `${val.toFixed(1)} ${units[i]}`
}

// Colima VM management
ipcMain.handle('colima-list', async () => {
  try {
    const out = await run('colima', ['list', '--json'])
    if (!out.trim()) return []
    return parseJsonLines(out).map((vm) => ({
      ...vm,
      memory: formatBytes(vm.memory),
      disk: formatBytes(vm.disk),
    }))
  } catch {
    return []
  }
})

ipcMain.handle('colima-start', async (_event, profile?: string) => {
  const args = ['start']
  if (profile && profile !== 'default') args.push('--profile', profile)
  return run('colima', args)
})

ipcMain.handle('colima-stop', async (_event, profile?: string) => {
  const args = ['stop']
  if (profile && profile !== 'default') args.push('--profile', profile)
  return run('colima', args)
})

ipcMain.handle('colima-delete', async (_event, profile: string) => {
  const args = ['delete', '--force']
  if (profile && profile !== 'default') args.push('--profile', profile)
  return run('colima', args)
})

ipcMain.handle('colima-status', async (_event, profile?: string) => {
  try {
    const args = ['status', '--json']
    if (profile && profile !== 'default') args.push('--profile', profile)
    const out = await run('colima', args)
    return JSON.parse(out)
  } catch {
    return null
  }
})

// Docker container management (talks to the Docker socket Colima provides)
ipcMain.handle('docker-ps', async () => {
  try {
    const out = await run('docker', ['ps', '-a', '--format', '{{json .}}'])
    return out.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
  } catch {
    return null // docker not ready
  }
})

ipcMain.handle('docker-images', async () => {
  try {
    const out = await run('docker', ['images', '--format', '{{json .}}'])
    return out.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
  } catch {
    return null // docker not ready
  }
})

ipcMain.handle('docker-stats', async () => {
  try {
    const out = await run('docker', ['stats', '--no-stream', '--format', '{{json .}}'])
    return Object.fromEntries(
      parseJsonLines(out).map((s) => [s.ID, { cpu: s.CPUPerc, mem: s.MemUsage }])
    )
  } catch {
    return null
  }
})

ipcMain.handle('docker-inspect', async (_event, id: string) => {
  try {
    const out = await run('docker', ['inspect', id])
    return JSON.parse(out)[0]
  } catch {
    return null
  }
})

ipcMain.handle('docker-pull', async (_event, image: string) => {
  return new Promise<string>((resolve, reject) => {
    pullProcess = spawn('docker', ['pull', image], { env })
    let output = ''
    pullProcess.stdout?.on('data', (data) => { output += data })
    pullProcess.stderr?.on('data', (data) => { output += data })
    pullProcess.on('close', (code) => {
      pullProcess = null
      if (code === 0) resolve(output)
      else reject(new Error(output || `Pull failed with code ${code}`))
    })
    pullProcess.on('error', (err) => {
      pullProcess = null
      reject(err)
    })
  })
})

ipcMain.handle('docker-pull-cancel', () => {
  if (pullProcess) {
    pullProcess.kill()
    pullProcess = null
  }
})

ipcMain.handle('docker-start', async (_event, id: string) => {
  return run('docker', ['start', id])
})

ipcMain.handle('docker-stop', async (_event, id: string) => {
  return run('docker', ['stop', id])
})

ipcMain.handle('docker-rm', async (_event, id: string) => {
  return run('docker', ['rm', id])
})

ipcMain.handle('docker-rmi', async (_event, id: string) => {
  return run('docker', ['rmi', id])
})

ipcMain.handle('docker-logs', async (_event, id: string, tail: number = 100) => {
  return run('docker', ['logs', '--tail', String(tail), id])
})

app.whenReady().then(createWindow)

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})
