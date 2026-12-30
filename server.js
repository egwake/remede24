// Service de partage REMÈDE24 : fournit titre, résumé et image aux aperçus (WhatsApp, Facebook, X…)
const http = require('http');
const SITE = (process.env.SITE_URL || 'https://remede24.onrender.com').replace(/\/$/, '');
const KEY = 'AIzaSyC5d3oEhRDJ3ce7EwvuhAxBXdMgZh1SLBI'; // clé web publique, la même que dans index.html
const DB = 'https://firestore.googleapis.com/v1/projects/remede24/databases/(default)/documents/';

const get = async path => {
  const r = await fetch(DB + path + (path.includes('?') ? '&' : '?') + 'key=' + KEY, { signal: AbortSignal.timeout(8000) });
  return r.ok ? r.json() : null;
};
const str = (f, k) => f?.[k]?.stringValue || '';
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const videos = a => [...(a.vids?.arrayValue?.values || []).map(v => v.stringValue), str(a, 'v')].filter(Boolean);

function dataImage(d) {
  const m = /^data:(image\/[\w+.-]+);base64,(.+)$/.exec(d || '');
  return m && { type: m[1], body: Buffer.from(m[2], 'base64') };
}

// Mémoire de 5 minutes : la 2e demande (et les suivantes) répond immédiatement
const memo = new Map();
async function cached(key, make) {
  const hit = memo.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const value = await make();
  if (value) {
    if (memo.size >= 200) memo.delete(memo.keys().next().value);
    memo.set(key, { value, until: Date.now() + 300000 });
  }
  return value;
}

// Largeur et hauteur d'une image JPEG (aide WhatsApp à afficher le grand aperçu)
function jpegSize(b) {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xc3) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

// Image de l'aperçu : 1re photo, sinon vignette, sinon image de la vidéo, sinon logo
async function cover(id) {
  const p = await get(`photos/${id}/p?pageSize=1`);
  let img = dataImage(str(p?.documents?.[0]?.fields, 'd'));
  if (img) return img;
  const a = (await get('articles/' + id))?.fields;
  img = a && (dataImage(str(a, 'thumb')) || dataImage(str(a, 'img')));
  if (img) return img;
  for (const v of a ? videos(a) : []) {
    const yt = v.match(/(?:watch\?v=|shorts\/|embed\/|youtu\.be\/)([\w-]{11})/);
    if (yt) return { url: `https://img.youtube.com/vi/${yt[1]}/hqdefault.jpg` };
    if (v.includes('res.cloudinary.com')) return { url: v.replace('/upload/', '/upload/so_0,w_800/').replace(/\.\w+$/, '.jpg') };
  }
  const site = (await get('config/site'))?.fields;
  return dataImage(str(site?.S?.mapValue?.fields, 'logo'));
}

http.createServer(async (req, res) => {
  try {
    if (req.url === '/health') { res.writeHead(200); return res.end('ok'); }
    const m = req.url.match(/^\/(a|img)\/([\w-]+)/);
    if (!m) { res.writeHead(302, { Location: SITE }); return res.end(); }
    const [, kind, id] = m;
    if (kind === 'img') {
      const img = await cached('img' + id, () => cover(id));
      if (!img) { res.writeHead(404); return res.end(); }
      if (img.url) { res.writeHead(302, { Location: img.url }); return res.end(); }
      res.writeHead(200, { 'Content-Type': img.type, 'Content-Length': img.body.length, 'Cache-Control': 'public, max-age=300' });
      return res.end(img.body);
    }
    const a = await cached('art' + id, async () => (await get('articles/' + id))?.fields);
    if (!a) { res.writeHead(404); return res.end('Article introuvable'); }
    const base = 'https://' + req.headers.host;
    const target = `${SITE}/#/a/${id}`;
    const text = (str(a, 'r') || str(a, 'b')).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    const t = esc(str(a, 't')), d = esc(text.slice(0, 200));
    const img = await cached('img' + id, () => cover(id));
    const size = img?.body && jpegSize(img.body);
    const dims = size ? `<meta property="og:image:type" content="image/jpeg"><meta property="og:image:width" content="${size.w}"><meta property="og:image:height" content="${size.h}">` : '';
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>${t}</title>
<meta property="og:type" content="article"><meta property="og:site_name" content="REMÈDE24">
<meta property="og:title" content="${t}"><meta property="og:description" content="${d}">
<meta property="og:url" content="${base}/a/${id}"><meta property="og:image" content="${base}/img/${id}">${dims}
<meta name="twitter:card" content="summary_large_image"></head>
<body><a href="${esc(target)}">Lire l’article</a><script>location.replace(${JSON.stringify(target)})</script></body></html>`);
  } catch (e) {
    console.error(e);
    res.writeHead(500); res.end('Erreur');
  }
}).listen(process.env.PORT || 3000);
