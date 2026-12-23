/**
 * Mise en forme des séries de valorisation renvoyées par l'API.
 * Les points sont { name: 'YYYY-MM-DD', value }.
 * Le P/S est publié sous priceToSalesData (analyse complète) ou psRatioData.
 */

import { t } from './copy.js';

const SERIES = [
  ['peRatioData', 'P/E'],
  ['priceToBookData', 'P/B'],
  ['pegRatioData', 'PEG'],
  ['dividendYieldData', 'Rdt dividende'],
  ['evEbitdaData', 'EV/EBITDA'],
  ['priceToSalesData', 'P/S'],
  ['psRatioData', 'P/S'],
  ['priceToFreeCashFlowData', 'P/FCF'],
  ['priceToOperatingCashFlowData', 'P/OCF']
];

function asPoints(value) {
  return Array.isArray(value) ? value : [];
}

function yearOf(point) {
  const year = String(point?.name || point?.date || point?.year || '').slice(0, 4);
  return /^\d{4}$/.test(year) ? year : null;
}

function valueOf(point) {
  const n = Number(point?.value);
  return Number.isFinite(n) ? n : null;
}

export function hasValuationPoints(bag) {
  if (!bag || typeof bag !== 'object' || Array.isArray(bag)) return false;
  return SERIES.some(([key]) => asPoints(bag[key]).some((point) => valueOf(point) != null && yearOf(point)));
}

export function chooseValuationBag(dedicated, analysis) {
  const direct = dedicated?.valuationData;
  if (hasValuationPoints(direct)) return direct;
  const historical = analysis?.otherData?.valuationHistorical;
  if (hasValuationPoints(historical)) return historical;
  return direct && typeof direct === 'object' ? direct : historical || null;
}

function yearlyLast(points) {
  const byYear = new Map();
  for (const point of points) {
    const year = yearOf(point);
    const value = valueOf(point);
    if (!year || value == null) continue;
    const stamp = String(point.name || point.date || year);
    const prev = byYear.get(year);
    if (!prev || stamp >= prev.stamp) byYear.set(year, { year, value, stamp });
  }
  return [...byYear.values()].sort((a, b) => a.year.localeCompare(b.year));
}

function formatMultiple(n) {
  if (n == null || Number.isNaN(n)) return '—';
  return (Math.abs(n) < 2 ? n.toFixed(2) : n.toFixed(1));
}

function mdTable(headers, rows) {
  const sep = headers.map(() => '---');
  return [headers, sep, ...rows].map((row) => `| ${row.join(' | ')} |`).join('\n');
}

export function formatValuationMarkdown(symbol, bag, { years = 10 } = {}) {
  const ticker = String(symbol || '').toUpperCase();
  const lines = [`# ${t('valuationTitle', { ticker })}`];
  if (!hasValuationPoints(bag)) {
    lines.push(t('valuationEmpty'));
    return lines.join('\n');
  }

  const columns = [];
  const byLabel = {};
  for (const [key, label] of SERIES) {
    if (byLabel[label]?.length) continue;
    const yearly = yearlyLast(asPoints(bag[key]));
    if (!yearly.length) continue;
    byLabel[label] = yearly;
    columns.push(label);
  }

  const yearSet = new Set();
  for (const label of columns) {
    for (const row of byLabel[label]) yearSet.add(row.year);
  }
  const shown = [...yearSet].sort().slice(-years);
  const rows = shown.map((year) => [
    year,
    ...columns.map((label) => {
      const hit = byLabel[label].find((row) => row.year === year);
      return hit ? formatMultiple(hit.value) : '—';
    })
  ]);
  lines.push(t('valuationNote'));
  const headers = columns.map((label) => (label === 'Rdt dividende' ? t('seriesDividend') : label));
  lines.push(mdTable([t('year'), ...headers], rows));

  const absent = ['P/B', 'PEG', 'Rdt dividende', 'EV/EBITDA'].filter((label) => !columns.includes(label));
  if (absent.length) {
    const names = absent.map((label) => (label === 'Rdt dividende' ? t('seriesDividend') : label));
    lines.push(t('valuationAbsent', { names: names.join(', ') }));
  }
  return lines.join('\n');
}
