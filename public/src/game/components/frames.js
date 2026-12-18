import { N_ } from '../../i18n/index.js';
const FRAME_F1 = Object.freeze({
  id: 'F1',
  tier: 1,
  name: N_('F1 Standard Frame'),
  description: N_('Standard welded monocoque steel hull frame with front tow shackles.'),
  mass: 14,
  speedMultiplier: 1.0,
  hpBonus: 0,
  sizeBlocks: 1,
  playerAvailable: true,
});

const FRAME_F2 = Object.freeze({
  id: 'F2',
  tier: 2,
  name: N_('F2 Bull-Bar Frame'),
  description: N_('Lightened alloy hull frame fitted with a front tubular impact bull-bar (+2 HP).'),
  mass: 13,
  speedMultiplier: 1.02,
  hpBonus: 2,
  sizeBlocks: 1,
  playerAvailable: true,
});

const FRAME_F3 = Object.freeze({
  id: 'F3',
  tier: 3,
  name: N_('F3 Reinforced Heavy Frame'),
  description:
    N_('Reinforced heavy hull frame with a thick front armor beam, side frame rails, and bolted corner gussets (+4 HP). Dozer blades are fitted separately as the DOZER_BLADE module.'),
  mass: 17,
  speedMultiplier: 0.96,
  hpBonus: 4,
  sizeBlocks: 1,
  playerAvailable: true,
});

const FRAME_F4 = Object.freeze({
  id: 'F4',
  tier: 4,
  name: N_('F4 Exo-Truss Frame'),
  description: N_('Composite exo-skeleton structural truss roll-cage reinforcing the entire hull (+14 HP).'),
  mass: 18,
  speedMultiplier: 1.02,
  hpBonus: 14,
  sizeBlocks: 1,
  playerAvailable: true,
});

const FRAME_F5 = Object.freeze({
  id: 'F5',
  tier: 5,
  name: N_('F5 Vanguard Titan Frame'),
  description: N_('Apex serrated siege ram prow with reinforced side sponsons (+22 HP).'),
  mass: 20,
  speedMultiplier: 1.06,
  hpBonus: 22,
  sizeBlocks: 1,
  playerAvailable: true,
});

export const FRAMES = Object.freeze({
  F1: FRAME_F1,
  F2: FRAME_F2,
  F3: FRAME_F3,
  F4: FRAME_F4,
  F5: FRAME_F5,

  F_RAM: Object.freeze({
    id: 'F_RAM',
    name: N_('Explosive Breacher Frame'),
    description: N_('High-speed reinforced forward breacher frame for kamikaze demolition units.'),
    mass: 12,
    speedMultiplier: 1.26,
    hpBonus: 0,
    sizeBlocks: 1,
    playerAvailable: false,
  }),
  F_TITAN: Object.freeze({
    id: 'F_TITAN',
    name: N_('Dreadnought Citadel Frame'),
    description: N_('Massive command dreadnought structural hull frame (+20 HP).'),
    mass: 26,
    speedMultiplier: 0.9,
    hpBonus: 30,
    sizeBlocks: 1.5,
    playerAvailable: false,
  }),
  F_HYDRA: Object.freeze({
    id: 'F_HYDRA',
    name: N_('Artillery Cruiser Frame'),
    description: N_('Long, low artillery cruiser hull frame carrying three launcher mounts (+14 HP).'),
    mass: 22,
    speedMultiplier: 0.9,
    hpBonus: 30,
    sizeBlocks: 1.5,
    playerAvailable: false,
  }),
  F_BASTION: Object.freeze({
    id: 'F_BASTION',
    name: N_('Bastion Fortress Frame'),
    description: N_('Fortress hull frame with a massively reinforced glacis (+24 HP).'),
    mass: 30,
    speedMultiplier: 0.9,
    hpBonus: 50,
    sizeBlocks: 1.5,
    playerAvailable: false,
  }),
  F_INFERNO: Object.freeze({
    id: 'F_INFERNO',
    name: N_('Inferno Siege Breacher Frame'),
    description: N_('Super-heavy ramming leviathan chassis frame reinforced for overdrive plow impacts (+36 HP).'),
    mass: 26,
    speedMultiplier: 0.95,
    hpBonus: 36,
    sizeBlocks: 1.5,
    playerAvailable: false,
  }),
});

