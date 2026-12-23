import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseValuationBag, formatValuationMarkdown, hasValuationPoints } from './valuation.js';

const emptyDedicated = {
  symbol: 'AAPL',
  valuationData: {
    peRatioData: null,
    priceToBookData: null,
    pegRatioData: null,
    dividendYieldData: null,
    evEbitdaData: null,
    psRatioData: null
  }
};

const analysis = {
  otherData: {
    valuationHistorical: {
      peRatioData: [
        { name: '2023-01-03', value: 20 },
        { name: '2023-12-29', value: 28.4 },
        { name: '2024-12-31', value: 35.15 }
      ],
      priceToBookData: null,
      pegRatioData: null,
      dividendYieldData: null,
      evEbitdaData: null,
      priceToSalesData: [
        { name: '2023-12-29', value: 7.25 },
        { name: '2024-06-01', value: 8.1 },
        { name: '2024-12-31', value: 9.5 }
      ],
      psRatioData: null
    }
  }
};

test('un objet de séries nulles n’est pas traité comme des données', () => {
  assert.equal(hasValuationPoints(emptyDedicated.valuationData), false);
  const text = formatValuationMarkdown('AAPL', emptyDedicated.valuationData);
  assert.match(text, /No historical valuation series/);
  assert.equal(text.includes('| — |'), false);
});

test('si /valuation est vide, on lit valuationHistorical de l’analyse', () => {
  const bag = chooseValuationBag(emptyDedicated, analysis);
  assert.equal(hasValuationPoints(bag), true);
  const text = formatValuationMarkdown('AAPL', bag);
  assert.match(text, /\| Year \| P\/E \| P\/S \|/);
  assert.match(text, /\| 2023 \| 28\.4 \| 7\.3 \|/);
  assert.match(text, /\| 2024 \| 35\.1 \| 9\.5 \|/);
  assert.match(text, /Series missing from the source: P\/B, PEG, Dividend yield, EV\/EBITDA/);
  assert.equal(text.includes('| null |'), false);
});

test('priceToSalesData est préféré à psRatioData vide', () => {
  const bag = {
    psRatioData: null,
    priceToSalesData: [{ name: '2024-12-31', value: 8 }]
  };
  const text = formatValuationMarkdown('MSFT', bag, { years: 5 });
  assert.match(text, /\| 2024 \| 8\.0 \|/);
});
