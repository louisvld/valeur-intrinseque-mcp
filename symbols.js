/**
 * Résolution locale d'un nom d'entreprise ou d'un ticker approximatif
 * vers un symbole couvert par le site (/fr/analyse/<SYMBOLE>/).
 * Pas d'appel de recherche externe : uniquement la table covered-stocks.json.
 */

import { readFileSync } from 'node:fs';
import { t } from './copy.js';

const STOCKS = JSON.parse(
  readFileSync(new URL('./covered-stocks.json', import.meta.url), 'utf8')
);

const ISIN_ALIASES = {
  US30231G1022: 'XOM'
};

const ISIN_FORMAT = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;

function normalizeIsin(value) {
  return String(value || '').toUpperCase().replace(/[\s-]+/g, '').trim();
}

function isIsinFormat(value) {
  return ISIN_FORMAT.test(normalizeIsin(value));
}

/** Alias courants → ticker canonique (en plus de nameFr / nameEn). */
const ALIASES = {
  LVMH: 'MC.PA',
  'LOUIS VUITTON': 'MC.PA',
  MOET: 'MC.PA',
  'MOËT': 'MC.PA',
  TOTAL: 'TTE.PA',
  TOTALENERGIES: 'TTE.PA',
  APPLE: 'AAPL',
  GOOGLE: 'GOOGL',
  ALPHABET: 'GOOGL',
  GOOG: 'GOOGL',
  'BRK.B': 'BRK-B',
  BRKB: 'BRK-B',
  HERMES: 'RMS.PA',
  HERMÈS: 'RMS.PA',
  LOREAL: 'OR.PA',
  "L'OREAL": 'OR.PA',
  "L'ORÉAL": 'OR.PA',
  MICROSOFT: 'MSFT',
  AMAZON: 'AMZN',
  NVIDIA: 'NVDA',
  META: 'META',
  FACEBOOK: 'META',
  TESLA: 'TSLA',
  NESTLE: 'NESN.SW',
  NESTLÉ: 'NESN.SW',
  SANOFI: 'SAN.PA',
  AIRBUS: 'AIR.PA',
  SCHNEIDER: 'SU.PA',
  'AIR LIQUIDE': 'AI.PA',
  SHELL: 'SHEL.L',
  SIEMENS: 'SIE.DE',
  ROCHE: 'ROG.SW',
  NOVARTIS: 'NOVN.SW',
  ASML: 'ASML.AS',
  DISNEY: 'DIS',
  'WALT DISNEY': 'DIS',
  BERKSHIRE: 'BRK-B',
  'JOHNSON & JOHNSON': 'JNJ',
  JNJ: 'JNJ',
  EXXON: 'XOM',
  'COCA COLA': 'KO',
  'COCA-COLA': 'KO',
  WALMART: 'WMT',
  NETFLIX: 'NFLX',
  VISA: 'V',
  MASTERCARD: 'MA',
  COSTCO: 'COST',
  'HOME DEPOT': 'HD',
  'JP MORGAN': 'JPM',
  JPMORGAN: 'JPM',
  BNP: 'BNP.PA',
  'BNP PARIBAS': 'BNP.PA',
  SAFRAN: 'SAF.PA',
  ADYEN: 'ADYEN.AS',
  ALLIANZ: 'ALV.DE',
  ESSILOR: 'EL.PA',
  ESSILORLUXOTTICA: 'EL.PA',
  VINCI: 'DG.PA',
  AXA: 'CS.PA',
  DASSAULT: 'DSY.PA',
  'DASSAULT SYSTEMES': 'DSY.PA',
  'DASSAULT SYSTÈMES': 'DSY.PA',
  THALES: 'HO.PA',
  THALÈS: 'HO.PA',
  CAPGEMINI: 'CAP.PA',
  'DEUTSCHE TELEKOM': 'DTE.DE',
  'MUNICH RE': 'MUV2.DE',
  MUNICHRE: 'MUV2.DE',
  ADIDAS: 'ADS.DE',
  INFINEON: 'IFX.DE',
  BEIERSDORF: 'BEI.DE',
  'ASM INTERNATIONAL': 'ASM.AS',
  ASMI: 'ASM.AS',
  PROSUS: 'PRX.AS',
  HEINEKEN: 'HEIA.AS',
  'WOLTERS KLUWER': 'WKL.AS',
  INDITEX: 'ITX.MC',
  ZARA: 'ITX.MC',
  IBERDROLA: 'IBE.MC',
  'INTESA SANPAOLO': 'ISP.MI',
  INTESA: 'ISP.MI',
  RICHEMONT: 'CFR.SW',
  ZURICH: 'ZURN.SW',
  'ZURICH INSURANCE': 'ZURN.SW',
  ASTRAZENECA: 'AZN.L'
};

