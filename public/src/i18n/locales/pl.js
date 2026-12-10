/**
 * Polish (pl) UI dictionary: English source string → Polish translation.
 * Split by area; every source key in `scripts/i18n-keys.mjs` is covered.
 */
import ui from './pl/ui.js';
import banners from './pl/banners.js';
import catalog from './pl/catalog.js';
import maps from './pl/maps.js';
import campaign from './pl/campaign.js';

export default Object.freeze({ ...maps, ...campaign, ...catalog, ...banners, ...ui });
