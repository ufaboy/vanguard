/** Contract "Dead Man’s Train": escort a brakeless train around a switchable loop (see index.js). */
import { N_ } from '../../../i18n/index.js';

export default {
  id: 'contract-dead-mans-train',
  category: 'contract',
  profile: 'contract',
  title: N_('Dead Man’s Train'),
  objective: N_('Protect the train until the brakes are repaired. Keep SW-3 off the station spur.'),
  maps: ['contract-dead-mans-train'],
  reward: { credits: 4000 },
  assets: { enemies: ['SCOUT', 'ENGINEER', 'STANDARD', 'HOWITZER', 'HOVER', 'SAPPER', 'STRIKER', 'ARMOR'] },
  entry: () => import('./index.js'),
};
