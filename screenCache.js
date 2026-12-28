/**
 * Cache mémoire des résultats screen_stocks.
 * Clé canonique : limite, filtres, langue. TTL 15 min, taille bornée.
 */

export const SCREEN_CACHE_TTL_MS = 15 * 60 * 1000;
export const SCREEN_CACHE_MAX = 64;

const store = new Map();

function canonicalNumber(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function canonicalRegion(value) {
  const raw = String(value || '').trim().toUpperCase();
  if (!raw) return '';
  if (raw === 'EUROPE' || raw === 'EU') return 'EU';
  if (raw === 'USA' || raw === 'US') return 'US';
  if (raw === 'ASIE' || raw === 'ASIA') return 'ASIA';
  if (raw === 'CANADA' || raw === 'CA') return 'CA';
  return raw;
}

export function screenStocksCacheKey(args = {}, lang = 'en') {
  const limit = Math.min(Math.max(1, Number(args.limit) || 10), 10);
  return JSON.stringify({
    limit,
    region: canonicalRegion(args.region),
    sector: String(args.sector || '').trim().toLowerCase(),
    minScore: canonicalNumber(args.minScore),
    minMargin: canonicalNumber(args.minMargin),
    lang: lang === 'fr' ? 'fr' : 'en'
  });
}

export function getScreenCache(key, now = Date.now()) {
  const hit = store.get(key);
  if (!hit) return null;
  if (now - hit.at > SCREEN_CACHE_TTL_MS) {
    store.delete(key);
    return null;
  }
  store.delete(key);
  store.set(key, hit);
  return hit.value;
}

export function setScreenCache(key, value, now = Date.now()) {
  if (store.has(key)) store.delete(key);
  store.set(key, { at: now, value });
  while (store.size > SCREEN_CACHE_MAX) {
    const oldest = store.keys().next().value;
    store.delete(oldest);
  }
}

export function clearScreenCache() {
  store.clear();
}

export function screenCacheSize() {
  return store.size;
}
