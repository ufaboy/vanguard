/** Contract "The Flood": tow assets to the dike while the water rises (see index.js). */
import { N_ } from '../../../i18n/index.js';

export default {
  id: 'contract-the-flood',
  category: 'contract',
  profile: 'contract',
  title: N_('The Flood'),
  objective: N_('Tow at least three assets to the dike. Use pumps and sluices to drain flooded streets.'),
  maps: ['contract-the-flood'],
  reward: { credits: 4000, objectives: { cargo: 1500 } },
  assets: { enemies: ['STANDARD', 'SCOUT', 'SAPPER', 'HOVER', 'BOSS_HYDRA'] },
  entry: () => import('./index.js'),
};
