// Top-down schematic of the player tank for the Garage. Every component tier and
// installed module redraws its own part, so upgrades are visible on the blueprint.
// Coordinates live in a 220×380 viewBox: hull centre x = 110, front of the tank is up.

const clampTier = value => Math.max(1, Math.min(5, Number(value) || 1));

const TRACK_WIDTH = [22, 24, 26, 27, 28];
const HULL_LEFT = 58;
const HULL_RIGHT = 162;

function trackX(chassisTier) {
  const w = TRACK_WIDTH[chassisTier - 1];
  return { w, left: HULL_LEFT - w, right: HULL_RIGHT };
}

function chassisPart(t) {
  const { w, left, right } = trackX(t);
  const spacing = [28, 24, 20, 18, 16][t - 1];
  const segments = t >= 5 ? [[96, 196], [204, 304]] : [[96, 304]];
  let out = '';
  for (const x of [left, right]) {
    const outerX = x === left ? x : x + w - 3;
    for (const [y0, y1] of segments) {
      out += `<rect x="${x}" y="${y0}" width="${w}" height="${y1 - y0}" rx="4" />`;
      for (let y = y0 + 12; y < y1 - 8; y += spacing) {
        out += t === 1
          ? `<line x1="${x + 3}" y1="${y}" x2="${x + w - 3}" y2="${y}" class="bp-tank-detail" />`
          : `<polyline points="${x + 3},${y + 3} ${x + w / 2},${y - 2} ${x + w - 3},${y + 3}" class="bp-tank-detail" />`;
      }
      if (t >= 3) {
        const r = w / 2 - 4;
        out += `<circle cx="${x + w / 2}" cy="${y0 + r + 3}" r="${r}" class="bp-tank-detail" />`;
        out += `<circle cx="${x + w / 2}" cy="${y1 - r - 3}" r="${r}" class="bp-tank-detail" />`;
      }
      if (t >= 4) {
        out += `<rect x="${outerX}" y="${y0 + 6}" width="3" height="${y1 - y0 - 12}" class="bp-tank-detail" />`;
      }
    }
    if (t >= 5) {
      out += `<line x1="${x + w / 2}" y1="192" x2="${x + w / 2}" y2="208" class="bp-tank-detail" />`;
      out += `<circle cx="${x + w / 2}" cy="200" r="4" class="bp-tank-turret" />`;
    }
  }
  return out;
}

function frameHullPart(t) {
  let out = '<polygon points="62,100 158,100 162,126 162,296 58,296 58,126" />';
  if (t >= 3) {
    out += '<polygon points="68,130 152,130 152,290 68,290" class="bp-tank-frame" />';
    out += '<polygon points="58,126 72,126 58,142" class="bp-tank-detail" />';
    out += '<polygon points="162,126 148,126 162,142" class="bp-tank-detail" />';
    out += '<polygon points="58,296 72,296 58,282" class="bp-tank-detail" />';
    out += '<polygon points="162,296 148,296 162,282" class="bp-tank-detail" />';
  }
  if (t >= 4) {
    for (const [a, b] of [[60, 68], [152, 160]]) {
      const pts = [];
      for (let y = 144, i = 0; y <= 236; y += 12, i++) pts.push(`${i % 2 ? b : a},${y}`);
      out += `<polyline points="${pts.join(' ')}" class="bp-tank-detail" />`;
    }
  }
  out += '<polygon points="64,100 156,100 144,124 76,124" class="bp-tank-detail" />';
  out += '<rect x="98" y="108" width="24" height="10" rx="2" class="bp-tank-detail" />';
  return out;
}

