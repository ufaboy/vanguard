import { t, getLocale } from '../src/i18n/index.js';
import { isImported, library } from '../editor/src/storage.js';
import { cleanText, fromFragment, importMap, MAX_BYTES, portableMap, shareUrl } from '../editor/src/portable.js';
import { drawPreview } from './preview.js';

const byId = id => document.getElementById(id);
const canvas = document.querySelector('canvas');
const locale = getLocale();
const list = byId('list');
let selected;
let generation = 0;

document.title = t('Workshop') + ' — BATTLE TANK';
document.querySelector('h1').textContent = t('Workshop');
byId('home').textContent = '← ' + t('Main menu');
byId('home').href = locale === 'en' ? '/' : '/' + locale.toLowerCase() + '/';
byId('create').textContent = '＋ ' + t('Create map');
byId('import').textContent = t('Import map');
byId('label').textContent = t('My maps');
byId('empty').textContent = t('Your saved maps will appear here.');
byId('play').querySelector('.start-text').textContent = t('Play');
byId('share').textContent = t('Share map');
byId('delete').textContent = t('Delete map');
const details = byId('details');
const nameInput = byId('map-name');
const descriptionInput = byId('description');
details.querySelector('label[for="map-name"]').textContent = t('Map name');
details.querySelector('label[for="description"]').textContent = t('Description');
byId('save').textContent = t('Save changes');
byId('cancel').title = t('Cancel');

// A stored record that no longer passes validation is a map problem, not a storage failure.
function validMap(map) {
  try {
    return portableMap(map);
  } catch {
    return null;
  }
}

function notice(text = '', error = false) {
  const region = byId('notice');
  region.hidden = !text;
  region.classList.toggle('error', error);
  region.textContent = text;
}

function syncDetails() {
  const changed = nameInput.value !== nameInput.defaultValue
    || descriptionInput.value !== descriptionInput.defaultValue;
  byId('save').disabled = !changed || !cleanText(nameInput.value).trim();
  byId('cancel').hidden = !changed;
}

function display(record) {
  selected = record;
  const map = record?.map;
  const shared = record && isImported(record.id);
  byId('actions').hidden = !record;
  byId('play').hidden = !record;
  byId('kind').textContent = map ? '40 × 40  /  ' + (shared ? t('Shared map') : t('My maps')) : t('Workshop');
  byId('name').textContent = map ? map.name || t('Untitled map') : t('Create & Play');
  // Your own maps are edited in the form; shared maps and the empty state show plain text.
  const editable = !!map && !shared;
  const intro = byId('intro');
  intro.textContent = map ? map.subtitle : t('Create a map, import a file or open a shared link.');
  intro.hidden = editable || !intro.textContent;
  details.hidden = !editable;
  if (editable) {
    nameInput.value = nameInput.defaultValue = map.name;
    descriptionInput.value = descriptionInput.defaultValue = map.subtitle;
  }
  syncDetails();
  drawPreview(canvas, map);
  for (const button of list.children) {
    button.setAttribute('aria-current', String(button.dataset.id === record?.id));
  }
  if (!record) return;
  const query = '?id=' + encodeURIComponent(record.id);
  byId('play').href = '/battlefield.html?customMap=' + encodeURIComponent(record.id);
  byId('edit').href = '/editor/' + query;
  byId('edit').textContent = shared ? t('Edit a copy') : t('Map Editor');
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
    byId('count').textContent = rows.length;
    byId('empty').hidden = !!rows.length;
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
    history.replaceState(null, '', '/workshop/' + query);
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

details.oninput = syncDetails;
// type="reset" restores the default values; refresh the buttons once it has.
details.onreset = () => setTimeout(syncDetails);
details.onsubmit = async event => {
  event.preventDefault();
  const record = selected;
  if (!record || isImported(record.id)) return;
  const name = cleanText(nameInput.value).trim();
  if (!name) return;
  let map;
  try {
    map = portableMap({ ...record.map, name, subtitle: cleanText(descriptionInput.value).trim() });
  } catch {
    return notice(t('Invalid or unsupported map'), true);
  }
  try {
    await library.save(record.id, map);
  } catch {
    return notice(t('Cannot access the map library.'), true);
  }
  await load(record.id);
  notice(t('Map saved'));
};

byId('import').onclick = () => byId('file').click();
byId('file').onchange = event => {
  const [file] = event.target.files;
  event.target.value = '';
  if (file) load(null, file);
};
byId('share').onclick = async () => {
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
byId('delete').onclick = async () => {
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