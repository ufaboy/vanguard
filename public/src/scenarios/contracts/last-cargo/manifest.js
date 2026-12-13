/** Contract "Last Cargo": recon and tow raid with decoy containers (see index.js). */
import { N_ } from '../../../i18n/index.js';

export default {
  id: 'contract-last-cargo',
  category: 'contract',
  profile: 'contract',
  title: N_('Last Cargo'),
  objective: N_('Find the 3 real cargo containers, tow them to the barge and avoid the booby-trapped decoys'),
  maps: ['contract-last-cargo'],
  reward: { credits: 4000, objectives: { cargo: 1500, manifest: 500 } },
  assets: { enemies: ['STANDARD', 'SCOUT', 'ENGINEER', 'HOWITZER', 'HOVER', 'ARMOR', 'JAMMER', 'STRIKER'] },
  entry: () => import('./index.js'),
};
