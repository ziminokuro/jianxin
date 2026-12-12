import { createHash } from 'node:crypto'
export function offlineShell() {
  return {
    name: 'jianxin-offline-shell',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const assets = Object.keys(bundle)
        .filter((file) => /\.(html|js|css)$/.test(file))
        .map((file) => '/' + file)
      const files = [
        ...assets,
        '/icon-192.png',
        '/icon-512.png',
        '/mark.svg',
        '/manifest.webmanifest',
      ]
      const version = createHash('sha256').update(files.join('|')).digest('hex').slice(0, 12)
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: `
const cacheName='jianxin-shell-${version}';
const shell=${JSON.stringify(files)};
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(shell)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('jianxin-shell-') && k!==cacheName).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET' || url.origin!==self.location.origin)return;
  const key=event.request.mode==='navigate' && url.pathname==='/'?'/index.html':url.pathname;
  if(shell.includes(key))event.respondWith(caches.open(cacheName).then(async cache=>(await cache.match(key)) || fetch(event.request)));
});`,
      })
    },
  }
}
