import { t } from '../../src/i18n/index.js';
import { isImported, library } from './storage.js';
import { exportMap, importMap, MAX_BYTES, portableMap, shareUrl } from './portable.js';
import { downloadJson, parseMapState, serializeMapState } from './map-io.js';
import { templateWaves } from './waves.js';
import { WavesPanel } from './waves-panel.js';

const byId = id => document.getElementById(id);

export class Workshop {
  constructor(editor) {
    this.editor = editor;
    this.wavesPanel = new WavesPanel(editor);
    this.revision = 0;
    const bar = byId('workshop');
    const link = document.createElement('a');
    link.href = '/workshop/';
    link.textContent = t('Workshop');
    bar.append(link);
    const action = (title, handler) => {
      const button = document.createElement('button');
      button.textContent = title;
      button.onclick = handler;
      bar.append(button);
      return button;
    };
    // Saved maps live in the main map list, above the catalog templates.
    const mapSelect = byId('map-select');
    mapSelect.title = t('Open a map');
    this.group = document.createElement('optgroup');
    this.group.label = t('My maps');
    this.group.hidden = true;
    mapSelect.firstElementChild.after(this.group);
    action(t('Share map'), () => this.share());
    action(t('Playtest'), async () => {
      if (await this.save()) location.assign('/battlefield.html?customMap=' + encodeURIComponent(this.id) + '&from=editor');
    });
    this.remove = action(t('Delete map'), async () => {
      if (!this.saved || !confirm(t('Delete this saved map?'))) return;
      clearTimeout(this.timer);
      const id = this.id;
      try {
        await library.remove(id);
        if (id === this.id) {
          this.editor._setDirty(false);
          byId('btn-new').click();
        }
        this.refresh();
      } catch {
        this.storageError();
      }
    });
    byId('meta-gamemode').disabled = true;
    byId('meta-name').maxLength = 100;
    byId('meta-code').maxLength = 80;
    byId('meta-subtitle').maxLength = 256;
    byId('btn-save').title = t('My maps');
    byId('btn-export').title = '.btmap';
    byId('btn-import').title = '.btmap / JSON';
    byId('btn-export').onclick = () => {
      try {
        downloadJson(exportMap(this.snapshot()), 'map.btmap');
      } catch (error) {
        this.invalid(error);
      }
    };
    byId('file-input').onchange = async event => {
      const [file] = event.target.files;
      event.target.value = '';
      if (!file) return;
      try {
        if (file.size > MAX_BYTES) return this.invalid();
        this.load(importMap(await file.text()));
      } catch (error) {
        this.invalid(error);
      }
    };
    window.addEventListener('beforeunload', event => {
      if (editor.dirty) {
        event.preventDefault();
        event.returnValue = true;
      }
    });
    window.addEventListener('hashchange', () => this.start());
    this.refresh();
  }

  reset(id) {
    clearTimeout(this.timer);
    this.revision++;
    this.selectedId = id || '';
    // Shared originals stay selected until the first save creates an independent draft.
    this.saved = !!id && !isImported(id);
    this.id = this.saved ? id : crypto.randomUUID();
    this.remove.disabled = !this.saved;
  }

  async start() {
    const params = new URLSearchParams(location.search);
    const id = params.get('id');
    const hash = location.hash;
    if (!hash && !id) return;
    if (hash.startsWith('#map=')) return location.replace('/workshop/' + hash);
    if (id) {
      window.history.replaceState(null, '', location.pathname);
      await this.open(id);
      if (params.has('battleError')) this.editor._toast(t('Could not start the battle.'));
    }
  }

  invalid(error) {
    const limit = error?.limit;
    this.editor._toast(limit
      ? t('Too many "{kind}" items on this map (max {max}).', limit)
      : t('Invalid or unsupported map'));
  }

  storageError() {
    this.editor._toast(t('Storage unavailable. Export a copy.'));
  }

  async refresh() {
    try {
      const rows = await library.list();
      this.group.replaceChildren(...rows.map(row =>
        new Option(row.name + ' · ' + new Date(row.updated).toLocaleString(), 'id:' + row.id)));
      this.group.hidden = !rows.length;
      this.editor._syncCatalogSelection();
    } catch {
      this.storageError();
    }
  }

  async open(id) {
    let record;
    try {
      record = await library.get(id);
    } catch {
      return this.storageError();
    }
    if (!record) return this.invalid();
    try {
      this.load(record.map, { id });
    } catch (error) {
      this.invalid(error);
    }
  }

  load(map, { id, catalogUrl } = {}) {
    // Catalog maps are templates: their campaign waves are converted to the public format first.
    const source = catalogUrl ? templateWaves(map) : map;
    this.editor._loadState(parseMapState(portableMap(source)), { resetHistory: true, id, catalogUrl });
  }

  changed() {
    this.revision++;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save(true), 900);
  }

  snapshot() {
    return portableMap(JSON.parse(serializeMapState(this.editor.state)));
  }

  async save(auto = false) {
    clearTimeout(this.timer);
    const revision = this.revision;
    let map;
    try {
      map = this.snapshot();
    } catch (error) {
      this.invalid(error);
      return false;
    }
    try {
      await library.save(this.id, map);
      this.refresh();
      if (revision !== this.revision) return false;
      this.saved = true;
      this.selectedId = this.id;
      this.remove.disabled = false;
      this.editor._setDirty(false);
      if (!auto) this.editor._toast(t('Map saved'));
      return true;
    } catch {
      this.storageError();
      return false;
    }
  }

  async share() {
    try {
      const url = await shareUrl(this.snapshot());
      try {
        await navigator.clipboard.writeText(url);
        this.editor._toast(t('Link copied'));
      } catch {
        prompt(t('Share map'), url);
      }
    } catch {
      this.editor._toast(t('Cannot share this map. Try exporting it.'));
    }
  }
}