const RESOLVE_THRESHOLD = 70;
const SUGGESTION_COUNT = 5;

function fold(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9.&'/-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function compact(value) {
  return fold(value).replace(/[^A-Z0-9]/g, '');
}

function tokens(value) {
  return fold(value)
    .split(/[^A-Z0-9]+/)
    .filter((token) => token.length > 1);
}

function levenshtein(a, b) {
  const s = String(a || '');
  const t = String(b || '');
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;
  const rows = Array.from({ length: s.length + 1 }, () => new Array(t.length + 1).fill(0));
  for (let i = 0; i <= s.length; i += 1) rows[i][0] = i;
  for (let j = 0; j <= t.length; j += 1) rows[0][j] = j;
  for (let i = 1; i <= s.length; i += 1) {
    for (let j = 1; j <= t.length; j += 1) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      rows[i][j] = Math.min(
        rows[i - 1][j] + 1,
        rows[i][j - 1] + 1,
        rows[i - 1][j - 1] + cost
      );
    }
  }
  return rows[s.length][t.length];
}

function similarityScore(query, candidate) {
  const q = compact(query);
  const c = compact(candidate);
  if (!q || !c) return 0;
  if (q === c) return 100;
  if (c.startsWith(q) && q.length >= 3) return 88;
  if (q.startsWith(c) && c.length >= 3) return 84;
  if (c.includes(q) && q.length >= 4) return 76;
  if (q.includes(c) && c.length >= 4) return 72;
  const dist = levenshtein(q, c);
  const maxLen = Math.max(q.length, c.length);
  if (maxLen <= 0) return 0;
  const ratio = 1 - dist / maxLen;
  if (ratio >= 0.75 && dist <= 2) return Math.round(60 + ratio * 30);
  if (ratio >= 0.6 && dist <= 3 && maxLen <= 12) return Math.round(45 + ratio * 25);
  return 0;
}

function tokenOverlapScore(query, candidate) {
  const qTokens = tokens(query);
  const cTokens = tokens(candidate);
  if (!qTokens.length || !cTokens.length) return 0;
  const cSet = new Set(cTokens);
  let hits = 0;
  for (const token of qTokens) {
    if (cSet.has(token)) hits += 1;
    else if ([...cSet].some((other) => similarityScore(token, other) >= 84)) hits += 0.7;
  }
  if (!hits) return 0;
  return Math.min(92, Math.round((hits / qTokens.length) * 90));
}

function scoreStock(query, stock) {
  const symbol = String(stock.symbol || '').toUpperCase();
  const names = [stock.nameFr, stock.nameEn, symbol].filter(Boolean);
  let best = similarityScore(query, symbol);
  if (fold(query) === symbol) best = Math.max(best, 100);
  for (const name of names) {
    best = Math.max(best, similarityScore(query, name), tokenOverlapScore(query, name));
    if (fold(query) === fold(name)) best = Math.max(best, 100);
  }
  return { symbol, name: stock.nameFr || stock.nameEn || symbol, score: best };
}

function catalogBySymbol() {
  const map = new Map();
  for (const stock of STOCKS) {
    map.set(String(stock.symbol || '').toUpperCase(), stock);
  }
  return map;
}

const BY_SYMBOL = catalogBySymbol();

function catalogByIsin() {
  const map = new Map();
  for (const stock of STOCKS) {
    const isin = normalizeIsin(stock.isin);
    if (isin) map.set(isin, stock);
  }
  for (const [isin, symbol] of Object.entries(ISIN_ALIASES)) {
    const stock = BY_SYMBOL.get(symbol);
    if (stock) map.set(isin, stock);
  }
  return map;
}

const BY_ISIN = catalogByIsin();

function defaultSuggestions() {
  return ['AAPL', 'MC.PA', 'MSFT', 'TTE.PA', 'OR.PA']
    .filter((symbol) => BY_SYMBOL.has(symbol))
    .slice(0, SUGGESTION_COUNT);
}

/**
 * Classe les titres couverts pour une requête (meilleur score d'abord).
 * @param {string} query
 * @param {number} [limit]
 */
export function rankCoveredStocks(query, limit = SUGGESTION_COUNT) {
  const ranked = STOCKS
    .map((stock) => scoreStock(query, stock))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.symbol.localeCompare(b.symbol);
    });
  const positive = ranked.filter((row) => row.score > 0);
  const pool = positive.length ? positive : ranked;
  return pool.slice(0, Math.max(3, Math.min(limit, SUGGESTION_COUNT)));
}

