/** Survival "Paris: Last Stand": endless armored waves against central Paris (see index.js). */
import { N_ } from '../../i18n/index.js';

export default {
  id: 'survival-paris-last-stand',
  category: 'survival',
  profile: 'survival',
  title: N_('Paris: Last Stand'),
  objective: N_('Hold central Paris against endless armored waves from every side. Rearm at the field garage and survive as long as you can.'),
  maps: ['survival-paris-last-stand'],
  rules: { fieldRearm: 'survival', noVictoryShot: true, airDropRepairKits: 1 },
  assets: { enemies: ['SCOUT', 'STANDARD', 'SAPPER'] },
  entry: () => import('./index.js'),
};
