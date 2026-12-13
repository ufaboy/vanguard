// Garage smoke on the battlefield: open from the HUD at the start of mission 1, buy, select, camera views, keys.
// The runner serves this in place of battlefield.html's main.js, so the save is seeded before the game boots.
import { TRACK_UPGRADE_COSTS } from '/src/game/constants.js';
import { GARAGE_TRACKS } from '/src/garage-ui.js';
import { formatNumber } from '/src/i18n/index.js';
import { createInitialPlayerSave } from '/src/sim/garage.js';

const balance = TRACK_UPGRADE_COSTS[2] + Math.floor(TRACK_UPGRADE_COSTS[3] / 2);

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const errors = [];
window.addEventListener('error', event => errors.push(event.message));
window.addEventListener('unhandledrejection', event => errors.push(String(event.reason)));
const check = (condition, message) => { if (!condition) throw Error(message); };
async function find(selector, tries = 300) {
  for (let i = 0; i < tries; i++) {
    const node = document.querySelector(selector);
    if (node) return node;
    await wait(100);
  }
  throw Error(`Missing ${selector}`);
}
const drawerOpen = () => !document.querySelector('#upgrade-drawer').classList.contains('hidden');
/** Wait for the repair zone prompt, including after closing the garage. */
async function openGarage() {
  (await find('#garage-prompt:not(.hidden) [data-action="toggle-upgrades"]')).click();
  await wait(100);
  const modal = document.querySelector('#status-modal');
  check(drawerOpen(), `Garage did not open from the HUD (${location.pathname}${location.search}; modal ${modal?.classList.contains('hidden') ? 'hidden' : `"${modal?.innerText.slice(0, 200)}"`}; toast "${document.querySelector('#status-toast')?.innerText.slice(0, 120) ?? ''}")`);
}
const credits = () => document.querySelector('.garage-wallet strong').textContent;
const system = track => document.querySelector(`.garage-system[data-track="${track}"]`);
const cannonUpgrade = () => system('cannon').querySelector('[data-action="upgrade-track"]');
try {
  localStorage.clear();
  localStorage.setItem('battle_tank_player_save', JSON.stringify({ ...createInitialPlayerSave(), credits: balance }));
  localStorage.setItem('battle_tank_tank_config', JSON.stringify(Object.fromEntries(GARAGE_TRACKS.map(({ key }) => [key, 1]))));
  await import('/src/main.js');
  await openGarage();
  await find('.garage-stage-window');
  await wait(3000);
  check(document.querySelectorAll('.garage-system').length === GARAGE_TRACKS.length, 'Expected all upgrade systems');
  const before = credits();
  check(!cannonUpgrade().disabled, 'Initial upgrade should be affordable');
  cannonUpgrade().click();
  await wait(300);
  const after = credits();
  check(before === '$' + formatNumber(balance) && after === '$' + formatNumber(balance - TRACK_UPGRADE_COSTS[2]),
    `Unexpected wallet balance after cannon upgrade (${before} -> ${after})`);
  check(system('cannon').classList.contains('tier-2'), 'Cannon should reach tier 2');
  check(cannonUpgrade().disabled, 'Unaffordable next upgrade must be disabled');
  for (const { key: track } of GARAGE_TRACKS) {
    system(track).dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    check(system(track).classList.contains('is-selected'), `Selecting ${track} failed`);
  }
  for (const view of ['side', 'front']) {
    document.querySelector(`[data-action="garage-view"][data-view="${view}"]`).click();
    await wait(500);
    check(document.querySelector(`[data-action="garage-view"][data-view="${view}"]`).getAttribute('aria-pressed') === 'true', `${view} view not selected`);
  }
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC', bubbles: true }));
  check(drawerOpen(), 'C must keep the garage open');
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
  await wait(200);
  check(!drawerOpen(), 'Escape must close the garage');
  await openGarage();
  document.querySelector('[data-action="garage-view"][data-view="rear"]').click();
  await wait(1000);
  const rect = document.querySelector('.garage-stage-window').getBoundingClientRect();
  const buy = cannonUpgrade().getBoundingClientRect();
  check(rect.width > 100 && rect.height > 100, 'Tank viewport is too small');
  check(document.documentElement.scrollWidth <= innerWidth, 'Horizontal overflow');
  check(errors.length === 0, errors.join('\n'));
  await fetch('/__results', { method: 'POST', body: JSON.stringify({ errors, before, after,
    viewport: { width: innerWidth, height: innerHeight }, stage: { width: rect.width, height: rect.height },
    purchaseInView: buy.top >= 0 && buy.bottom <= innerHeight,
    checks: ['open from HUD', 'all systems', 'purchase', 'insufficient funds', 'selection', 'camera views', 'C key', 'escape', 'reopen', 'no overflow'] }) });
} catch (error) {
  await fetch('/__results', { method: 'POST', body: JSON.stringify({ error: error.stack, errors }) });
}