function frameFrontPart(t) {
  if (t >= 5) {
    return '<polygon points="56,99 164,99 158,86 62,86" class="bp-tank-turret" />'
      + '<line x1="70" y1="92" x2="150" y2="92" class="bp-tank-detail" />'
      + '<rect x="64" y="297" width="92" height="6" rx="1.5" class="bp-tank-turret" />';
  }
  if (t >= 2) {
    return '<polyline points="64,99 64,90 156,90 156,99" />'
      + '<line x1="90" y1="90" x2="90" y2="99" class="bp-tank-detail" />'
      + '<line x1="130" y1="90" x2="130" y2="99" class="bp-tank-detail" />';
  }
  return '';
}

function engineDeckPart(t) {
  let out = '<rect x="72" y="240" width="76" height="42" rx="3" class="bp-tank-detail" />';
  if (t === 1 || t === 2) {
    for (const y of [250, 259, 268, 276]) out += `<line x1="80" y1="${y}" x2="140" y2="${y}" class="bp-tank-detail" />`;
  }
  if (t === 3) {
    out += '<rect x="76" y="244" width="30" height="34" rx="2" class="bp-tank-detail" />';
    out += '<rect x="114" y="244" width="30" height="34" rx="2" class="bp-tank-detail" />';
    for (const cx of [91, 129]) {
      out += `<circle cx="${cx}" cy="261" r="11" class="bp-tank-detail" />`;
      out += `<line x1="${cx - 8}" y1="261" x2="${cx + 8}" y2="261" class="bp-tank-detail" /><line x1="${cx}" y1="253" x2="${cx}" y2="269" class="bp-tank-detail" />`;
    }
  }
  const turbine = (cx, r) => {
    let g = `<circle cx="${cx}" cy="261" r="${r}" class="bp-tank-turret" /><circle cx="${cx}" cy="261" r="${r * 0.35}" class="bp-tank-detail" />`;
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i;
      g += `<line x1="${(cx + Math.cos(a) * r * 0.35).toFixed(1)}" y1="${(261 + Math.sin(a) * r * 0.35).toFixed(1)}" x2="${(cx + Math.cos(a) * r * 0.9).toFixed(1)}" y2="${(261 + Math.sin(a) * r * 0.9).toFixed(1)}" class="bp-tank-detail" />`;
    }
    return g;
  };
  if (t === 4) out += turbine(110, 16) + '<rect x="90" y="285" width="40" height="7" rx="2" class="bp-tank-detail" />';
  if (t === 5) out += turbine(90, 14) + turbine(130, 14) + '<rect x="76" y="285" width="68" height="7" rx="2" class="bp-tank-detail" />';
  if (t === 2 || t === 3) {
    out += '<circle cx="70" cy="289" r="4" class="bp-tank-turret" /><circle cx="150" cy="289" r="4" class="bp-tank-turret" />';
  }
  return out;
}

function armorHullPart(t, chassisTier) {
  if (t < 2) return '';
  const { w, left, right } = trackX(chassisTier);
  let out = '';
  for (const x of [left - 3, right + w - 4]) {
    out += `<rect x="${x}" y="104" width="7" height="192" rx="1.5" class="bp-tank-turret" />`;
    for (const y of [152, 200, 248]) out += `<line x1="${x}" y1="${y}" x2="${x + 7}" y2="${y}" class="bp-tank-detail" />`;
    if (t >= 5) {
      for (let y = 110; y < 292; y += 12) out += `<rect x="${x + 1.5}" y="${y}" width="4" height="7" class="bp-tank-detail" />`;
    }
  }
  if (t >= 3) {
    for (const x of [70, 82, 128, 140]) {
      for (const y of [104, 113]) out += `<rect x="${x}" y="${y}" width="10" height="7" rx="1" class="bp-tank-detail" />`;
    }
  }
  if (t >= 4) {
    out += '<rect x="62" y="304" width="96" height="12" rx="1" class="bp-tank-frame" />';
    for (let x = 70; x < 158; x += 8) out += `<line x1="${x}" y1="304" x2="${x}" y2="316" class="bp-tank-detail" />`;
  }
  return out;
}

