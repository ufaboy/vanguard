import { t } from '../../src/i18n/index.js';
import { BOSSES, EDGES, ENEMY_TYPES, LIMITS, enemyName, newWave } from './waves.js';

const EDGE_LABELS = { north: 'North', west: 'West', east: 'East', south: 'South' };

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function numberField(label, value, [min, max], step, onChange) {
  const input = el('input', { type: 'number', min, max, step, value });
  input.onchange = () => {
    const n = Number(input.value);
    if (!Number.isFinite(n)) return;
    onChange(Math.min(max, Math.max(min, n)));
  };
  return el('label', { className: 'field wave-field' }, el('span', { textContent: label }), input);
}

/** Right-column panel that edits `editor.state.waves` (Workshop maps only). */
export class WavesPanel {
  constructor(editor) {
    this.editor = editor;
    this.section = document.getElementById('waves-section');
    this.body = document.getElementById('waves-panel');
    document.getElementById('waves-title').textContent = t('Enemy waves');
    this.section.hidden = false;
  }

  get model() {
    return this.editor.state.waves;
  }

  /** Applies one change as an undoable editor step. */
  edit(change) {
    const prev = this.editor._snapshot();
    change(this.model);
    this.editor._commitSnapshot(prev);
    this.render();
  }

  render() {
    const model = this.model;
    if (!model) return;
    const total = model.list.reduce((sum, wave) => sum + Object.values(wave.enemies).reduce((a, b) => a + b, 0), 0);

    const boss = el('select');
    boss.append(new Option(t('No boss'), 'none'));
    for (const [key, name] of Object.entries(BOSSES)) boss.append(new Option(name, key));
    boss.value = model.boss;
    boss.onchange = () => this.edit(m => { m.boss = boss.value; });

    const settings = el('div', { className: 'wave-settings' },
      numberField(t('Max enemies at once'), model.maxConcurrent, LIMITS.maxConcurrent, 1,
        n => this.edit(m => { m.maxConcurrent = Math.round(n); })),
      numberField(t('Seconds between spawns'), model.spawnIntervalSec, LIMITS.spawnIntervalSec, 0.5,
        n => this.edit(m => { m.spawnIntervalSec = n; })),
      el('label', { className: 'field wave-field' }, el('span', { textContent: t('Boss after the last wave') }), boss),
    );

    const waves = model.list.map((wave, index) => this.renderWave(wave, index, total));
    const empty = model.list.length ? [] : [el('p', { className: 'wave-empty', textContent: t('No waves yet: the game uses its default enemy wave.') })];
    const add = el('button', { className: 'wave-add', textContent: '+ ' + t('Add wave') });
    add.disabled = model.list.length >= LIMITS.waves || total + 4 > LIMITS.total;
    add.onclick = () => this.edit(m => { m.list.push(newWave()); });

    this.body.replaceChildren(settings, ...empty, ...waves, add);
  }

  renderWave(wave, index, total) {
    const head = el('div', { className: 'wave-head' }, el('strong', { textContent: t('WAVE {n}', { n: index + 1 }) }));
    const remove = el('button', { textContent: '×', title: t('Remove wave') });
    remove.onclick = () => this.edit(m => { m.list.splice(index, 1); });
    head.append(remove);

    const edges = el('div', { className: 'wave-edges' }, el('span', { textContent: t('Enters from') }));
    for (const edge of EDGES) {
      const box = el('input', { type: 'checkbox', checked: wave.edges.includes(edge) });
      box.onchange = () => this.edit(m => {
        const target = m.list[index];
        const next = EDGES.filter(e => (e === edge ? box.checked : target.edges.includes(e)));
        // A wave needs at least one edge to enter from.
        if (next.length) target.edges = next;
      });
      edges.append(el('label', {}, box, ' ' + t(EDGE_LABELS[edge])));
    }

    const size = Object.values(wave.enemies).reduce((a, b) => a + b, 0);
    const rows = Object.entries(wave.enemies).filter(([, n]) => n > 0).map(([type, count]) => {
      const input = el('input', { type: 'number', min: 0, max: LIMITS.perWave, step: 1, value: count });
      input.onchange = () => this.edit(m => {
        const target = m.list[index].enemies;
        const room = Math.min(LIMITS.perWave - (size - count), LIMITS.total - (total - count));
        const n = Math.max(0, Math.min(room, Math.round(Number(input.value) || 0)));
        if (n) target[type] = n;
        else delete target[type];
      });
      const del = el('button', { textContent: '×', title: t('Remove') });
      del.onclick = () => this.edit(m => { delete m.list[index].enemies[type]; });
      return el('div', { className: 'wave-enemy' }, el('span', { textContent: t(enemyName(type)) }), input, del);
    });

    const picker = el('select', { className: 'wave-pick' });
    picker.append(new Option('+ ' + t('Add enemy'), ''));
    for (const type of ENEMY_TYPES) if (!wave.enemies[type]) picker.append(new Option(t(enemyName(type)), type));
    picker.disabled = size >= LIMITS.perWave || total >= LIMITS.total;
    picker.onchange = () => {
      const type = picker.value;
      if (type) this.edit(m => { m.list[index].enemies[type] = 1; });
    };

    const parts = [head, edges];
    if (index > 0) {
      parts.push(numberField(t('Pause after the previous wave (s)'), wave.delaySec, LIMITS.delaySec, 1,
        n => this.edit(m => { m.list[index].delaySec = Math.round(n); })));
    }
    parts.push(...rows, picker);
    if (!size) parts.push(el('p', { className: 'wave-empty', textContent: t('Add at least one enemy.') }));
    return el('div', { className: 'wave-card' }, ...parts);
  }
}
