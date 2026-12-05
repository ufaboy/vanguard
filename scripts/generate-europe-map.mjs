import fs from 'node:fs';
import path from 'node:path';

const BASE_URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/';
const OUTPUT_PATH = path.resolve('site/src/data/europe-map.json');

const BOUNDS = {
  minLon: -11.5,
  maxLon: 25.5,
  minLat: 35.0,
  maxLat: 58.5,
};

function roundCoord(n) {
  return Math.round(n * 100) / 100;
}

function getBbox(pts) {
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lon, lat] of pts) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return { minLon, maxLon, minLat, maxLat };
}

function intersectsBounds(pts, b) {
  const box = getBbox(pts);
  return !(box.maxLon < b.minLon || box.minLon > b.maxLon || box.maxLat < b.minLat || box.minLat > b.maxLat);
}

function perpDistance(pt, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  if (dx === 0 && dy === 0) {
    return Math.hypot(pt[0] - a[0], pt[1] - a[1]);
  }
  const t = ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / (dx * dx + dy * dy);
  const px = a[0] + t * dx;
  const py = a[1] + t * dy;
  return Math.hypot(pt[0] - px, pt[1] - py);
}

function douglasPeucker(pts, tol) {
  if (pts.length <= 2) return pts;
  let maxDist = 0;
  let idx = 0;
  const end = pts.length - 1;
  for (let i = 1; i < end; i++) {
    const d = perpDistance(pts[i], pts[0], pts[end]);
    if (d > maxDist) {
      maxDist = d;
      idx = i;
    }
  }
  if (maxDist > tol) {
    const left = douglasPeucker(pts.slice(0, idx + 1), tol);
    const right = douglasPeucker(pts.slice(idx), tol);
    return left.slice(0, -1).concat(right);
  }
  return [pts[0], pts[end]];
}

function simplifyRing(ring, tol) {
  const simplified = douglasPeucker(ring, tol).map(([lon, lat]) => [roundCoord(lon), roundCoord(lat)]);
  const deduped = [];
  for (const pt of simplified) {
    const prev = deduped[deduped.length - 1];
    if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) {
      deduped.push(pt);
    }
  }
  if (deduped.length > 2) {
    const first = deduped[0];
    const last = deduped[deduped.length - 1];
    if (first[0] === last[0] && first[1] === last[1]) {
      deduped.pop();
    }
  }
  return deduped;
}

function simplifyLine(line, tol) {
  const simplified = douglasPeucker(line, tol).map(([lon, lat]) => [roundCoord(lon), roundCoord(lat)]);
  const deduped = [];
  for (const pt of simplified) {
    const prev = deduped[deduped.length - 1];
    if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) {
      deduped.push(pt);
    }
  }
  return deduped;
}

function clipLineToBounds(pts, b) {
  // Split into contiguous segments where at least one endpoint is near/inside bounds
  const pad = 2.0;
  const padded = {
    minLon: b.minLon - pad,
    maxLon: b.maxLon + pad,
    minLat: b.minLat - pad,
    maxLat: b.maxLat + pad,
  };
  const inside = ([lon, lat]) =>
    lon >= padded.minLon && lon <= padded.maxLon && lat >= padded.minLat && lat <= padded.maxLat;

  const segments = [];
  let curr = [];
  for (let i = 0; i < pts.length; i++) {
    const pt = pts[i];
    const prev = i > 0 ? pts[i - 1] : null;
    if (inside(pt) || (prev && inside(prev))) {
      if (curr.length === 0 && prev) curr.push(prev);
      curr.push(pt);
    } else if (curr.length >= 2) {
      segments.push(curr);
      curr = [];
    } else {
      curr = [];
    }
  }
  if (curr.length >= 2) segments.push(curr);
  return segments;
}

function resolveIso(props) {
  const eh = props.ISO_A2_EH;
  if (eh && eh !== '-99') return eh;
  const a2 = props.ISO_A2;
  if (a2 && a2 !== '-99') return a2;
  const a3 = props.ADM0_A3 || props.ISO_A3;
  const a3Map = {
    FRA: 'FR',
    NOR: 'NO',
    KOS: 'XK',
  };
  return a3Map[a3] || a3 || props.NAME || 'XX';
}

async function fetchJson(filename) {
  const url = `${BASE_URL}${filename}`;
  console.log(`Fetching ${url}...`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function main() {
  const [countriesGeo, riversGeo, lakesGeo] = await Promise.all([
    fetchJson('ne_50m_admin_0_countries.geojson'),
    fetchJson('ne_50m_rivers_lake_centerlines.geojson'),
    fetchJson('ne_50m_lakes.geojson'),
  ]);

  const countries = [];
  for (const feat of countriesGeo.features) {
    const geom = feat.geometry;
    if (!geom) continue;
    const rawPolys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
    const polys = [];

    for (const poly of rawPolys) {
      const outer = poly[0];
      if (!outer || !intersectsBounds(outer, BOUNDS)) continue;
      const box = getBbox(outer);
      if (box.maxLon - box.minLon < 0.08 && box.maxLat - box.minLat < 0.08) continue;

      const simplifiedOuter = simplifyRing(outer, 0.035);
      if (simplifiedOuter.length < 3) continue;
      polys.push(simplifiedOuter);
    }

    if (polys.length > 0) {
      countries.push({
        iso: resolveIso(feat.properties || {}),
        name: feat.properties?.NAME || '',
        polys,
      });
    }
  }

  const rivers = [];
  for (const feat of riversGeo.features) {
    const scalerank = feat.properties?.scalerank ?? 10;
    if (scalerank > 6) continue;
    const geom = feat.geometry;
    if (!geom) continue;
    const rawLines = geom.type === 'LineString' ? [geom.coordinates] : geom.type === 'MultiLineString' ? geom.coordinates : [];
    for (const line of rawLines) {
      if (!intersectsBounds(line, BOUNDS)) continue;
      for (const seg of clipLineToBounds(line, BOUNDS)) {
        const simplified = simplifyLine(seg, 0.04);
        if (simplified.length >= 2) {
          rivers.push(simplified);
        }
      }
    }
  }

  const lakes = [];
  for (const feat of lakesGeo.features) {
    const scalerank = feat.properties?.scalerank ?? 10;
    const geom = feat.geometry;
    if (!geom) continue;
    const rawPolys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
    for (const poly of rawPolys) {
      const outer = poly[0];
      if (!outer || !intersectsBounds(outer, BOUNDS)) continue;
      const box = getBbox(outer);
      const span = Math.max(box.maxLon - box.minLon, box.maxLat - box.minLat);
      if (scalerank > 6 && span < 0.14) continue;
      if (span < 0.1) continue;
      const simplified = simplifyRing(outer, 0.025);
      if (simplified.length >= 3) {
        lakes.push(simplified);
      }
    }
  }

  const payload = {
    source: 'Natural Earth 1:50m (Public Domain)',
    bounds: BOUNDS,
    countries,
    rivers,
    lakes,
  };

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  const json = JSON.stringify(payload);
  fs.writeFileSync(OUTPUT_PATH, json, 'utf8');

  const isos = countries.map((c) => c.iso).sort();
  console.log(`Wrote ${OUTPUT_PATH} (${(Buffer.byteLength(json, 'utf8') / 1024).toFixed(1)} KB)`);
  console.log(`Countries (${countries.length}): ${isos.join(', ')}`);
  console.log(`Rivers: ${rivers.length} segments, Lakes: ${lakes.length} polygons`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
