/** Contract "The Italian Job": the Phase 3 pilot and the reference scenario (see index.js). */
import { N_ } from '../../../i18n/index.js';

export default {
  id: 'contract-italian-job',
  category: 'contract',
  profile: 'contract',
  title: N_('The Italian Job'),
  objective: N_('Lure the Mammoth to the vault. Tow gold to the quay and extract with at least one crate.'),
  maps: ['contract-italian-job'],
  reward: { credits: 4000, medalMultiplier: { 2: 1.25, 3: 1.5 }, objectives: { cargo: 1500 } },
  assets: { enemies: ['SCOUT', 'STANDARD', 'ARMOR', 'HOVER', 'JAMMER', 'STRIKER', 'HOWITZER', 'BOSS_MAMMOTH'] },
  entry: () => import('./index.js'),
};
