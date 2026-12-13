import { attachSettingsModal } from '../app/shell.js';
import { t, getLocale } from '../i18n/index.js';
import { isImported, library } from '../../editor/src/storage.js';
import { fromFragment, importMap, MAX_BYTES, portableMap, shareUrl } from '../../editor/src/portable.js';
import { drawPreview } from './workshop-preview.js';

const byId = id => document.getElementById(id);
const root = byId('root') || document.body;
if (root) attachSettingsModal(root);

const canvas = byId('workshop-canvas');
const locale = getLocale();
const list = byId('workshop-list');
let selected;
let generation = 0;

// A stored record that no longer passes validation is a map problem, not a storage failure.
function validMap(map) {
  try {
    return portableMap(map);
  } catch {
    return null;
  }
}

function notice(text = '', error = false) {
  const region = byId('workshop-notice');
  region.hidden = !text;
  region.classList.toggle('error', error);
  region.textContent = text;
}

function display(record) {
  selected = record;
  const map = record?.map;
  const shared = record && isImported(record.id);
  byId('workshop-actions').hidden = !record;
  byId('workshop-play').hidden = !record;
  byId('workshop-kind').textContent = map ? '40 × 40  /  ' + (shared ? t('Shared map') : t('My maps')) : t('Workshop');
  byId('workshop-name').textContent = map ? map.name || t('Untitled map') : t('Create & Play');
  const intro = byId('workshop-intro');
  intro.textContent = map ? map.subtitle : t('Create a map, import a file or open a shared link.');
  intro.hidden = !intro.textContent;
  drawPreview(canvas, map);
  for (const button of list.children) {
    button.setAttribute('aria-current', String(button.dataset.id === record?.id));
  }
  if (!record) return;
  const query = '?id=' + encodeURIComponent(record.id);
  byId('workshop-play').href = '/battlefield.html?customMap=' + encodeURIComponent(record.id);
  byId('workshop-edit').href = '/editor/' + query;
  byId('workshop-edit').textContent = shared ? t('Edit a copy') : t('Map Editor');
}

async function load(id, file, battleError = false) {
  const token = ++generation;
  const hash = location.hash;
  const importing = !!(hash || file);
  display(null);
  notice(importing ? t('Checking map…') : '');
  let message = '';
  let failed = false;
  try {
    if (importing) {
      let map;
      try {
        if (file && file.size > MAX_BYTES) throw new RangeError();
        map = file ? importMap(await file.text()) : await fromFragment(hash);
      } catch {
        failed = true;
        message = t('Invalid or unsupported map');
      }
      if (token !== generation) return;
      if (map) {
        notice(t('Saving map…'));
        const result = await library.importShared(map);
        if (token !== generation) return;
        if (result) {
          id = result.id;
          message = result.exists ? t('Already in My maps') : t('Map saved');
        } else {
          failed = true;
          message = t('Shared map limit reached. Delete a shared map to import another.');
        }
      }
    }
    const rows = await library.list();
    if (token !== generation) return;
    list.replaceChildren();
    byId('workshop-count').textContent = rows.length;
    const hasMaps = rows.length > 0;
    byId('workshop-empty').hidden = hasMaps;
    byId('workshop-nav').hidden = !hasMaps;
    byId('workshop-workspace').hidden = !hasMaps;
    for (const row of rows) {
      const button = document.createElement('button');
      button.dataset.id = row.id;
      button.textContent = row.name || t('Untitled map');
      const date = document.createElement('time');
      date.dateTime = new Date(row.updated).toISOString();
      date.textContent = new Date(row.updated).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
      button.append(date);
      button.onclick = () => load(row.id);
      list.append(button);
    }
    if (!failed && (id || rows.length)) {
      const record = await library.get(id || rows[0].id);
      if (token !== generation) return;
      const map = record && validMap(record.map);
      if (map) {
        display({ ...record, map });
        list.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
      } else {
        failed = true;
        message = t('Invalid or unsupported map');
      }
    }
    const query = selected ? '?id=' + encodeURIComponent(selected.id) : '';
    history.replaceState(null, '', location.pathname + query);
    // The player just pressed Play, so the battle failure is the news even if the map is also bad.
    if (battleError) {
      message = t('Could not start the battle.');
      failed = true;
    }
    notice(message, failed);
  } catch {
    if (token === generation) notice(t('Cannot access the map library.'), true);
  }
}

for (const button of document.querySelectorAll('[data-workshop-import]')) {
  button.onclick = () => byId('workshop-file').click();
}
byId('workshop-file').onchange = event => {
  const [file] = event.target.files;
  event.target.value = '';
  if (file) load(null, file);
};
byId('workshop-share').onclick = async () => {
  try {
    const url = await shareUrl(selected.map);
    try {
      await navigator.clipboard.writeText(url);
      notice(t('Link copied'));
    } catch {
      prompt(t('Share map'), url);
    }
  } catch {
    notice(t('Cannot share this map. Try exporting it.'), true);
  }
};
byId('workshop-delete').onclick = async () => {
  if (!selected || !confirm(t('Delete this saved map?'))) return;
  try {
    await library.remove(selected.id);
    await load();
  } catch {
    notice(t('Cannot access the map library.'), true);
  }
};
const openLocation = () => {
  const params = new URLSearchParams(location.search);
  return load(params.get('id'), null, params.has('battleError'));
};
window.addEventListener('hashchange', openLocation);
window.addEventListener('pageshow', event => {
  if (event.persisted) openLocation();
});
openLocation();
