/**
 * Korean dictionary for the static pages built by Astro (site/src/pages -> /ko/...).
 * Keys are the English text of the source page with collapsed whitespace (HTML entities kept);
 * `pnpm run build:site` fails on any text that still needs a translation.
 */
import common from './ko/common.mjs';
import info from './ko/info.mjs';
import modes from './ko/modes.mjs';
import guides from './ko/guides.mjs';

export default {
  ...common,
  ...info,
  ...modes,
  ...guides,
};
