import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const { pageUrl, battlefieldUrl, resolveLegacyHashRedirect } = await import('../public/src/app/routes.js');

function withPath(pathname, fn) {
  const previous = globalThis.location;
  globalThis.location = { pathname };
  try {
    fn();
  } finally {
    if (previous === undefined) delete globalThis.location;
    else globalThis.location = previous;
  }
}

/** Resolves a relative link against the page it is used on. */
const resolve = (href, pathname) => new URL(href, `https://example.test${pathname}`).pathname;

test('clean-URL site never links to .html pages', () => {
  withPath('/battlefield', () => {
    for (const page of ['index', 'campaign', 'survival', 'contracts', 'howToPlay', 'walkthrough', 'changelog']) {
      assert.doesNotMatch(pageUrl(page), /\.html/, page);
    }
    assert.equal(resolve(pageUrl('index'), '/battlefield'), '/');
    assert.equal(resolve(pageUrl('unknown-page'), '/battlefield'), '/');
    assert.doesNotMatch(resolveLegacyHashRedirect('#/about'), /\.html/);
  });
});

test('translated pages reach the battlefield at the site root in every locale', () => {
  for (const locale of ['es', 'pt-br', 'de', 'fr']) {
    const from = `/${locale}/campaign`;
    withPath(from, () => {
      assert.equal(resolve(battlefieldUrl('mission_01'), from), '/battlefield', locale);
      assert.equal(resolve(pageUrl('changelog'), from), '/changelog', locale);
      // Translated twins stay inside the locale directory.
      assert.equal(resolve(pageUrl('enemies'), from), `/${locale}/enemies`, locale);
    });
  }
});

test('itch.io build keeps .html links', () => {
  withPath('/html/123/campaign.html', () => {
    assert.equal(pageUrl('campaign'), './campaign.html');
    assert.equal(battlefieldUrl('m1'), './battlefield.html?mission=m1');
  });
});

test('battlefield.html registers importmap without static modulepreload links', () => {
  const html = fs.readFileSync(path.resolve('public/battlefield.html'), 'utf8');
  const importMapMatch = html.match(/<script\s+type="importmap">\s*([\s\S]*?)\s*<\/script>/);
  assert.ok(importMapMatch, 'battlefield.html must define an importmap');
  const importMap = JSON.parse(importMapMatch[1]);
  assert.equal(importMap.imports?.three, './vendor/three/build/three.module.js');
  assert.doesNotMatch(html, /<link\b[^>]*rel=["']modulepreload["']/i);
  const mainMatches = html.match(/\.\/src\/main\.js/g) || [];
  assert.equal(mainMatches.length, 1, 'battlefield.html must reference ./src/main.js once for browser-smoke replacement');
  assert.match(html, /<script\s+type="module"\s+src="\.\/src\/main\.js"><\/script>/);
});