/**
 * @param {string} input
 * @returns {{ ok: true, symbol: string, name?: string } | { ok: false, suggestions: Array<{symbol:string,name:string,score:number}> }}
 */
export function resolveSymbol(input) {
  const raw = String(input || '').trim();
  if (!raw) {
    return { ok: false, suggestions: rankCoveredStocks('', SUGGESTION_COUNT) };
  }

  const folded = fold(raw);
  const upper = raw.toUpperCase().trim();
  const isin = normalizeIsin(raw);

  if (isIsinFormat(isin) && BY_ISIN.has(isin)) {
    const stock = BY_ISIN.get(isin);
    return { ok: true, symbol: stock.symbol, name: stock.nameFr || stock.nameEn };
  }

  // ISIN hors table locale : laisser l'API résoudre (même contrat que /api/public/score).
  if (isIsinFormat(isin)) {
    return { ok: true, symbol: isin, name: isin };
  }

  if (BY_SYMBOL.has(upper)) {
    const stock = BY_SYMBOL.get(upper);
    return { ok: true, symbol: stock.symbol, name: stock.nameFr || stock.nameEn };
  }

  const aliasTarget = ALIASES[folded] || ALIASES[upper] || ALIASES[compact(raw)];
  if (aliasTarget && BY_SYMBOL.has(aliasTarget)) {
    const stock = BY_SYMBOL.get(aliasTarget);
    return { ok: true, symbol: stock.symbol, name: stock.nameFr || stock.nameEn };
  }

  const ranked = STOCKS.map((stock) => scoreStock(raw, stock))
    .sort((a, b) => b.score - a.score || a.symbol.localeCompare(b.symbol));
  const best = ranked[0];
  if (best && best.score >= RESOLVE_THRESHOLD) {
    return { ok: true, symbol: best.symbol, name: best.name };
  }

  const suggestions = (ranked.some((row) => row.score > 0) ? ranked : rankCoveredStocks(raw))
    .slice(0, SUGGESTION_COUNT);
  if (!suggestions.length) {
    return {
      ok: false,
      suggestions: defaultSuggestions().map((symbol) => ({
        symbol,
        name: BY_SYMBOL.get(symbol)?.nameFr || symbol,
        score: 0
      }))
    };
  }
  return { ok: false, suggestions };
}

/**
 * @param {string[]} inputs
 */
export function resolveSymbols(inputs) {
  const list = Array.isArray(inputs) ? inputs : [];
  const symbols = [];
  for (const input of list) {
    const resolved = resolveSymbol(input);
    if (!resolved.ok) {
      return { ok: false, input, suggestions: resolved.suggestions };
    }
    symbols.push(resolved.symbol);
  }
  return { ok: true, symbols };
}

export function isMissingPrice(price) {
  if (price == null || price === '') return true;
  const n = Number(price);
  return !Number.isFinite(n) || n === 0;
}

function formatSuggestions(suggestions) {
  const rows = (suggestions || []).slice(0, SUGGESTION_COUNT);
  if (!rows.length) return defaultSuggestions().map((symbol) => `- ${symbol}`).join('\n');
  return rows
    .map((row) => {
      if (typeof row === 'string') return `- ${row}`;
      const name = row.name && row.name !== row.symbol ? ` — ${row.name}` : '';
      return `- ${row.symbol}${name}`;
    })
    .join('\n');
}

/**
 * Résultat MCP d'erreur explicite (isError) avec 3–5 suggestions.
 */
export function symbolErrorResult(query, suggestions, reason = 'unresolved') {
  const key = reason === 'price' ? 'symbolPriceMissing' : 'symbolUnresolved';
  const text = [
    t(key, { query: String(query || '').trim() || '?' }),
    '',
    t('symbolSuggestions'),
    formatSuggestions(suggestions)
  ].join('\n');
  return {
    isError: true,
    content: [{ type: 'text', text }]
  };
}

const SECTOR_LABELS = {
  tech: 'Technology',
  consumer: 'Consumer',
  financials: 'Financials',
  health: 'Healthcare',
  industrial: 'Industrials',
  energy: 'Energy',
  luxury: 'Luxury'
};

export function coveredSectorLabel(symbol) {
  const stock = BY_SYMBOL.get(String(symbol || '').toUpperCase());
  if (!stock?.sector) return '';
  return SECTOR_LABELS[stock.sector] || stock.sector;
}

export function coveredStockCount() {
  return STOCKS.length;
}

export const __test__ = {
  fold,
  compact,
  similarityScore,
  ALIASES,
  STOCKS,
  RESOLVE_THRESHOLD
};
