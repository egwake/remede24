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
<title>${esc(title)} | REMÈDE24</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="REMÈDE24">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(img)}">
<meta property="og:url" content="${esc(`${base}/a/${id}`)}">
<meta name="twitter:card" content="summary_large_image">
<meta http-equiv="refresh" content="0;url=${esc(target)}">
</head><body><a href="${esc(target)}">Lire l'article sur REMÈDE24</a>
<script>location.replace(${JSON.stringify(target)});</script></body></html>`);
    }

    // Photo de l'article, renvoyée comme vraie image (WhatsApp et Facebook en ont besoin)
    m = u.pathname.match(/^\/img\/([A-Za-z0-9]+)\/?$/);
    if (m) {
      // Photo complète d'abord ; à défaut, la vignette enregistrée avec l'article
      let data = await firstPhoto(m[1]);
      if (!data) {
        const art = await getDoc(`articles/${m[1]}`);
        data = art && art.fields && art.fields.thumb ? art.fields.thumb.stringValue : null;
      }
      const mm = data && data.match(/^data:(image\/[a-z+]+);base64,(.*)$/);
      if (!mm) { res.writeHead(302, { Location: `${SITE}/icon-512.png` }); return res.end(); }
      res.writeHead(200, { 'Content-Type': mm[1], 'Cache-Control': 'public, max-age=86400' });
      return res.end(Buffer.from(mm[2], 'base64'));
    }

    res.writeHead(302, { Location: SITE });
    res.end();
  } catch (e) {
    res.writeHead(302, { Location: SITE });
    res.end();
  }
});

server.listen(process.env.PORT || 10000);
