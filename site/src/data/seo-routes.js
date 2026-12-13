/**
 * Single source of truth for programmatic SEO routes (38 campaign missions + 4 Sector Bosses)
 * and the full list of localized site slugs used by Astro i18n, hreflang, and sitemap generation.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CAMPAIGN_CHAPTERS, CAMPAIGN_MISSIONS } from '../../../public/src/game/campaign.js';
import { EnemyClass, SECTOR_BOSS_CONFIGS, getEnemyDisplayInfo } from '../../../public/src/game/vehicles/tanks.js';
import {
  ARMORS,
  CANNONS,
  CHASSIS,
  ENGINES,
  FRAMES,
  OPTIONAL_EQUIPMENT,
  computeTankStats,
} from '../../../public/src/game/constants.js';

const cwd = process.cwd();
export const REPO_ROOT = fs.existsSync(path.join(cwd, 'public', 'maps', 'campaign', 'index.json'))
  ? cwd
  : fs.existsSync(path.resolve(cwd, '..', 'public', 'maps', 'campaign', 'index.json'))
    ? path.resolve(cwd, '..')
    : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export const STATIC_LOCALIZED_SLUGS = Object.freeze([
  '',
  'enemies',
  'campaign',
  'campaign/walkthrough',
  'survival',
  'contracts',
  'workshop',
  'how-to-play',
  'arsenal',
  'destructible-terrain',
  'games-like-battle-city',
  'tech',
  'about',
  'privacy-policy',
  'terms',
  'contact',
]);

const BOSS_SLUG_BY_TYPE = Object.freeze({
  BOSS_MAMMOTH: 'mammoth',
  BOSS_HYDRA: 'hydra',
  BOSS_INFERNO: 'inferno',
  BOSS_TITAN: 'titan',
});

export function getBossSlugForEnemyType(type) {
  return BOSS_SLUG_BY_TYPE[String(type || '').toUpperCase()] || null;
}

const GAME_MODE_LABELS = Object.freeze({
  extermination: 'Extermination',
  stronghold_assault: 'Stronghold Assault',
  base_defense: 'Base Defense',
});

const campaignIndex = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, 'public', 'maps', 'campaign', 'index.json'), 'utf8'),
);

// Build chapter lookup for each mission id
const chapterByMissionId = new Map();
CAMPAIGN_CHAPTERS.forEach((chapter, idx) => {
  const chapterMeta = {
    id: chapter.id,
    name: chapter.name,
    color: chapter.color,
    index: idx + 1,
    missionIds: chapter.missions.map((m) => m.id),
  };
  for (const m of chapter.missions) {
    chapterByMissionId.set(m.id, chapterMeta);
  }
});

// First pass: build mission records
const rawMissions = CAMPAIGN_MISSIONS.map((mission, index) => {
  const mapRel = (campaignIndex.maps[index] || '').replace(/^\.\//, '');
  const slug = mapRel
    .replace(/^maps\/campaign\/mission-\d+-/, '')
    .replace(/\.json$/, '');
  const padded = String(mission.number).padStart(2, '0');
  const mapAbs = path.join(REPO_ROOT, 'public', mapRel);
  const mapJson = fs.existsSync(mapAbs) ? JSON.parse(fs.readFileSync(mapAbs, 'utf8')) : {};
  const gameMode = mapJson.gameMode || 'extermination';
  const chapter = chapterByMissionId.get(mission.id);

  // Aggregate enemy roster counts by type
  const rosterCounts = new Map();
  let totalEnemies = 0;
  for (const entry of mission.enemyRoster || []) {
    const type = String(entry.type || '');
    const count = Number(entry.count || 0);
    if (!type || count <= 0) continue;
    totalEnemies += count;
    rosterCounts.set(type, (rosterCounts.get(type) || 0) + count);
  }
  const roster = [...rosterCounts.entries()].map(([type, count]) => {
    const info = getEnemyDisplayInfo(type);
    return {
      type,
      count,
      displayName: info.name,
      anchor: info.anchor,
      bossSlug: getBossSlugForEnemyType(type),
    };
  });

  return {
    id: mission.id,
    number: mission.number,
    padded,
    slug,
    routeSlug: `campaign/${slug}`,
    name: mission.name,
    objective: mission.objective,
    briefing: mission.briefing,
    layout: mission.layout,
    difficulty: mission.difficulty,
    gameMode,
    gameModeLabel: GAME_MODE_LABELS[gameMode] || 'Extermination',
    subtitle: mapJson.subtitle || '',
    mapFile: `public/${mapRel}`,
    image: `images/campaign/mission-${padded}.webp`,
    chapter,
    totalEnemies,
    roster,
  };
});

// Second pass: attach prev/next & chapterMissions links
export const CAMPAIGN_SEO_MISSIONS = Object.freeze(
  rawMissions.map((m, idx) => {
    const prev = idx > 0 ? rawMissions[idx - 1] : null;
    const next = idx < rawMissions.length - 1 ? rawMissions[idx + 1] : null;
    const chapterMissions = rawMissions.filter((other) => other.chapter.id === m.chapter.id);
    return {
      ...m,
      prev: prev ? { id: prev.id, number: prev.number, padded: prev.padded, slug: prev.slug, routeSlug: prev.routeSlug, name: prev.name } : null,
      next: next ? { id: next.id, number: next.number, padded: next.padded, slug: next.slug, routeSlug: next.routeSlug, name: next.name } : null,
      chapterMissions: chapterMissions.map((c) => ({
        id: c.id,
        number: c.number,
        padded: c.padded,
        slug: c.slug,
        routeSlug: c.routeSlug,
        name: c.name,
      })),
    };
  }),
);

const missionById = new Map(CAMPAIGN_SEO_MISSIONS.map((m) => [m.id, m]));
const missionBySlug = new Map(CAMPAIGN_SEO_MISSIONS.map((m) => [m.slug, m]));

export const getMissionById = (id) => missionById.get(id) || null;
export const getMissionBySlug = (slug) => missionBySlug.get(slug) || null;

const BOSS_DEFINITIONS = [
  {
    slug: 'mammoth',
    enemyClass: EnemyClass.BOSS_MAMMOTH,
    rosterType: 'BOSS_MAMMOTH',
    shortName: 'MAMMOTH MK-V',
    kicker: 'BOSS-01 // SECTOR 01 DREADNOUGHT',
    counterTip: 'Bait its ATGM salvo or strip onboard APS charges, then flank its slower hull traverse.',
    phaseSummary: 'At 50% HP it activates a 2s phase shield, enters citadel overdrive, and calls an armored escort.',
  },
  {
    slug: 'hydra',
    enemyClass: EnemyClass.BOSS_HYDRA,
    rosterType: 'BOSS_HYDRA',
    shortName: 'HYDRA MLRS-9',
    kicker: 'BOSS-02 // AMPHIBIOUS ARTILLERY CRUISER',
    counterTip: 'Step out of ground salvo markers, watch the close-range flame arc, and use Tier IV/V chassis on water maps.',
    phaseSummary: 'Operates at 10–14 cells with 3-rocket triangle salvos, crosses water, and overclocks below 50% HP.',
  },
  {
    slug: 'inferno',
    enemyClass: EnemyClass.BOSS_INFERNO,
    rosterType: 'BOSS_INFERNO',
    shortName: 'CERBERUS-T (INFERNO)',
    kicker: 'BOSS-04 // THERMOBARIC LEVIATHAN',
    counterTip: 'Keep distance from walls during thermobaric blasts, watch for rear mines, and dodge its linear overdrive ram.',
    phaseSummary: 'Fires 240mm thermobaric shells, rams through brick in overdrive, and accelerates all weapon cycles at 50% HP.',
  },
  {
    slug: 'titan',
    enemyClass: EnemyClass.BOSS_TITAN,
    rosterType: 'BOSS_TITAN',
    shortName: 'SUPREME DREADNOUGHT (TITAN)',
    kicker: 'BOSS-03 // TWIN-TURRET FORTRESS',
    counterTip: 'Never trade shots into its front glacis. Flank behind cover and punish the rear during overload.',
    phaseSummary: 'Calls a Standard + Armor escort at 60% HP and enters reactor overload at 30% HP (faster fire, 0% rear armor).',
  },
];

const rawBosses = BOSS_DEFINITIONS.map((def) => {
  const config = SECTOR_BOSS_CONFIGS[def.enemyClass];
  const stats = computeTankStats(config.loadout, config.base);
  const gun = CANNONS[config.loadout.gun];
  const chassis = CHASSIS[config.loadout.chassis];
  const frame = FRAMES[config.loadout.frame];
  const engine = ENGINES[config.loadout.engine];
  const armor = ARMORS[config.loadout.armor];
  const modules = (config.loadout.optionalEquipment || [])
    .map((id) => OPTIONAL_EQUIPMENT[id])
    .filter(Boolean);

  const appearances = CAMPAIGN_SEO_MISSIONS
    .filter((m) => m.roster.some((r) => r.type === def.rosterType))
    .map((m) => ({
      id: m.id,
      number: m.number,
      padded: m.padded,
      slug: m.slug,
      routeSlug: m.routeSlug,
      name: m.name,
      chapterName: m.chapter.name,
      difficulty: m.difficulty,
      image: m.image,
    }));

  return {
    ...def,
    routeSlug: `enemies/${def.slug}`,
    image: `images/tanks/tank_boss_${def.slug}.webp`,
    config,
    stats,
    components: { gun, chassis, frame, engine, armor, modules },
    appearances,
  };
});

export const BOSS_SEO_PAGES = Object.freeze(
  rawBosses.map((b, idx) => {
    const prev = idx > 0 ? rawBosses[idx - 1] : null;
    const next = idx < rawBosses.length - 1 ? rawBosses[idx + 1] : null;
    return {
      ...b,
      prev: prev ? { slug: prev.slug, routeSlug: prev.routeSlug, shortName: prev.shortName } : null,
      next: next ? { slug: next.slug, routeSlug: next.routeSlug, shortName: next.shortName } : null,
    };
  }),
);

const bossBySlug = new Map(BOSS_SEO_PAGES.map((b) => [b.slug, b]));
export const getBossBySlug = (slug) => bossBySlug.get(slug) || null;

export const MISSION_ROUTE_SLUGS = Object.freeze(CAMPAIGN_SEO_MISSIONS.map((m) => m.routeSlug));
export const BOSS_ROUTE_SLUGS = Object.freeze(BOSS_SEO_PAGES.map((b) => b.routeSlug));

export const ALL_LOCALIZED_SLUGS = Object.freeze([
  ...STATIC_LOCALIZED_SLUGS,
  ...MISSION_ROUTE_SLUGS,
  ...BOSS_ROUTE_SLUGS,
]);