function armorTurretPart(t) {
  let out = '';
  if (t >= 4) {
    out += '<polygon points="72,136 100,136 100,142 76,142 66,168 62,166" class="bp-tank-turret" />';
    out += '<polygon points="148,136 120,136 120,142 144,142 154,168 158,166" class="bp-tank-turret" />';
  }
  if (t >= 2) {
    out += '<polygon points="76,142 100,142 100,148 71,162" class="bp-tank-turret" />';
    out += '<polygon points="144,142 120,142 120,148 149,162" class="bp-tank-turret" />';
  }
  if (t >= 3) {
    for (const x of [80, 88, 126, 134]) out += `<rect x="${x}" y="143.5" width="6" height="4" class="bp-tank-detail" />`;
  }
  if (t >= 5) {
    out += '<rect x="61" y="194" width="9" height="12" rx="1.5" class="bp-tank-turret" /><line x1="63" y1="200" x2="68" y2="200" class="bp-tank-detail" />';
    out += '<rect x="150" y="194" width="9" height="12" rx="1.5" class="bp-tank-turret" /><line x1="152" y1="200" x2="157" y2="200" class="bp-tank-detail" />';
  }
  return out;
}

function cannonPart(t) {
  const len = [96, 106, 116, 124, 120][t - 1];
  const bw = [10, 12, 13, 14, 10][t - 1];
  const tip = 144 - len;
  const offsets = t >= 5 ? [-8, 8] : [0];
  let out = t >= 5
    ? '<rect x="88" y="136" width="44" height="14" rx="2" class="bp-tank-turret" />'
    : '<rect x="97" y="137" width="26" height="12" rx="2" class="bp-tank-turret" />';
  for (const off of offsets) {
    const cx = 110 + off;
    out += `<rect x="${cx - bw / 2}" y="${tip}" width="${bw}" height="${len}" rx="2" class="bp-tank-turret" />`;
    if (t >= 2) out += `<rect x="${cx - bw / 2 - 3}" y="${Math.round(tip + len * 0.42)}" width="${bw + 6}" height="18" rx="2" class="bp-tank-turret" />`;
    if (t >= 3) out += `<rect x="${cx - bw / 2 - 4}" y="${tip - 4}" width="${bw + 8}" height="11" rx="2" class="bp-tank-turret" />`;
    if (t >= 4) {
      for (const k of [0.2, 0.3, 0.72, 0.82]) {
        const y = Math.round(tip + len * k);
        out += `<line x1="${cx - bw / 2}" y1="${y}" x2="${cx + bw / 2}" y2="${y}" class="bp-tank-detail" />`;
      }
    }
  }
  return out;
}

const RADAR_X = 132;
const RADAR_Y = 198;

function radarPart(t) {
  const x = RADAR_X;
  const y = RADAR_Y;
  if (t === 1) {
    return `<circle cx="${x}" cy="${y}" r="4" class="bp-tank-turret" /><line x1="${x}" y1="${y}" x2="${x + 9}" y2="${y - 9}" class="bp-tank-detail" />`;
  }
  if (t === 2) {
    return `<rect x="${x - 9}" y="${y - 3}" width="18" height="6" rx="1.5" class="bp-tank-turret" /><circle cx="${x}" cy="${y}" r="2.5" class="bp-tank-detail" />`;
  }
  if (t === 3) {
    return `<rect x="${x - 10}" y="${y - 8}" width="20" height="16" rx="1.5" class="bp-tank-turret" />`
      + `<line x1="${x - 3}" y1="${y - 8}" x2="${x - 3}" y2="${y + 8}" class="bp-tank-detail" /><line x1="${x + 4}" y1="${y - 8}" x2="${x + 4}" y2="${y + 8}" class="bp-tank-detail" /><line x1="${x - 10}" y1="${y}" x2="${x + 10}" y2="${y}" class="bp-tank-detail" />`;
  }
  if (t === 4) {
    return `<circle cx="${x}" cy="${y}" r="10" class="bp-tank-turret" /><circle cx="${x}" cy="${y}" r="5.5" class="bp-tank-detail" /><circle cx="${x}" cy="${y}" r="1.8" class="bp-tank-detail" />`;
  }
  return `<path d="M ${x - 22} ${y - 18} A 28 28 0 0 1 ${x + 22} ${y - 18}" class="bp-tank-frame" />`
    + `<ellipse cx="${x}" cy="${y}" rx="15" ry="10" class="bp-tank-turret" />`
    + `<line x1="${x - 15}" y1="${y}" x2="${x + 15}" y2="${y}" class="bp-tank-detail" /><circle cx="${x}" cy="${y}" r="3" class="bp-tank-detail" />`;
}

