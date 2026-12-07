/**
 * Korean (ko) UI dictionary: English source string → Korean translation.
 * Split by area; `tests/i18n.test.js` checks that every source key is covered.
 */
import ui from './ko/ui.js';
import banners from './ko/banners.js';
import catalog from './ko/catalog.js';
import maps from './ko/maps.js';
import campaign from './ko/campaign.js';

export default Object.freeze({ ...maps, ...campaign, ...catalog, ...banners, ...ui });
