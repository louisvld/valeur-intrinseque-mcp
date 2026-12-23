import test from 'node:test';
import assert from 'node:assert/strict';
import {
  stockPageUrl,
  pickPublishedValuation,
  formatPublishedValuationLines,
  screenerValuationCells
} from './publishedValuation.js';

test('stockPageUrl pointe vers la page analyse', () => {
  assert.equal(stockPageUrl('MC.PA'), 'https://valeur-intrinseque.fr/en/analyse/MC.PA/');
  assert.equal(stockPageUrl('mc.pa', 'fr'), 'https://valeur-intrinseque.fr/fr/analyse/MC.PA/');
});

test('pickPublishedValuation lit le cache public sans inventer', () => {
  const v = pickPublishedValuation({
    symbol: 'MC.PA',
    intrinsicValue: 358,
    marginOfSafety: -10.7,
    currentPrice: 400.95,
    currency: 'EUR',
    url: 'https://valeur-intrinseque.fr/fr/analyse/MC.PA/'
  });
  assert.equal(v.intrinsicValue, 358);
  assert.equal(v.marginOfSafety, -10.7);
  assert.equal(v.currentPrice, 400.95);
  assert.equal(v.currency, 'EUR');
});

test('formatPublishedValuationLines affiche VI, cours, date du cours et marge', () => {
  const text = formatPublishedValuationLines({
    symbol: 'MC.PA',
    intrinsicValue: 358,
    marginOfSafety: -10.7,
    currentPrice: 400.95,
    priceAsOf: '2026-12-14',
    currency: 'EUR',
    url: 'https://valeur-intrinseque.fr/en/analyse/MC.PA/'
  }, {
    intrinsic: 'Intrinsic value',
    priceNow: 'Current price',
    priceAsOf: 'price as of',
    margin: 'Margin of safety'
  });
  assert.match(text, /Intrinsic value/);
  assert.match(text, /358/);
  assert.match(text, /EUR/);
  assert.match(text, /Current price/);
  assert.match(text, /400\.95/);
  assert.match(text, /price as of 2026-12-14/);
  assert.match(text, /Margin of safety/);
  assert.match(text, /-10\.7%/);
  assert.equal(/graham/i.test(text), false);
});

test('pickPublishedValuation expose priceAsOf', () => {
  const v = pickPublishedValuation({
    symbol: 'NVDA',
    currentPrice: 123.62,
    priceAsOf: '2026-12-14',
    currency: 'USD'
  });
  assert.equal(v.currentPrice, 123.62);
  assert.equal(v.priceAsOf, '2026-12-14');
});

test('null → not available yet + lien page action', () => {
  const text = formatPublishedValuationLines(
    { symbol: 'ZZZZ', score: 10, url: 'https://valeur-intrinseque.fr/en/analyse/ZZZZ/' },
    {
      intrinsic: 'Intrinsic value',
      priceNow: 'Current price',
      margin: 'Margin of safety',
      ivUnavailable: 'not available yet'
    },
    { symbol: 'ZZZZ' }
  );
  assert.match(text, /not available yet/);
  assert.match(text, /https:\/\/valeur-intrinseque\.fr\/en\/analyse\/ZZZZ\//);
  assert.equal(text.includes('provisional'), false);
});

test('screenerValuationCells n’invente pas de marge', () => {
  const cells = screenerValuationCells({
    symbol: 'AAPL',
    intrinsicValue: 88.92,
    marginOfSafety: -75.2,
    currentPrice: 358.54,
    currency: 'USD'
  });
  assert.match(cells.iv, /88\.92/);
  assert.match(cells.price, /358\.54/);
  assert.equal(cells.margin, '-75.2%');
  assert.equal(cells.missing, false);

  const empty = screenerValuationCells({ symbol: 'X' }, { symbol: 'X' });
  assert.equal(empty.iv, '—');
  assert.equal(empty.margin, '—');
  assert.equal(empty.missing, true);
});

test('non_computable → libellé, pas de chiffre inventé', () => {
  const v = pickPublishedValuation({
    symbol: 'TM',
    valuationStatus: 'non_computable',
    computable: false,
    intrinsicValue: 26679,
    marginOfSafety: 14664,
    currentPrice: 180,
    currency: 'USD'
  }, { lang: 'en' });
  assert.equal(v.intrinsicValue, null);
  assert.equal(v.marginOfSafety, null);
  assert.equal(v.valuationStatus, 'non_computable');

  const text = formatPublishedValuationLines({
    symbol: 'TM',
    valuationStatus: 'non_computable',
    computable: false,
    currentPrice: 180,
    currency: 'USD'
  }, {
    intrinsic: 'Intrinsic value',
    priceNow: 'Current price',
    margin: 'Margin of safety',
    notComputable: 'not computable'
  }, { lang: 'en' });
  assert.match(text, /not computable/);
  assert.equal(/26679/.test(text), false);

  const cells = screenerValuationCells({
    symbol: 'TM',
    valuationStatus: 'non_computable',
    computable: false,
    currentPrice: 180,
    currency: 'USD'
  }, { lang: 'fr' });
  assert.equal(cells.excludeFromRanking, true);
  assert.match(cells.iv, /non calculable/);
});
