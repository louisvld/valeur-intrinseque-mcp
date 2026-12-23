/**
 * États financiers renvoyés par GET /api/graham/:symbol (backend public).
 * Le backend publie financials.income, financials.balance et financials.cash
 * (pas cashflow). companyData.financialsAnnual est un ancien emplacement.
 */

import { t } from './copy.js';

const STATEMENT_KEYS = {
  income: ['income'],
  balance: ['balance'],
  cashflow: ['cash', 'cashflow']
};

const SKIP_KEYS = new Set([
  'date', 'period', 'symbol', 'reportedCurrency', 'cik', 'fillingDate',
  'acceptedDate', 'calendarYear', 'link', 'finalLink'
]);

function fmtAmount(n, decimals = 2) {
  if (n == null || Number.isNaN(Number(n))) return '—';
  const value = Number(n);
  if (!Number.isFinite(value)) return '—';
  if (Math.abs(value) >= 1e12) return `${(value / 1e12).toFixed(decimals)}T`;
  if (Math.abs(value) >= 1e9) return `${(value / 1e9).toFixed(decimals)}B`;
  if (Math.abs(value) >= 1e6) return `${(value / 1e6).toFixed(decimals)}M`;
  if (Math.abs(value) >= 1e3) return `${(value / 1e3).toFixed(decimals)}K`;
  return value.toFixed(decimals);
}

function mdTable(headers, rows) {
  const sep = headers.map(() => '---');
  return [headers, sep, ...rows].map(r => `| ${r.join(' | ')} |`).join('\n');
}

export function statementRows(payload, statement) {
  const bags = [];
  if (payload?.financials && typeof payload.financials === 'object') bags.push(payload.financials);
  const annual = payload?.companyData?.financialsAnnual;
  if (annual && typeof annual === 'object' && !Array.isArray(annual)) bags.push(annual);
  const keys = STATEMENT_KEYS[statement] || [statement];
  for (const bag of bags) {
    for (const key of keys) {
      const rows = bag[key];
      if (Array.isArray(rows) && rows.length) return rows;
    }
  }
  return [];
}

export function formatFinancialStatement(payload, symbol, statement) {
  const data = statementRows(payload, statement);
  const ticker = String(symbol || '').toUpperCase();
  if (!data.length) {
    return t('statementEmpty', { statement, symbol });
  }

  const years = data.slice(0, 5);
  const allKeys = Object.keys(years[0] || {}).filter(k => !SKIP_KEYS.has(k));
  const currency = years[0].reportedCurrency || 'USD';
  const title = t(`statement_${statement}`) || statement;
  const headers = [t('statementMetric'), ...years.map(y => y.calendarYear || (typeof y.date === 'string' ? y.date.slice(0, 4) : null) || '?')];
  const rows = allKeys.slice(0, 25).map(key => {
    const label = key.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase());
    return [label, ...years.map(y => fmtAmount(y[key]))];
  });

  return [
    `# ${title} — ${ticker}`,
    `*${t('statementCurrency', { currency })}*`,
    '',
    mdTable(headers, rows)
  ].join('\n');
}
