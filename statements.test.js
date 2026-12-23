import test from 'node:test';
import assert from 'node:assert/strict';
import { formatFinancialStatement } from './statements.js';

const fixture = {
  companyData: { financialsAnnual: {} },
  financials: {
    income: [
      { calendarYear: '2025', reportedCurrency: 'USD', revenue: 416161000000, netIncome: 112010000000, eps: 7.49 },
      { calendarYear: '2024', reportedCurrency: 'USD', revenue: 391035000000, netIncome: 93736000000, eps: 6.11 }
    ],
    balance: [
      { calendarYear: '2025', reportedCurrency: 'USD', totalAssets: 364980000000 }
    ],
    cash: [
      { calendarYear: '2025', reportedCurrency: 'USD', freeCashFlow: 108807000000 }
    ]
  }
};

test('income lit financials.income même si financialsAnnual est vide', () => {
  const text = formatFinancialStatement(fixture, 'aapl', 'income');
  assert.match(text, /Income statement — AAPL/);
  assert.match(text, /\| Revenue \| 416\.16B \| 391\.04B \|/);
  assert.match(text, /\| Eps \| 7\.49 \| 6\.11 \|/);
  assert.equal(text.includes('Aucune donnée'), false);
});

test('cashflow lit financials.cash', () => {
  const text = formatFinancialStatement(fixture, 'AAPL', 'cashflow');
  assert.match(text, /Cash flow statement — AAPL/);
  assert.match(text, /Free Cash Flow/);
  assert.match(text, /108\.81B/);
});

test('get_financial_statements income sur l’API réelle (AAPL)', async () => {
  const res = await fetch('https://valeur-intrinseque.fr/api/graham/AAPL', {
    headers: { Accept: 'application/json', 'User-Agent': 'valeur-intrinseque-mcp/1.0.6' },
    signal: AbortSignal.timeout(90000)
  });
  assert.equal(res.ok, true, `HTTP ${res.status}`);
  const payload = await res.json();
  const text = formatFinancialStatement(payload, 'AAPL', 'income');
  assert.match(text, /Income statement — AAPL/);
  assert.match(text, /\| Revenue \|/);
  assert.match(text, /\| 20\d{2} \|/);
  assert.equal(text.includes('Aucune donnée'), false);
  assert.equal(/\d+(?:\.\d+)?[TMBK]/.test(text), true);
});
