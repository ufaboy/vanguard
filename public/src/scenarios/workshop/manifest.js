/**
 * Workshop: the default scenario for maps from the map editor and the Workshop library. They are
 * not listed by ID; the registry returns this manifest for every custom map.
 */
import { N_ } from '../../i18n/index.js';

export default {
  id: 'workshop',
  category: 'workshop',
  profile: 'workshop',
  title: N_('Workshop'),
  maps: [],
  entry: () => import('./index.js'),
};
