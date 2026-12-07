/**
 * Japanese dictionary for the static pages built by Astro (site/src/pages -> /ja/...).
 * Keys are the English text of the source page with collapsed whitespace (HTML entities kept);
 * `pnpm run build:site` fails on any text that still needs a translation.
 */
import common from './ja/common.mjs';
import info from './ja/info.mjs';
import modes from './ja/modes.mjs';
import guides from './ja/guides.mjs';

export default {
  ...common,
  ...info,
  ...modes,
  ...guides,
};
