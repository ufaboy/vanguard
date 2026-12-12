#!/usr/bin/env node
/**
 * Local dev server for editor and dev tools on port 3001.
 * Serves static files from the repository root and provides POST /api/save-map
 * to write map JSON files directly into public/maps/ without browser FS API issues.
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAPS_ROOT = path.resolve(ROOT, 'public', 'maps');
const PORT = Number(process.env.PORT) || 3001;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.ktx2': 'image/ktx2',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

function isLocalWrite(req) {
  const host = req.headers.host;
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host)
    && req.headers.origin === 'http://' + host
    && req.headers['content-type']?.split(';')[0] === 'application/json';
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function resolveMapTarget(relPath, fileName) {
  const cleanRel = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  let candidate;
  if (cleanRel.startsWith('public/maps/')) {
    candidate = path.resolve(ROOT, cleanRel);
  } else if (cleanRel.startsWith('maps/')) {
    candidate = path.resolve(ROOT, 'public', cleanRel);
  } else if (cleanRel) {
    candidate = path.resolve(MAPS_ROOT, cleanRel);
  } else {
    candidate = path.resolve(MAPS_ROOT, path.basename(String(fileName || 'custom-map.json')));
  }
  const normalizedMaps = MAPS_ROOT.endsWith(path.sep) ? MAPS_ROOT : MAPS_ROOT + path.sep;
  if (!candidate.startsWith(normalizedMaps) || !candidate.endsWith('.json')) {
    return null;
  }
  return candidate;
}

const server = http.createServer(async (req, res) => {
  try {
    const urlPath = (req.url || '/').split('?')[0];

    if (req.method === 'POST' && urlPath === '/api/save-map') {
      if (!isLocalWrite(req)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      const raw = await readBody(req);
      const { relPath, fileName, jsonText } = JSON.parse(raw);
      if (typeof jsonText !== 'string' || jsonText.length < 2) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Empty JSON payload' }));
        return;
      }
      JSON.parse(jsonText); // validate JSON
      const target = resolveMapTarget(relPath, fileName);
      if (!target) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Target must be a .json inside public/maps/' }));
        return;
      }
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, jsonText, 'utf8');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, path: path.relative(ROOT, target).replace(/\\/g, '/') }));
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      res.end('Method Not Allowed');
      return;
    }

    const decoded = decodeURIComponent(urlPath).replace(
      /^\/(editor|vendor|models|audio|src|images|maps)(?=\/|$)/, '/public/$1'
    );
    let filePath = path.resolve(ROOT, decoded.replace(/^\/+/, ''));
    if (!filePath.startsWith(ROOT)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    const stat = await fs.stat(filePath).catch(() => null);
    if (stat?.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }
    const data = await fs.readFile(filePath).catch(() => null);
    if (!data) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    const body = filePath === path.join(ROOT, 'public/editor/index.html')
      ? data.toString('utf8').replace('<body>', '<body data-producer data-save-url="/api/save-map">')
      : data;
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: err?.message || String(err) }));
  }
});

server.listen(PORT, () => {
  console.log(`Producer server listening on http://localhost:${PORT} (maps save API enabled)`);
});
