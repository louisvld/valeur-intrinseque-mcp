import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveSymbol,
  resolveSymbols,
  isMissingPrice,
  symbolErrorResult,
  coveredStockCount,
  rankCoveredStocks,
  coveredSectorLabel
} from './symbols.js';

test('LVMH se résout en MC.PA', () => {
  const resolved = resolveSymbol('LVMH');
  assert.equal(resolved.ok, true);
  assert.equal(resolved.symbol, 'MC.PA');
});

test('TotalEnergies se résout en TTE.PA et Apple en AAPL', () => {
  assert.equal(resolveSymbol('TotalEnergies').symbol, 'TTE.PA');
  assert.equal(resolveSymbol('Apple').symbol, 'AAPL');
  assert.equal(resolveSymbol('aapl').symbol, 'AAPL');
});

test('AAPL reste inchangé', () => {
  const resolved = resolveSymbol('AAPL');
  assert.equal(resolved.ok, true);
  assert.equal(resolved.symbol, 'AAPL');
});

test('coffee maker renvoie une erreur avec 3 à 5 suggestions', () => {
  const resolved = resolveSymbol('coffee maker');
  assert.equal(resolved.ok, false);
  assert.ok(Array.isArray(resolved.suggestions));
  assert.ok(resolved.suggestions.length >= 3 && resolved.suggestions.length <= 5);

  const err = symbolErrorResult('coffee maker', resolved.suggestions);
  assert.equal(err.isError, true);
  const text = err.content[0].text;
  assert.match(text, /coffee maker/i);
  assert.match(text, /Suggested tickers|Tickers suggérés/i);
  assert.match(text, /AAPL/);
  assert.match(text, /MC\.PA/);
  assert.equal(text.includes('tool_error'), false);
  const suggestionLines = text.split('\n').filter((line) => line.startsWith('- '));
  assert.ok(suggestionLines.length >= 3 && suggestionLines.length <= 5);
  assert.equal(text.includes('0.00'), false);
});

test('prix nul ou absent est détecté', () => {
  assert.equal(isMissingPrice(null), true);
  assert.equal(isMissingPrice(undefined), true);
  assert.equal(isMissingPrice(0), true);
  assert.equal(isMissingPrice('0'), true);
  assert.equal(isMissingPrice(12.5), false);
});

test('resolveSymbols échoue sur le premier symbole invalide', () => {
  const ok = resolveSymbols(['AAPL', 'MSFT']);
  assert.deepEqual(ok, { ok: true, symbols: ['AAPL', 'MSFT'] });

  const bad = resolveSymbols(['AAPL', 'coffee maker']);
  assert.equal(bad.ok, false);
  assert.equal(bad.input, 'coffee maker');
  assert.ok(bad.suggestions.length >= 3);
});

test('la table locale couvre les pages analyse SEO', () => {
  assert.ok(coveredStockCount() >= 30);
  const suggestions = rankCoveredStocks('LVMH', 5);
  assert.equal(suggestions[0].symbol, 'MC.PA');
});

test('FR0000120321 se résout en OR.PA', () => {
  const resolved = resolveSymbol('FR0000120321');
  assert.equal(resolved.ok, true);
  assert.equal(resolved.symbol, 'OR.PA');
});

test('AZN.L et AstraZeneca se résolvent en AZN.L', () => {
  assert.equal(resolveSymbol('AZN.L').symbol, 'AZN.L');
  assert.equal(resolveSymbol('azn.l').symbol, 'AZN.L');
  assert.equal(resolveSymbol('AstraZeneca').symbol, 'AZN.L');
  assert.equal(resolveSymbol('GB0009895292').symbol, 'AZN.L');
});

test('NVDA a un secteur couvert pour le screener', () => {
  assert.equal(coveredSectorLabel('NVDA'), 'Technology');
  assert.equal(coveredSectorLabel('AZN.L'), 'Healthcare');
});

test('un ISIN hors table locale est transmis à l’API', () => {
  const resolved = resolveSymbol('US0378331005');
  assert.equal(resolved.ok, true);
  assert.equal(resolved.symbol, 'AAPL');
  const passthrough = resolveSymbol('JP3633400001');
  assert.equal(passthrough.ok, true);
  assert.equal(passthrough.symbol, 'JP3633400001');
});
