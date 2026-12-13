/** Campaign: sectors campaign-01 … campaign-38. Runs on the legacy engine path (migrates last). */
import { N_ } from '../../i18n/index.js';

const CAMPAIGN_SECTOR_COUNT = 38;

export default {
  id: 'campaign',
  category: 'campaign',
  profile: 'campaign',
  title: N_('CAMPAIGN'),
  maps: Array.from({ length: CAMPAIGN_SECTOR_COUNT }, (_, i) => `campaign-${String(i + 1).padStart(2, '0')}`),
};
