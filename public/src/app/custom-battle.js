import { library } from '../../editor/src/storage.js';
import { portableMap } from '../../editor/src/portable.js';
import { normalizeMapDefinition, SECTORS } from '../game/levels.js';

// Register one local sector in this document only, before the Battlefield loader starts.
export async function loadCustomBattle(params) {
  const id = params.get('customMap');
  const record = id && await library.get(id);
  if (!record) throw new Error('Missing Workshop map');
  const map = portableMap(record.map);
  const index = SECTORS.length;
  const sector = normalizeMapDefinition({ ...map, completionReward: { credits: 0 } }, index);
  sector.isCustomMap = true;
  SECTORS.push(sector);
  const fromEditor = params.get('from') === 'editor';
  const returnUrl = (fromEditor ? '/editor/?id=' : '/workshop/?id=') + encodeURIComponent(id);
  return { index, fromEditor, returnUrl };
}
