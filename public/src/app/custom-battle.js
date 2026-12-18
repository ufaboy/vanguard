import { library } from '../../editor/src/storage.js';
import { portableMap } from '../../editor/src/portable.js';
import { applyWaves, wavesFromMap } from '../../editor/src/waves.js';
import { normalizeMapDefinition, SECTORS } from '../game/levels.js';
import { isLocalDevHost } from '../game/campaign.js';

// Register one local sector in this document only, before the Battlefield loader starts.
export async function loadCustomBattle(params) {
  const id = params.get('customMap');
  let map;
  // Local scenario previews keep the authored ID and encounters. User imports stay portable.
  const preview = isLocalDevHost() && ['draft:linz-danube-steelworks', 'draft:marseille-old-port'].includes(id);
  const draftPath = preview ? `maps/drafts/${id.slice('draft:'.length)}.json` : null;
  if (preview) {
    const response = await fetch(new URL('../../' + draftPath, import.meta.url));
    if (!response.ok) throw new Error('Missing scenario draft');
    map = await response.json();
  } else {
    const record = id && await library.get(id);
    if (!record) throw new Error('Missing Workshop map');
    map = portableMap(record.map);
  }
  // Only the playable copy gets the default scout. Keep the editor's boss selection.
  if (!map.enemies) {
    const waves = wavesFromMap(map);
    waves.list.push({ edges: ['north', 'west', 'east', 'south'], delaySec: 0, enemies: { scout: 1 } });
    applyWaves(map, waves);
  }
  const index = SECTORS.length;
  const sector = normalizeMapDefinition(map, index);
  sector.isCustomMap = true;
  SECTORS.push(sector);
  const fromEditor = preview || params.get('from') === 'editor';
  const returnUrl = preview
    ? '/editor/?map=/public/' + draftPath
    : (fromEditor ? '/editor/?id=' : '/workshop?id=') + encodeURIComponent(id);
  return { index, fromEditor, returnUrl };
}
