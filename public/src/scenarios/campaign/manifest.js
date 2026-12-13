/**
 * Campaign: sectors campaign-01 … campaign-38, each run by the shared skirmish module (index.js).
 * The completion payout per sector moved here from each map's `completionReward`; progression
 * pays it on victory only. Objectives and briefings live in the Campaign catalog
 * (game/campaign.js); encounters, rules, bosses and bases stay in the maps the editor authors.
 */
import { N_ } from '../../i18n/index.js';

const CREDITS = {
  'campaign-01': 240,
  'campaign-02': 300,
  'campaign-03': 320,
  'campaign-04': 320,
  'campaign-05': 450,
  'campaign-06': 450,
  'campaign-07': 500,
  'campaign-08': 520,
  'campaign-09': 480,
  'campaign-10': 525,
  'campaign-11': 650,
  'campaign-12': 700,
  'campaign-13': 250,
  'campaign-14': 680,
  'campaign-15': 750,
  'campaign-16': 260,
  'campaign-17': 820,
  'campaign-18': 420,
  'campaign-19': 800,
  'campaign-20': 450,
  'campaign-21': 900,
  'campaign-22': 920,
  'campaign-23': 520,
  'campaign-24': 450,
  'campaign-25': 650,
  'campaign-26': 1150,
  'campaign-27': 1100,
  'campaign-28': 350,
  'campaign-29': 680,
  'campaign-30': 1200,
  'campaign-31': 1150,
  'campaign-32': 1250,
  'campaign-33': 1350,
  'campaign-34': 1300,
  'campaign-35': 1200,
  'campaign-36': 1350,
  'campaign-37': 1300,
  'campaign-38': 1600,
};

export default {
  id: 'campaign',
  category: 'campaign',
  profile: 'campaign',
  title: N_('CAMPAIGN'),
  maps: Object.keys(CREDITS),
  sectors: Object.fromEntries(Object.entries(CREDITS).map(([mapId, credits]) => [mapId, { reward: { credits } }])),
  entry: () => import('./index.js'),
};
