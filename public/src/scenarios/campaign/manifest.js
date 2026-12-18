/**
 * Campaign: sectors 01 through 40 (index.js).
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
  'campaign-09': 550,
  'campaign-10': 480,
  'campaign-11': 525,
  'campaign-12': 650,
  'campaign-13': 700,
  'campaign-14': 250,
  'campaign-15': 680,
  'campaign-16': 750,
  'campaign-17': 260,
  'campaign-18': 820,
  'campaign-19': 420,
  'campaign-20': 800,
  'campaign-21': 450,
  'campaign-22': 900,
  'campaign-23': 920,
  'campaign-24': 520,
  'campaign-25': 700,
  'campaign-26': 450,
  'campaign-27': 650,
  'campaign-28': 1150,
  'campaign-29': 1100,
  'campaign-30': 350,
  'campaign-31': 680,
  'campaign-32': 1200,
  'campaign-33': 1150,
  'campaign-34': 1250,
  'campaign-35': 1350,
  'campaign-36': 1300,
  'campaign-37': 1200,
  'campaign-38': 1350,
  'campaign-39': 1300,
  'campaign-40': 1600,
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
