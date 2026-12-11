/**
 * Player Radar Component Tiers (R1–R5):
 * Expands tactical radar range and enables enemy detection through obstacles.
 */
import { N_ } from '../../i18n/index.js';

export const RADARS = Object.freeze({
  R1: Object.freeze({
    id: 'R1',
    tier: 1,
    name: N_('R1 Basic Mast'),
    radarRangeCells: 16,
    throughObstacleCells: 0,
    mass: 1,
    hpBonus: 0,
    description: N_('Standard short-range tactical radar mast (16c range).'),
  }),
  R2: Object.freeze({
    id: 'R2',
    tier: 2,
    name: N_('R2 Doppler Array'),
    radarRangeCells: 20,
    throughObstacleCells: 3,
    mass: 1,
    hpBonus: 0,
    description: N_('Doppler array revealing nearby contacts behind cover (20c radar · 3c through cover).'),
  }),
  R3: Object.freeze({
    id: 'R3',
    tier: 3,
    name: N_('R3 Phased Radar'),
    radarRangeCells: 24,
    throughObstacleCells: 6,
    mass: 2,
    hpBonus: 0,
    description: N_('Phased-array sensor penetrating walls and terrain (24c radar · 6c through cover).'),
  }),
  R4: Object.freeze({
    id: 'R4',
    tier: 4,
    name: N_('R4 AESA Dome'),
    radarRangeCells: 28,
    throughObstacleCells: 9,
    mass: 2,
    hpBonus: 0,
    description: N_('Active electronically scanned dome tracking targets behind cover (28c radar · 9c through cover).'),
  }),
  R5: Object.freeze({
    id: 'R5',
    tier: 5,
    name: N_('R5 Vanguard AWACS'),
    radarRangeCells: 32,
    throughObstacleCells: 12,
    mass: 3,
    hpBonus: 0,
    description: N_('Long-range AESA radar piercing all obstacles (32c radar · 12c through cover).'),
  }),
});
