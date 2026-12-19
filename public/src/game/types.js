/** Core Enumerations & Catalog Re-Exports. */

import {
  TileType,
  SURFACE_TYPES,
  SURFACE_CONFIGS,
  SURFACE_CATALOG,
} from './terrains/surfaces.js';
import {
  TANK_TYPES,
  EnemyClass,
  PLAYER_TANK_CONFIG,
  TANK_CONFIGS,
  SPECIAL_ENEMY_CATALOG,
} from './vehicles/tanks.js';
import { SECTOR_BOSS_CONFIGS } from './vehicles/bosses.js';

import {
  MAP_MODES,
  VICTORY_CONDITIONS,
  DEFEAT_CONDITIONS,
  PLAYER_BASE_ROLES,
  MAP_MODE_CONFIGS,
  MAP_MODES_LIST,
  resolveMapRules,
  checkMapVictory,
  checkMapDefeat,
} from './mapRules.js';

export const GameStatus = Object.freeze({
  MENU: 'MENU',
  PLAYING: 'PLAYING',
  PAUSED: 'PAUSED',
  BOSS_INTRO: 'BOSS_INTRO',
  VICTORY: 'VICTORY',
  GAME_OVER: 'GAME_OVER',
});

export {
  TileType,
  SURFACE_TYPES,
  SURFACE_CONFIGS,
  SURFACE_CATALOG,
  TANK_TYPES,
  EnemyClass,
  PLAYER_TANK_CONFIG,
  TANK_CONFIGS,
  SECTOR_BOSS_CONFIGS,
  SPECIAL_ENEMY_CATALOG,
  MAP_MODES,
  VICTORY_CONDITIONS,
  DEFEAT_CONDITIONS,
  PLAYER_BASE_ROLES,
  MAP_MODE_CONFIGS,
  MAP_MODES_LIST,
  resolveMapRules,
  checkMapVictory,
  checkMapDefeat,
};

/**
 * Resolves an enemy class/boss type key to its localized-ready display name
 * and its anchor id on the Enemy Tanks & Boss Fights guide page.
 */
export function getEnemyDisplayInfo(type) {
  const raw = String(type || '');
  const key = EnemyClass[raw.toUpperCase()] || raw;
  const cfg = TANK_CONFIGS[key] || TANK_CONFIGS[raw.toLowerCase()] || SECTOR_BOSS_CONFIGS[key];
  return {
    name: cfg?.name || raw,
    anchor: raw.toLowerCase().replace(/_/g, '-'),
  };
}
