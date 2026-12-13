// Draw directly from the compact map tuples. No WebGL context or asset downloads.
const colors = {
  road: '#727f81', deep_water: '#246387', ice: '#97d8e4', sand: '#c1a56e', stone: '#83847c',
  grass: '#53785a', swamp: '#476458', trench: '#443c34', snow: '#ced9dd', gravel: '#777461',
  mud: '#82674c', pavers: '#96938c', oil: '#242832', ash: '#424649', rail: '#3c424b',
};
const objects = {
  house1: '#ddcba3', house2: '#c1bca9', brick: '#c67e60', concrete: '#a0adba', forest: '#275640',
  bridge: '#b7945f', rail_bridge: '#9b856c', enemy_base: '#e85652', container: '#c29053',
  locomotive: '#414752', boxes: '#d29555', crater: '#29282b', barrel: '#be6251', rubble: '#988e7c',
  water_tower: '#97bdd3', hedgehog: '#343a41', rail_car: '#977459',
};

function marker(ctx, x, y, color, radius) {
  ctx.fillStyle = color;
  ctx.strokeStyle = '#0e2029';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x, y - radius);
  ctx.lineTo(x + radius, y);
  ctx.lineTo(x, y + radius);
  ctx.lineTo(x - radius, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

export function drawPreview(canvas, map) {
  const ctx = canvas.getContext('2d');
  const size = canvas.width;
  const unit = size / 40;
  ctx.fillStyle = map ? '#515e60' : '#132935';
  ctx.fillRect(0, 0, size, size);
  for (const [layer, inset] of [[colors, 0], [objects, 1]]) {
    for (const [type, color] of Object.entries(layer)) {
      for (const [r, c, h = 1, w = 1] of map?.terrain[type] || []) {
        ctx.fillStyle = color;
        ctx.fillRect(c * unit + inset, r * unit + inset, w * unit - 2 * inset, h * unit - 2 * inset);
        if (inset) {
          ctx.fillStyle = '#ffffff42';
          ctx.fillRect(c * unit + 1, r * unit + 1, w * unit - 2, 2);
        }
      }
    }
  }
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = i % 5 ? '#0d1a2333' : '#b4d7d52e';
    ctx.fillRect(i * unit, 0, 1, size);
    ctx.fillRect(0, i * unit, size, 1);
  }
  if (!map) {
    ctx.strokeStyle = '#67e8ce66';
    ctx.lineWidth = 2;
    for (const radius of [68, 135, 202, 269]) {
      ctx.beginPath();
      ctx.arc(320, 320, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(320, 320);
    ctx.arc(320, 320, 269, -1.1, -.48);
    ctx.closePath();
    ctx.fillStyle = '#5eead423';
    ctx.fill();
    marker(ctx, 468, 216, '#5eead4', 11);
    marker(ctx, 222, 406, '#ffbd55', 11);
    return;
  }
  for (const type of ['landmark', 'structure', 'prop', 'fixed_object', 'powerup']) {
    for (const [, r, c] of map.terrain[type] || []) {
      const big = type === 'landmark' || type === 'structure';
      marker(ctx, c * unit + 8, r * unit + 8, big ? '#ffd07e' : '#d3e4e8', big ? 12 : 6);
    }
  }
  for (const cell of [map.baseCell, map.playerSpawnCell]) {
    marker(ctx, cell.col * unit + 8, cell.row * unit + 8, '#61ffda', 12);
  }
}
