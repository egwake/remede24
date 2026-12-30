// Service de partage REMÈDE24 : page complète de l'article (photos, vidéos, titre, chapeau, texte,
// rubrique, signature) et aperçus pour WhatsApp, Facebook, etc. Lit seulement les articles publiés.
const http = require('http');

const PROJECT = 'remede24';
const KEY = 'AIzaSyC5d3oEhRDJ3ce7EwvuhAxBXdMgZh1SLBI';
const SITE = 'https://remede24.onrender.com';
const API = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function getDoc(path) {
  const sep = path.includes('?') ? '&' : '?';
  const r = await fetch(`${API}/${path}${sep}key=${KEY}`);
  if (!r.ok) return null;
  return r.json();
}

// Valeur Firestore (format REST) lue en texte, nombre ou liste
function fv(f, k) {
  const x = f && f[k];
  if (!x) return undefined;
  if ('stringValue' in x) return x.stringValue;
  if ('integerValue' in x) return Number(x.integerValue);
  if ('doubleValue' in x) return x.doubleValue;
  if ('arrayValue' in x) return (x.arrayValue.values || []).map(v => v.stringValue).filter(Boolean);
  return undefined;
}

// Toutes les photos d'un article : sous-collection, puis ancien champ imgs, puis vignette
const photoCache = new Map();
async function articlePhotos(id) {
  const hit = photoCache.get(id);
  if (hit && Date.now() - hit.t < 3600000) return hit.list;
  let list = [];
  const sub = await getDoc(`photos/${id}/p?pageSize=100`);
  if (sub && sub.documents) list = sub.documents.map(d => d.fields && d.fields.d && d.fields.d.stringValue).filter(Boolean);
  if (!list.length) {
    const legacy = await getDoc(`photos/${id}`);
    const f = legacy && legacy.fields;
    if (f && f.imgs && f.imgs.arrayValue) list = (f.imgs.arrayValue.values || []).map(v => v.stringValue).filter(Boolean);
    else if (f && f.img) list = [f.img.stringValue];
  }
  if (!list.length) {
    const art = await getDoc(`articles/${id}`);
    const t = art && art.fields && art.fields.thumb && art.fields.thumb.stringValue;
    if (t) list = [t];
  }
  photoCache.set(id, { t: Date.now(), list });
  return list;
}

// Données d'image (data:image/...;base64,...) décodées
function decode(dataUrl) {
  const mm = dataUrl && dataUrl.match(/^data:(image\/[a-z+]+);base64,([A-Za-z0-9+/=\s]+)$/);
  return mm ? { type: mm[1], buf: Buffer.from(mm[2].replace(/\s/g, ''), 'base64') } : null;
}

