/**
 * Verifies structural invariants of the component, module, and vehicle catalogs:
 *   1. All 5 player tracks have Tiers 1..5 (`CANNON_Mk1..5`, `CH1..5`, `F1..5`, `E1..5`, `A1..5`)
 *   2. Every entry in `OPTIONAL_EQUIPMENT` has `leveled: false`
 *   3. Every tank and Sector Boss config has a valid `base`, `behavior`, `loadout`, and `abilities`
 */
import {
  ARMORS,
  CANNONS,
  CHASSIS,
  ENGINES,
  FRAMES,
  OPTIONAL_EQUIPMENT,
} from '../public/src/game/components/index.js';
import { SECTOR_BOSS_CONFIGS } from '../public/src/game/vehicles/bosses.js';
import { TANK_CONFIGS } from '../public/src/game/vehicles/tanks.js';
import { equipAbilities } from '../public/src/game/abilities/index.js';

const COMPONENTS_FILE = 'public/src/game/components/';
const BOSSES_FILE = 'public/src/game/vehicles/bosses.js';
const TANKS_FILE = 'public/src/game/vehicles/tanks.js';

const REQUIRED_TIERS = [
  ['CANNONS', CANNONS, ['CANNON_Mk1', 'CANNON_Mk2', 'CANNON_Mk3', 'CANNON_Mk4', 'CANNON_Mk5']],
  ['CHASSIS', CHASSIS, ['CH1', 'CH2', 'CH3', 'CH4', 'CH5']],
  ['FRAMES', FRAMES, ['F1', 'F2', 'F3', 'F4', 'F5']],
  ['ENGINES', ENGINES, ['E1', 'E2', 'E3', 'E4', 'E5']],
  ['ARMORS', ARMORS, ['A1', 'A2', 'A3', 'A4', 'A5']],
];

export async function checkCatalogInvariants() {
  const problems = [];

  for (const [catalogName, catalog, keys] of REQUIRED_TIERS) {
    for (const key of keys) {
      if (!catalog[key]) {
        problems.push({
          file: COMPONENTS_FILE,
          message: `Missing required player tier "${key}" in ${catalogName}.`,
        });
      }
    }
  }

  for (const [id, mod] of Object.entries(OPTIONAL_EQUIPMENT)) {
    if (mod?.leveled !== false) {
      problems.push({
        file: `${COMPONENTS_FILE}modules.js`,
        message: `OPTIONAL_EQUIPMENT.${id} must set \`leveled: false\`.`,
      });
    }
  }

  const allTanks = { ...TANK_CONFIGS, ...SECTOR_BOSS_CONFIGS };
  for (const [id, cfg] of Object.entries(allTanks)) {
    const file = Object.hasOwn(SECTOR_BOSS_CONFIGS, id) ? BOSSES_FILE : TANKS_FILE;
    if (!cfg?.base || !Number.isFinite(cfg.base.hp) || !Number.isFinite(cfg.base.mass)) {
      problems.push({
        file,
        message: `Tank "${id}" is missing a valid \`base\` (hp, mass).`,
      });
    } else {
      for (const side of ['front', 'left', 'right', 'rear']) {
        if (!Number.isFinite(cfg.base.armor?.[side])) {
          problems.push({
            file,
            message: `Tank "${id}" is missing numeric \`base.armor.${side}\`.`,
          });
        }
      }
    }

    if (!cfg?.behavior) {
      problems.push({
        file,
        message: `Tank "${id}" is missing \`behavior\`.`,
      });
    }

    if (cfg?.loadout) {
      const checks = [
        ['cannon', CANNONS],
        ['chassis', CHASSIS],
        ['frame', FRAMES],
        ['engine', ENGINES],
        ['armor', ARMORS],
      ];
      for (const [slot, catalog] of checks) {
        const val = cfg.loadout[slot];
        if (val && !catalog[val]) {
          problems.push({
            file,
            message: `Tank "${id}" references unknown ${slot} "${val}".`,
          });
        }
      }
      for (const modId of cfg.loadout.modules || []) {
        if (!OPTIONAL_EQUIPMENT[modId]) {
          problems.push({
            file,
            message: `Tank "${id}" references unknown optional module "${modId}".`,
          });
        }
      }
    }

    if (Array.isArray(cfg?.abilities) && cfg.abilities.length > 0) {
      try {
        equipAbilities({}, cfg.abilities);
      } catch (err) {
        problems.push({
          file,
          message: `Tank "${id}" failed equipAbilities: ${err.message}`,
        });
      }
    }
  }

  return problems;
}
