/**
 * Build-time sitemap.xml generator for BATTLE TANK.
 * Emits all localized static pages, all campaign mission pages, all 4 Sector Boss pages,
 * and the English-only changelog, with hreflang alternates and git-derived <lastmod> dates.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  BOSS_SEO_PAGES,
  CAMPAIGN_SEO_MISSIONS,
  REPO_ROOT,
  STATIC_LOCALIZED_SLUGS,
} from '../data/seo-routes.js';
import { DEFAULT_LOCALE, HTML_LANG, LOCALES, pageUrl } from '../i18n/index.js';

const FALLBACK_DATE = new Date().toISOString().slice(0, 10);
const dateCache = new Map();

function lastCommitDate(relPaths) {
  const existing = relPaths.filter((rel) => fs.existsSync(path.join(REPO_ROOT, rel)));
  if (existing.length === 0) return FALLBACK_DATE;
  const cacheKey = existing.join('|');
  if (dateCache.has(cacheKey)) return dateCache.get(cacheKey);
  const res = spawnSync('git', ['log', '-1', '--format=%cs', '--', ...existing], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  const date = res.status === 0 ? res.stdout.trim() : '';
  const resolved = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : FALLBACK_DATE;
  dateCache.set(cacheKey, resolved);
  return resolved;
}

function localeDictFiles(locale) {
  if (locale === DEFAULT_LOCALE) return [];
  const dirName = locale === 'pt-br' ? 'pt-BR' : locale;
  return [`i18n/pages/${dirName}`, `i18n/pages/${dirName}.mjs`];
}

function staticPriority(slug, locale) {
  if (slug === '') return locale === DEFAULT_LOCALE ? '1.0' : '0.9';
  if (slug === 'privacy-policy' || slug === 'terms') return '0.4';
  return '0.8';
}

function renderAlternateLinks(slug) {
  const lines = LOCALES.map(
    (lang) => `    <xhtml:link rel="alternate" hreflang="${HTML_LANG[lang] ?? lang}" href="${pageUrl(slug, lang)}" />`,
  );
  lines.push(`    <xhtml:link rel="alternate" hreflang="x-default" href="${pageUrl(slug, DEFAULT_LOCALE)}" />`);
  return lines.join('\n');
}

function renderUrlEntry({ loc, lastmod, changefreq, priority, alternates = '' }) {
  const parts = [
    '  <url>',
    `    <loc>${loc}</loc>`,
    `    <lastmod>${lastmod}</lastmod>`,
    `    <changefreq>${changefreq}</changefreq>`,
    `    <priority>${priority}</priority>`,
  ];
  if (alternates) parts.push(alternates);
  parts.push('  </url>');
  return parts.join('\n');
}

export function GET() {
  const entries = [];

  // 1. Static localized pages (15 slugs × 8 locales)
  for (const slug of STATIC_LOCALIZED_SLUGS) {
    const pageFile = `site/src/pages/[...locale]/${slug || 'index'}.astro`;
    const alternates = renderAlternateLinks(slug);
    for (const locale of LOCALES) {
      const lastmod = lastCommitDate([pageFile, ...localeDictFiles(locale)]);
      entries.push(
        renderUrlEntry({
          loc: pageUrl(slug, locale),
          lastmod,
          changefreq: slug === '' ? 'weekly' : 'monthly',
          priority: staticPriority(slug, locale),
          alternates,
        }),
      );
    }
  }

  // 2. Campaign mission pages × 8 locales
  for (const mission of CAMPAIGN_SEO_MISSIONS) {
    const alternates = renderAlternateLinks(mission.routeSlug);
    for (const locale of LOCALES) {
      const lastmod = lastCommitDate([
        'site/src/pages/[...locale]/campaign/[mission].astro',
        'public/src/game/campaign.js',
        mission.mapFile,
        ...localeDictFiles(locale),
      ]);
      entries.push(
        renderUrlEntry({
          loc: pageUrl(mission.routeSlug, locale),
          lastmod,
          changefreq: 'monthly',
          priority: '0.7',
          alternates,
        }),
      );
    }
  }

  // 3. 4 Sector Boss pages × 8 locales
  for (const boss of BOSS_SEO_PAGES) {
    const alternates = renderAlternateLinks(boss.routeSlug);
    for (const locale of LOCALES) {
      const lastmod = lastCommitDate([
        'site/src/pages/[...locale]/enemies/[boss].astro',
        'public/src/game/vehicles/tanks.js',
        'public/src/game/vehicles/bosses.js',
        ...localeDictFiles(locale),
      ]);
      entries.push(
        renderUrlEntry({
          loc: pageUrl(boss.routeSlug, locale),
          lastmod,
          changefreq: 'monthly',
          priority: '0.75',
          alternates,
        }),
      );
    }
  }

  // 4. English-only changelog
  entries.push(
    renderUrlEntry({
      loc: pageUrl('changelog', DEFAULT_LOCALE),
      lastmod: lastCommitDate(['site/src/pages/[...locale]/changelog.astro', 'site/src/data/changelog.js']),
      changefreq: 'weekly',
      priority: '0.5',
    }),
  );

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
    '        xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...entries,
    '</urlset>',
    '',
  ].join('\n');

  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
}
