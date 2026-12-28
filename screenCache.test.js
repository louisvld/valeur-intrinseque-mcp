import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCREEN_CACHE_TTL_MS,
  SCREEN_CACHE_MAX,
  screenStocksCacheKey,
  getScreenCache,
  setScreenCache,
  clearScreenCache,
  screenCacheSize
} from './screenCache.js';

test.beforeEach(() => {
  clearScreenCache();
});

test('TTL screen_stocks entre 10 et 15 minutes', () => {
  assert.equal(SCREEN_CACHE_TTL_MS, 15 * 60 * 1000);
  assert.ok(SCREEN_CACHE_TTL_MS >= 10 * 60 * 1000);
  assert.ok(SCREEN_CACHE_MAX > 0);
});

test('clé canonique : alias de région, langue et filtres sans collision', () => {
  const a = screenStocksCacheKey(
    { limit: 10, region: 'europe', sector: 'Technology', minScore: 70, minMargin: 5 },
    'en'
  );
  const b = screenStocksCacheKey(
    { limit: '10', region: 'EU', sector: 'technology', minScore: '70', minMargin: '5' },
    'en'
  );
  assert.equal(a, b);

  const fr = screenStocksCacheKey(
    { limit: 10, region: 'EU', sector: 'Technology', minScore: 70, minMargin: 5 },
    'fr'
  );
  assert.notEqual(a, fr);

  const us = screenStocksCacheKey(
    { limit: 10, region: 'US', sector: 'Technology', minScore: 70, minMargin: 5 },
    'en'
  );
  assert.notEqual(a, us);

  const otherLimit = screenStocksCacheKey(
    { limit: 5, region: 'EU', sector: 'Technology', minScore: 70, minMargin: 5 },
    'en'
  );
  assert.notEqual(a, otherLimit);
});

test('hit, expiration TTL et éviction LRU bornée', () => {
  const key = screenStocksCacheKey({ limit: 10 }, 'en');
  const now = 2_000_000;
  setScreenCache(key, { content: [{ type: 'text', text: 'ok' }] }, now);
  assert.equal(getScreenCache(key, now + 10).content[0].text, 'ok');
  assert.equal(getScreenCache(key, now + SCREEN_CACHE_TTL_MS + 1), null);

  clearScreenCache();
  for (let i = 0; i < SCREEN_CACHE_MAX + 3; i++) {
    setScreenCache(`k${i}`, { i }, now);
  }
  assert.equal(screenCacheSize(), SCREEN_CACHE_MAX);
  assert.equal(getScreenCache('k0', now), null);
  assert.deepEqual(getScreenCache(`k${SCREEN_CACHE_MAX + 2}`, now), { i: SCREEN_CACHE_MAX + 2 });
});
