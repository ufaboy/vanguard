/** Contract "Black Box": find the recorder before the carrier loads it (see index.js). */
import { N_ } from '../../../i18n/index.js';

export default {
  id: 'contract-black-box',
  category: 'contract',
  profile: 'contract',
  title: N_('Black Box'),
  objective: N_('Follow the beacon or intercept the carrier. Recover the recorder and return to the southern landing zone.'),
  maps: ['contract-black-box'],
  reward: { credits: 4000 },
  assets: { enemies: ['SCOUT', 'JAMMER', 'STEALTH', 'HOVER', 'ARMOR'] },
  entry: () => import('./index.js'),
};
