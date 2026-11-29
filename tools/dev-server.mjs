// Tiny static server for local preview. Sends no-store so an edit is always
// what you see on reload — the app itself needs no server beyond plain static
// hosting (that's the point of GitHub Pages).
//
//   node tools/dev-server.mjs [port]

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize, dirname, resolve, relative } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const STUDIO = process.argv.includes('--studio');
const PORT = Number(process.argv[2]) || (STUDIO ? 47321 : 47322);
const PASSWORD = process.env.LIT_STUDIO_PASSWORD || '';
if (STUDIO && PASSWORD.length < 12) {
  console.error('Choose a Studio password of at least 12 characters. Use tools/start-studio.sh.');
  process.exit(1);
}
const expected = Buffer.from('Basic ' + Buffer.from('owner:' + PASSWORD).toString('base64'));
function authenticated(req) {
  const supplied = Buffer.from(req.headers.authorization || '');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}


const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  // Published pictures are WebP, book covers can be JPEG, and the Paper Cake
  // faces are woff2. Served as octet-stream these silently fail to render or
  // load locally while working perfectly on GitHub Pages -- which makes a
  // local check worse than no check at all.
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

createServer(async (req, res) => {
  try {
    if (!['localhost:' + PORT, '127.0.0.1:' + PORT].includes(req.headers.host)) {
      res.writeHead(403).end('Forbidden host'); return;
    }
    if (STUDIO && !authenticated(req)) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Diana private studio", charset="UTF-8"', 'Cache-Control': 'no-store' }).end('Studio login required'); return;
    }
    if (req.url === '/__owner_studio') {
      res.writeHead(STUDIO ? 200 : 404, {'Content-Type':'application/json', 'Cache-Control':'no-store'}).end(JSON.stringify({studio:STUDIO})); return;
    }
    const url = new URL(req.url, `http://localhost:${PORT}`);
    let path = decodeURIComponent(url.pathname);
    if (path.endsWith('/')) path += 'index.html';

    // Keep requests inside the project directory.
    const resolved = resolve(ROOT, '.' + path);
    const rel = relative(ROOT, resolved);
    if (rel.startsWith('..') || !/^(?:index\.html|sw\.js|manifest\.webmanifest|(?:js|css|assets|icons|data)\/[^.].*)$/.test(rel) || rel.split('/').some(part=>part.startsWith('.'))) {
      res.writeHead(403).end('Forbidden');
      return;
    }

    if (rel.startsWith('data/') && !['data/published.json','data/published-theme.css'].includes(rel)) {
      res.writeHead(403).end('Forbidden'); return;
    }
    if (!STUDIO && (rel === 'data/published.json' || rel === 'data/published-theme.css' || rel.startsWith('assets/published/'))) {
      const snapshot = JSON.parse(await readFile(join(ROOT, 'data', 'published.json'), 'utf8'));
      if (snapshot.publicPrivacyVersion !== 1) { res.writeHead(403).end('Generate the privacy-filtered public snapshot first'); return; }
    }
    const info = await stat(resolved);
    const file = info.isDirectory()
      ? await readFile(join(resolved, 'index.html'))
      : await readFile(resolved);

    res.writeHead(200, {
      'Content-Type': TYPES[extname(resolved)] || 'application/octet-stream',
      'Cache-Control': 'no-store, must-revalidate',
    });
    res.end(file);
  } catch (_) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('Not found');
  }
}).listen(PORT, '127.0.0.1', () => {
  console.log(`${STUDIO ? 'Private Studio' : 'Public preview'}: http://localhost:${PORT}`);
});
