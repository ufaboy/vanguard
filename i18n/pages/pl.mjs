/**
 * Polish dictionary for the static pages built by Astro (site/src/pages -> /pl/...).
 * Keys are the English text of the source page with collapsed whitespace (HTML entities kept);
 * `pnpm run build:site` fails on any text that still needs a translation.
 */
import common from './pl/common.mjs';
import info from './pl/info.mjs';
import modes from './pl/modes.mjs';
import guides from './pl/guides.mjs';

export default {
  ...common,
  ...info,
  ...modes,
  ...guides,
};
