/** Contract "Vltava Rail Escort": the first scenario on the runtime (Phase 2 skeleton contract). */
import { N_ } from '../../../i18n/index.js';

export default {
  id: 'contract-vltava-rail-escort',
  category: 'contract',
  profile: 'contract',
  title: N_('Vltava Rail Escort'),
  objective: N_('Escort IRON EXPRESS and clear all ambush waves'),
  maps: ['contract-vltava-rail-escort'],
  reward: { credits: 250 },
  entry: () => import('./index.js'),
};
