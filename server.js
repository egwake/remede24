// Service de partage REMÈDE24 : renvoie une page avec le titre et la photo de l'article,
// puis redirige le visiteur vers le site. Lit seulement les articles publiés (règles Firestore).
const http = require('http');

const PROJECT = 'remede24';
const KEY = 'AIzaSyC5d3oEhRDJ3ce7EwvuhAxBXdMgZh1SLBI';
const SITE = 'https://remede24.onrender.com';
const API = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function getDoc(path) {
  const sep = path.includes('?') ? '&' : '?';
  const r = await fetch(`${API}/${path}${sep}key=${KEY}`);
  if (!r.ok) return null;
  return r.json();
}

// Première photo de l'article : nouvelle méthode (sous-collection) puis ancienne (champ imgs)
async function firstPhoto(id) {
  const list = await getDoc(`photos/${id}/p?pageSize=1`);
  const first = list && list.documents && list.documents[0];
  if (first && first.fields && first.fields.d) return first.fields.d.stringValue;
  const legacy = await getDoc(`photos/${id}`);
  const f = legacy && legacy.fields;
  if (f && f.imgs && f.imgs.arrayValue && f.imgs.arrayValue.values && f.imgs.arrayValue.values[0]) return f.imgs.arrayValue.values[0].stringValue;
  if (f && f.img) return f.img.stringValue;
  return null;
}

// Image de l'article, mise en cache une heure pour répondre vite aux robots (WhatsApp, Facebook)
const imgCache = new Map();
async function articleImage(id) {
  const hit = imgCache.get(id);
  if (hit && Date.now() - hit.t < 3600000) return hit;
  let data = await firstPhoto(id);
  if (!data) {
    const art = await getDoc(`articles/${id}`);
    data = art && art.fields && art.fields.thumb ? art.fields.thumb.stringValue : null;
  }
  const mm = data && data.match(/^data:(image\/[a-z+]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!mm) return null;
  const out = { type: mm[1], buf: Buffer.from(mm[2].replace(/\s/g, ''), 'base64'), t: Date.now() };
  imgCache.set(id, out);
  return out;
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    const base = `https://${req.headers.host}`;

    // Page de partage d'un article
    let m = u.pathname.match(/^\/a\/([A-Za-z0-9]+)\/?$/);
    if (m) {
      const id = m[1];
      const doc = await getDoc(`articles/${id}`);
      if (!doc || !doc.fields) { res.writeHead(302, { Location: SITE }); return res.end(); }
      const f = doc.fields;
      const title = (f.t && f.t.stringValue) || 'REMÈDE24';
      const desc = (f.r && f.r.stringValue) || 'REMÈDE24, média congolais d\'information.';
      const img = `${base}/img/${id}`;
      const target = `${SITE}/#/a/${id}`;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} | REMÈDE24</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="REMÈDE24">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(img)}">
<meta property="og:url" content="${esc(`${base}/a/${id}`)}">
<meta name="twitter:card" content="summary_large_image">
<style>body{margin:0;font-family:system-ui,Arial,sans-serif;background:#f7f8fb;color:#14213d}main{max-width:640px;margin:0 auto;background:#fff;min-height:100vh}header{background:#0a2a5e;color:#fff;padding:14px 16px;font:700 20px Georgia,serif}header span{color:#f5c400}img{display:block;width:100%;height:auto}.c{padding:16px}h1{font:600 24px Georgia,serif;margin:0 0 10px}p{font-size:16px;line-height:1.5;margin:0 0 18px}a.b{display:inline-block;background:#1e6fd9;color:#fff;text-decoration:none;padding:12px 18px;border-radius:6px;font-weight:600}</style>
</head><body><main><header>REMÈDE<span>24</span></header><img src="${esc(img)}" alt="${esc(title)}"><div class="c"><h1>${esc(title)}</h1><p>${esc(desc)}</p><a class="b" href="${esc(target)}">Lire l'article</a></div></main></body></html>`);
    }

    // Photo de l'article, renvoyée comme vraie image (WhatsApp et Facebook en ont besoin)
    m = u.pathname.match(/^\/img\/([A-Za-z0-9]+)\/?$/);
    if (m) {
      let img = null;
      try { img = await articleImage(m[1]); } catch (e) { img = null; }
      if (img) {
        res.writeHead(200, { 'Content-Type': img.type, 'Content-Length': img.buf.length, 'Cache-Control': 'public, max-age=3600' });
        return res.end(img.buf);
      }
      // Pas de photo : le logo du site est renvoyé directement, sans redirection
      const logo = await fetch(`${SITE}/icon-512.png`).then(r => r.arrayBuffer()).catch(() => null);
      if (logo) { res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': logo.byteLength }); return res.end(Buffer.from(logo)); }
      res.writeHead(404);
      return res.end();
    }

    res.writeHead(302, { Location: SITE });
    res.end();
  } catch (e) {
    res.writeHead(302, { Location: SITE });
    res.end();
  }
});

server.listen(process.env.PORT || 10000);
