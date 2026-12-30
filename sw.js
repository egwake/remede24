// Service worker REMÈDE24 : mise en cache de la coque du site pour un chargement rapide et une ouverture hors connexion.
// Les données (Firebase, Cloudinary, polices, etc.) ne sont jamais mises en cache : elles viennent toujours du réseau.
const CACHE='remede24-v2';
const SHELL=['/','/index.html','/manifest.json','/icon-192.png','/icon-512.png'];

self.addEventListener('install',e=>{
  e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()));
});

self.addEventListener('activate',e=>{
  e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});

self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  // Uniquement les fichiers du site lui-même
  if(url.origin!==self.location.origin)return;
  // Pages du site : réseau d'abord, copie locale si hors connexion
  if(req.mode==='navigate'){
    e.respondWith(fetch(req).then(r=>{const copy=r.clone();caches.open(CACHE).then(c=>c.put('/index.html',copy));return r}).catch(()=>caches.match('/index.html')));
    return;
  }
  // Autres fichiers (icônes, manifeste) : cache d'abord
  e.respondWith(caches.match(req).then(hit=>hit||fetch(req)));
});
