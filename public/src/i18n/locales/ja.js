/**
 * Japanese (ja) UI dictionary: English source string → Japanese translation.
 * Split by area; `tests/i18n.test.js` checks that every source key is covered.
 */
import ui from './ja/ui.js';
import banners from './ja/banners.js';
import catalog from './ja/catalog.js';
import maps from './ja/maps.js';
import campaign from './ja/campaign.js';

export default Object.freeze({ ...maps, ...campaign, ...catalog, ...banners, ...ui });
