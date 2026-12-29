const cacheName='saldo-entry-v1';
self.addEventListener('install',event=>event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(['/offline.html','/offline-entry.js','/offline.css'])).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(url.origin!==self.location.origin||event.request.method!=='GET')return;
 if(event.request.mode==='navigate'&&['/','/index.html'].includes(url.pathname)){
  event.respondWith(fetch(event.request).catch(()=>caches.match('/offline.html')));
 }else if(['/offline.css','/offline-entry.js'].includes(url.pathname)){
  event.respondWith(caches.match(url.pathname).then(file=>file||fetch(event.request)));
 }
});
