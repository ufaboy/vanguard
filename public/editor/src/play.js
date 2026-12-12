import { t } from '../../src/i18n/index.js';
import { library } from './storage.js';
import { portableMap } from './portable.js';
import { normalizeMapDefinition, SECTORS } from '../../src/game/levels.js';
import { TankGameEngine } from '../../src/game/engine/engineCore.js';
import { GameStatus } from '../../src/game/types.js';

const status = document.getElementById('status');
const back = document.getElementById('back');
const id = new URLSearchParams(location.search).get('id');
const inWorkshop = new URLSearchParams(location.search).has('workshop');
back.textContent = '← ' + (inWorkshop ? t('Workshop') : t('Map Editor'));
back.onclick = () => location.replace((inWorkshop ? '/workshop/?id=' : '/editor/?id=') + encodeURIComponent(id || ''));
document.getElementById('restart').onclick = () => location.reload();

function update(snapshot) {
  const labels = {
    [GameStatus.VICTORY]: t('Victory'),
    [GameStatus.GAME_OVER]: t('Defeat'),
    [GameStatus.PAUSED]: t('Paused'),
    [GameStatus.PLAYING]: '♥ ' + snapshot.playerHp + '   ·   ✦ ' + snapshot.kills,
  };
  status.textContent = labels[snapshot.status] || '…';
}

try {
  const record = await library.get(id);
  const map = portableMap(record.map);
  document.getElementById('name').textContent = map.name;
  // Only this standalone document sees the temporary sector.
  const index = SECTORS.length;
  SECTORS.push(normalizeMapDefinition(map, index));
  const engine = new TankGameEngine(document.getElementById('battle'), update, {
    persistence: false,
    deferInitialLoad: true,
  });
  await engine.waitForSectorModels(index);
  engine.loadSector(index, true);
} catch (error) {
  console.error(error);
  status.textContent = t('Invalid or unsupported map');
}