// Identifiant YouTube d'un lien, s'il y en a un
function ytId(u) {
  const m = u.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/);
  return m ? m[1] : null;
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    const base = `https://${req.headers.host}`;

    // Image d'un article : /img/ID (première photo) ou /img/ID/N (photo numéro N)
    let m = u.pathname.match(/^\/img\/([A-Za-z0-9]+)(?:\/(\d+))?\/?$/);
    if (m) {
      const list = await articlePhotos(m[1]).catch(() => []);
      const img = decode(list[Number(m[2] || 0)]) || decode(list[0]);
      if (img) {
        res.writeHead(200, { 'Content-Type': img.type, 'Content-Length': img.buf.length, 'Cache-Control': 'public, max-age=3600' });
        return res.end(img.buf);
      }
      // Pas de photo : le logo du site, renvoyé directement
      const logo = await fetch(`${SITE}/icon-512.png`).then(r => r.arrayBuffer()).catch(() => null);
      if (logo) { res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': logo.byteLength }); return res.end(Buffer.from(logo)); }
      res.writeHead(404);
      return res.end();
    }

    // Page complète d'un article
    m = u.pathname.match(/^\/a\/([A-Za-z0-9]+)\/?$/);
    if (m) {
      const id = m[1];
      const doc = await getDoc(`articles/${id}`);
      if (!doc || !doc.fields) {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Article introuvable | REMÈDE24</title></head><body><p>Cet article est introuvable.</p><p><a href="${SITE}">Retour au site REMÈDE24</a></p></body></html>`);
      }
      const f = doc.fields;
      const title = fv(f, 't') || 'REMÈDE24';
      const chapeau = fv(f, 'r') || '';
      const body = fv(f, 'b') || '';
      const rub = fv(f, 'c') || '';
      const sig = fv(f, 'a') || 'La Rédaction';
      const ms = fv(f, 'd');
      const dateTxt = ms ? new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
      const photos = await articlePhotos(id).catch(() => []);
      let vids = fv(f, 'vids') || [];
      if (!vids.length && fv(f, 'v')) vids = [fv(f, 'v')];

      const pageUrl = `${base}/a/${id}`;
      const img = `${base}/img/${id}`;
      const desc = `${rub} · ${sig}${chapeau ? ' — ' + chapeau : ''}`.slice(0, 200);
      const paras = body.split(/\n+/).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('');
      const gallery = photos.length
        ? `<div class="gal">${photos.map((_, i) => `<img src="${esc(`${base}/img/${id}/${i}`)}" alt="${esc(title)}" loading="lazy">`).join('')}</div>`
        : '';
      const vidHtml = vids.map(v => {
        const yt = ytId(v);
        if (yt) return `<div class="vid"><iframe src="https://www.youtube.com/embed/${yt}" title="Vidéo" allowfullscreen loading="lazy"></iframe></div>`;
        if (/\.(mp4|webm|mov)(\?|$)|res\.cloudinary\.com/i.test(v)) return `<div class="vid"><video controls playsinline preload="metadata" src="${esc(v)}"></video></div>`;
        return `<p><a href="${esc(v)}" rel="noopener">▶ Voir la vidéo</a></p>`;
      }).join('');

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
<meta property="og:url" content="${esc(pageUrl)}">
<meta name="twitter:card" content="summary_large_image">
<style>
body{margin:0;font-family:system-ui,Arial,sans-serif;background:#f1f3f8;color:#14213d}
main{max-width:720px;margin:0 auto;background:#fff;min-height:100vh}
header{background:#0a2a5e;color:#fff;padding:14px 16px;font:700 20px Georgia,serif;border-bottom:4px solid #f5c400}
header span{color:#f5c400}
.c{padding:16px}
.rub{display:inline-block;background:#f5c400;color:#0a2a5e;font:600 12px system-ui;padding:3px 10px;border-radius:4px;text-transform:uppercase}
h1{font:600 26px/1.25 Georgia,serif;margin:12px 0 8px;color:#0a2a5e}
.meta{font-size:13px;color:#5f6b7a;margin:0 0 12px}
.chapeau{font-size:17px;font-weight:600;line-height:1.5;margin:0 0 16px}
.gal{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:0 0 16px}
.gal img{width:100%;height:110px;object-fit:cover;border-radius:6px}
.gal img:first-child{grid-column:1/-1;height:auto;aspect-ratio:16/9}
.vid{margin:0 0 16px}
.vid iframe,.vid video{width:100%;aspect-ratio:16/9;border:0;border-radius:6px;background:#000}
.body p{font-size:17px;line-height:1.7;margin:0 0 14px}
.sig{font-size:14px;font-style:italic;color:#5f6b7a;margin:18px 0}
a.b{display:inline-block;background:#1e6fd9;color:#fff;text-decoration:none;padding:12px 18px;border-radius:6px;font-weight:600}
</style></head><body><main>
<header>REMÈDE<span>24</span></header>
<div class="c">
${rub ? `<span class="rub">${esc(rub)}</span>` : ''}
<h1>${esc(title)}</h1>
<p class="meta">${esc(dateTxt)}</p>
${chapeau ? `<p class="chapeau">${esc(chapeau)}</p>` : ''}
${gallery}
${vidHtml}
<div class="body">${paras}</div>
<p class="sig">Par ${esc(sig)}</p>
<a class="b" href="${esc(`${SITE}/#/a/${id}`)}">Voir sur le site REMÈDE24</a>
</div></main></body></html>`);
    }

    res.writeHead(302, { Location: SITE });
    res.end();
  } catch (e) {
    res.writeHead(302, { Location: SITE });
    res.end();
  }
});

server.listen(process.env.PORT || 10000);