function modulesPart({ aps, atgm, smoke }) {
  let out = '';
  if (aps) {
    for (const [x, y] of [[62, 128], [151, 128], [62, 278], [151, 278]]) {
      out += `<rect x="${x}" y="${y}" width="7" height="7" rx="1" class="bp-tank-turret" /><circle cx="${x + 3.5}" cy="${y + 3.5}" r="1.4" class="bp-tank-detail" />`;
    }
  }
  if (atgm) {
    out += '<rect x="76" y="194" width="16" height="18" rx="2" class="bp-tank-turret" /><circle cx="81" cy="199" r="2.6" class="bp-tank-detail" /><circle cx="87" cy="199" r="2.6" class="bp-tank-detail" /><line x1="78" y1="206" x2="90" y2="206" class="bp-tank-detail" />';
  }
  if (smoke) {
    for (const [x, y] of [[62, 172], [61, 179], [62, 186], [158, 172], [159, 179], [158, 186]]) {
      out += `<circle cx="${x}" cy="${y}" r="2.6" class="bp-tank-turret" />`;
    }
  }
  return out;
}

/** Cannon anchor follows the barrel: twin barrels leave the centreline empty. */
export function blueprintCannonAnchorX(cannonTier) {
  return clampTier(cannonTier) >= 5 ? 102 : 110;
}

export const BLUEPRINT_RADAR_ANCHOR = Object.freeze({ cx: RADAR_X, cy: RADAR_Y });

/**
 * Tank drawing for `svg.garage-blueprint-svg`.
 * @param {Record<string, number>} upgrades installed tier per track (1..5)
 * @param {{ aps?: boolean, atgm?: boolean, smoke?: boolean }} modules installed optional modules
 * @param {{ selected?: string, faults?: Record<string, unknown> }} state selected / faulted tracks
 */
export function renderBlueprintTank(upgrades, modules = {}, { selected = '', faults = {} } = {}) {
  const tier = key => clampTier(upgrades?.[key]);
  const part = (key, body) => {
    if (!body) return '';
    const cls = `${key === selected ? 'is-active' : ''} ${faults?.[key] ? 'is-faulted' : ''}`.trim();
    return `<g class="bp-part bp-part-${key} ${cls}">${body}</g>`;
  };
  return `
    <g class="bp-tank">
      ${part('chassis', chassisPart(tier('chassis')))}
      ${part('armor', armorHullPart(tier('armor'), tier('chassis')))}
      ${part('frame', frameHullPart(tier('frame')))}
      ${part('frame', frameFrontPart(tier('frame')))}
      ${part('engine', engineDeckPart(tier('engine')))}
      <g class="bp-part bp-part-turret">
        <polygon points="76,142 144,142 154,168 146,216 74,216 66,168" class="bp-tank-turret" />
        <circle cx="94" cy="178" r="10" class="bp-tank-detail" />
      </g>
      ${part('armor', armorTurretPart(tier('armor')))}
      ${part('modules', modulesPart(modules))}
      ${part('cannon', cannonPart(tier('cannon')))}
      ${part('radar', radarPart(tier('radar')))}
    </g>
  `;
}
