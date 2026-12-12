// Cross-build a standalone Windows x64 ZIP on Windows, Linux or macOS.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import AdmZip from 'adm-zip'
import { NtExecutable, NtExecutableResource, Resource, Data } from 'resedit'

const electron = '45.7.0'
const name = 'electron-v' + electron + '-win32-x64.zip'
const sha256 = '911cf1d9f6f0af55971f53a3e316b5c22706eaba6c54095f976446932c3cfd82'
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const output = 'Jianxin-' + version + '-windows-x64'
const local = process.env.ELECTRON_ZIP
async function download() {
  const res = await fetch(
    'https://github.com/electron/electron/releases/download/v' + electron + '/' + name,
  )
  if (!res.ok) throw Error('Electron download HTTP ' + res.status)
  return Buffer.from(await res.arrayBuffer())
}
const bytes = local ? readFileSync(local) : await download()
if (createHash('sha256').update(bytes).digest('hex') !== sha256)
  throw Error('Electron archive checksum mismatch: ' + name)
const archive = new AdmZip(bytes)
const exe = NtExecutable.from(archive.readFile('electron.exe'), { ignoreCert: true })
const resources = NtExecutableResource.from(exe)
const icon = readFileSync('public/icon-192.png')
for (const group of Resource.IconGroupEntry.fromEntries(resources.entries))
  Resource.IconGroupEntry.replaceIconsForResource(resources.entries, group.id, group.lang, [
    Data.RawIconItem.from(icon, 192, 192, 32),
  ])
for (const info of Resource.VersionInfo.fromEntries(resources.entries)) {
  for (const translation of info.getAllLanguagesForStringValues()) {
    info.setFileVersion(version, translation.lang)
    info.setProductVersion(version, translation.lang)
    info.setStringValues(translation, {
      FileDescription: '间信',
      ProductName: '间信',
      InternalName: 'Jianxin',
      OriginalFilename: 'Jianxin.exe',
      CompanyName: 'Jianxin contributors',
      LegalCopyright: 'Copyright 2026 Jianxin contributors',
    })
  }
  info.outputToResourceEntries(resources.entries)
}
resources.outputResource(exe)
archive.deleteFile('electron.exe')
archive.deleteFile('resources/default_app.asar')
archive.addFile('Jianxin.exe', Buffer.from(exe.generate()))

// Only include the runtime files. Never archive the project directory or local data.
const app = 'resources/app/'
archive.addFile(
  app + 'package.json',
  Buffer.from(
    JSON.stringify({
      name: 'jianxin',
      productName: 'Jianxin',
      version,
      main: 'desktop/main.cjs',
      type: 'module',
    }),
  ),
)
archive.addLocalFolder('dist', app + 'dist')
archive.addLocalFolder('node_modules/ws', app + 'node_modules/ws')
for (const file of [
  'desktop/main.cjs',
  'desktop/preload.cjs',
  'server/main.mjs',
  'server/relay.mjs',
  'server/store.mjs',
  'server/protocol.mjs',
  'server/media.mjs',
  'examples/chat-agent.mjs',
])
  archive.addFile(app + file, readFileSync(file))
archive.addFile('Jianxin-LICENSE.txt', readFileSync('LICENSE'))
archive.addFile('README.md', readFileSync('README.md'))
for (const image of ['desktop.png', 'login.png']) archive.addLocalFile('docs/' + image, 'docs')
archive.addFile(
  'Run-Agent.cmd',
  Buffer.from(
    [
      '@echo off',
      'setlocal',
      'set "ELECTRON_RUN_AS_NODE=1"',
      '"%~dp0Jianxin.exe" "%~dp0resources\\app\\examples\\chat-agent.mjs"',
      '',
    ].join('\r\n'),
  ),
)
mkdirSync('release', { recursive: true })
const file = join('release', output + '.zip')
writeFileSync(file, archive.toBuffer())
console.log(file)
