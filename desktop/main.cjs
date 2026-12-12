const { app, BrowserWindow, dialog, ipcMain, net, protocol, session, shell } = require('electron')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')

const home = 'jianxin://localhost/'
let window
let local

app.setName('Jianxin')
app.setAppUserModelId('chat.jianxin.relay')
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'jianxin',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
])

async function startLocal() {
  const port = Number(process.env.JIANXIN_PORT || 8787)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('JIANXIN_PORT 无效')
  const address = 'http://127.0.0.1:' + port
  // Keep the desktop instance private and separate from any standalone relay.
  for (const name of ['OWNER_TOKEN', 'ALLOWED_ORIGINS', 'BOT_MEDIA_DIR', 'BARK_URL', 'NTFY_URL'])
    delete process.env[name]
  Object.assign(process.env, {
    HOST: '127.0.0.1',
    PORT: String(port),
    PUBLIC_URL: address,
    DATA_DIR: join(app.getPath('userData'), 'data'),
  })
  await import('../server/main.mjs')
  const { ownerToken } = await import('../server/store.mjs')
  return { address, key: ownerToken }
}

async function launch() {
  const dist = join(__dirname, '..', 'dist')
  protocol.handle('jianxin', ({ url }) => {
    const { host, pathname } = new URL(url)
    if (host !== 'localhost' || !/^\/(?:assets\/)?[\w.-]*$/.test(pathname))
      return new Response(null, { status: 404 })
    return net.fetch(
      pathToFileURL(join(dist, pathname === '/' ? 'index.html' : pathname.slice(1))).href,
    )
  })
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (!details.url.startsWith(home)) return callback({})
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' https: wss: http://127.0.0.1:* ws://127.0.0.1:* http://localhost:* ws://localhost:* http://[::1]:* ws://[::1]:*; font-src 'self' data:; img-src 'self' https: http: blob: data:; media-src https: http: blob:; object-src 'none'; frame-src 'none'; base-uri 'none'",
        ],
      },
    })
  })
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) =>
    callback(permission === 'clipboard-sanitized-write'),
  )
  ipcMain.handle('open-local', async (event) => {
    if (
      event.sender !== window.webContents ||
      event.senderFrame !== window.webContents.mainFrame ||
      event.senderFrame.url !== home
    )
      throw Error('无效的请求来源')
    try {
      local ??= startLocal()
      return await local
    } catch (err) {
      console.error(err)
      return {
        error:
          err.code === 'EADDRINUSE'
            ? '本机端口已被占用。请关闭占用端口的服务后重启间信，或直接登录已有服务器。'
            : '本机服务启动失败，请检查数据目录权限和端口设置后重启。',
      }
    }
  })
  window = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 780,
    minHeight: 600,
    backgroundColor: '#eff2eb',
    show: false,
    icon: join(dist, 'icon-192.png'),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
    },
  })
  window.removeMenu()
  const contents = window.webContents
  function external(url) {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {})
  }
  contents.setWindowOpenHandler(({ url }) => {
    external(url)
    return { action: 'deny' }
  })
  contents.on('will-navigate', (event, url) => {
    event.preventDefault()
    external(url)
  })
  window.once('ready-to-show', () => window.show())
  await window.loadURL(home)
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  app.on('window-all-closed', () => app.quit())
  app
    .whenReady()
    .then(launch)
    .catch((err) => {
      dialog.showErrorBox('间信启动失败', err.message)
      app.quit()
    })
}
