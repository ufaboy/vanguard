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

/** Workshop uses counts by type. Producer keeps every encounter and spawn slot in order. */
export class WavesPanel {
  constructor(editor) {
    this.editor = editor;
    this.section = document.getElementById('waves-section');
    this.body = document.getElementById('waves-panel');
    document.getElementById('waves-title').textContent = t('Enemy waves');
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
    this.section.hidden = !model;
    if (!model) {
      this.body.replaceChildren();
      return;
    }
    const config = model.config ?? model;
    const raw = this.editor.state.raw;
    const settings = el('div', { className: 'wave-settings' },
      numberField(t('Max enemies at once'), config.maxConcurrent ?? raw.maxConcurrent ?? 8, LIMITS.maxConcurrent, 1,
        n => this.edit(() => { config.maxConcurrent = Math.round(n); })),
      numberField(t('Seconds between spawns'), config.spawnIntervalSec ?? raw.spawnIntervalSec ?? 2.6, LIMITS.spawnIntervalSec, 0.1,
        n => this.edit(() => { config.spawnIntervalSec = n; })),
    );
    if (model.boss) {
      const boss = el('select');
      boss.append(new Option(t('No boss'), 'none'));
      for (const [key, name] of Object.entries(BOSSES)) boss.append(new Option(name, key));
      boss.value = model.boss;
      boss.onchange = () => this.edit(m => { m.boss = boss.value; });
      settings.append(el('label', { className: 'field wave-field' }, el('span', { textContent: t('Boss after the last wave') }), boss));
    }

    const list = model.config ? config.encounters : model.list;
    const total = list.reduce((sum, wave) => sum + (model.config
      ? wave.enemies.length : Object.values(wave.enemies).reduce((a, b) => a + b, 0)), 0);
    const waves = list.map((wave, index) => model.config
      ? this.renderEncounter(config, wave, index, total) : this.renderWave(wave, index, total));
    const empty = list.length ? [] : [el('p', { className: 'wave-empty', textContent: t('No waves yet: the game uses its default enemy wave.') })];
    const add = el('button', { className: 'wave-add', textContent: '+ ' + t('Add wave') });
    add.disabled = list.length >= LIMITS.waves || total + 4 > LIMITS.total ||
      (model.config && !config.entrances?.length);
    add.onclick = () => this.edit(() => {
      if (!model.config) return list.push(newWave());
      const previous = list.at(-1);
      const entrances = previous?.entrances ?? config.entrances.filter(g => g.row === 0).map(g => g.id);
      const units = ['scout', 'scout', 'standard', 'standard'];
      const upper = previous?.enemies.some(type => type !== type.toLowerCase());
      list.push({
        entrances: entrances.length ? [...entrances] : [config.entrances[0].id],
        enemies: upper ? units.map(type => type.toUpperCase()) : units,
        ...(config.nextWave?.when === 'cleared' ? { delaySec: config.nextWave.delaySec } : { recoverySec: 0 }),
      });
    });

    this.body.replaceChildren(settings, ...empty, ...waves, add);
  }

  renderEncounter(config, group, index, total) {
    const units = group.enemies;
    const remove = el('button', { textContent: '×', title: t('Remove wave') });
    // The opening group owns the cells used by the loader for the initial deployment.
    remove.disabled = config.encounters.length === 1 || (index === 0 &&
      (config.initialSpawnCount ?? this.editor.state.raw.initialSpawnCount ?? 4) > 0);
    remove.onclick = () => this.edit(() => config.encounters.splice(index, 1));
    const card = el('div', { className: 'wave-card' },
      el('div', { className: 'wave-head' },
        el('strong', { textContent: t('WAVE {n}', { n: index + 1 }) + ' · ' + units.length }), remove));
    if (group.label || group.id) card.append(el('div', { className: 'wave-caption',
      textContent: group.label ? t(group.label) : group.id, title: group.id ?? '' }));

    const gates = el('details', { className: 'wave-gates' },
      el('summary', { textContent: t('Enters from') + ' · ' + (group.entrances ?? []).join(', ') }));
    for (const gate of config.entrances ?? []) {
      const selected = group.entrances ?? [];
      const box = el('input', { type: 'checkbox', checked: selected.includes(gate.id) });
      box.disabled = box.checked && selected.length === 1;
      box.onchange = () => {
        this.edit(() => {
          group.entrances = box.checked ? [...selected, gate.id] : selected.filter(id => id !== gate.id);
        });
        this.body.querySelectorAll('.wave-gates')[index].open = true;
      };
      gates.append(el('label', {}, box, ' ' + gate.id + ' (' + gate.row + ', ' + gate.col + ')'));
    }
    if (config.entrances?.length) card.append(gates);
    if (index && config.nextWave?.when === 'cleared') {
      card.append(numberField(t('Pause after the previous wave (s)'), group.delaySec ?? config.nextWave.delaySec,
        LIMITS.delaySec, 0.1, n => this.edit(() => { group.delaySec = n; })));
    }

    const picker = () => {
      const select = el('select', { className: 'wave-pick' });
      for (const type of ENEMY_TYPES) select.append(new Option(t(enemyName(type)), type));
      return select;
    };
    const encode = (type, sample) => sample && sample !== sample.toLowerCase() ? type.toUpperCase() : type;
    units.forEach((type, slot) => {
      const select = picker();
      const key = type.toLowerCase();
      if (!ENEMY_TYPES.includes(key)) select.append(new Option(type, key));
      select.value = key;
      select.title = select.selectedOptions[0].text;
      select.onchange = () => this.edit(() => { units[slot] = encode(select.value, type); });
      const del = el('button', { textContent: '×', title: t('Remove'), disabled: units.length === 1 });
      del.onclick = () => this.edit(() => units.splice(slot, 1));
      const cell = group.initialCells?.[slot];
      card.append(el('div', { className: 'wave-slot' },
        el('span', { textContent: cell ? cell.row + ',' + cell.col : '#' + (slot + 1) }), select, del));
    });
    const add = picker();
    add.prepend(new Option('+ ' + t('Add enemy'), ''));
    add.value = '';
    add.disabled = units.length >= LIMITS.perWave || total >= LIMITS.total;
    add.onchange = () => {
      if (add.value) this.edit(() => units.push(encode(add.value, units[0])));
    };
    card.append(add);
    return card;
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
