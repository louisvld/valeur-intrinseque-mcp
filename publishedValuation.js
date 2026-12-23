/**
 * Affiche la valeur intrinsèque et la marge de sécurité publiées
 * (cache public Score VI) — jamais de calcul provisoire local.
 */

function finiteNumber(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function stockPageUrl(symbol, lang = 'en') {
  const ticker = String(symbol || '').trim().toUpperCase();
  const locale = lang === 'fr' ? 'fr' : 'en';
  if (!ticker) return `https://valeur-intrinseque.fr/${locale}/`;
  return `https://valeur-intrinseque.fr/${locale}/analyse/${encodeURIComponent(ticker)}/`;
}

/**
 * @param {object|null|undefined} pub — payload /api/public/score/:symbol
 * @returns {{ intrinsicValue: number|null, marginOfSafety: number|null, currentPrice: number|null, priceAsOf: string|null, currency: string, url: string, symbol: string, computable: boolean, valuationStatus: string|null }}
 */
export function pickPublishedValuation(pub, { symbol = '', lang = 'en' } = {}) {
  const ticker = String(pub?.symbol || symbol || '').trim().toUpperCase();
  const currency = String(pub?.currency || '').trim();
  const url = pub?.url || stockPageUrl(ticker, lang);
  const status = pub?.valuationStatus || null;
  const nonComputable =
    status === 'non_computable'
    || pub?.computable === false;
  const notComputableLabel = lang === 'fr' ? 'non calculable' : 'not computable';
  const priceAsOfRaw = pub?.priceAsOf;
  const priceAsOf = typeof priceAsOfRaw === 'string' && /^\d{4}-\d{2}-\d{2}/.test(priceAsOfRaw.trim())
    ? priceAsOfRaw.trim().slice(0, 10)
    : null;
  return {
    symbol: ticker,
    intrinsicValue: nonComputable ? null : finiteNumber(pub?.intrinsicValue ?? pub?.valeurIntrinseque),
    marginOfSafety: nonComputable ? null : finiteNumber(pub?.marginOfSafety ?? pub?.margeDeSecurite),
    currentPrice: finiteNumber(pub?.currentPrice ?? pub?.stockPrice),
    priceAsOf,
    currency,
    url,
    computable: !nonComputable,
    valuationStatus: nonComputable ? 'non_computable' : status,
    notComputableLabel
  };
}

function fmtPrice(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function fmtMargin(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n * 10) / 10;
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded}%`;
}

/**
 * Lignes markdown pour get_intrinsic_value / analyze_stock.
 * @param {object} labels — textes déjà traduits (intrinsic, priceNow, margin, ivUnavailable)
 */
export function formatPublishedValuationLines(pub, labels = {}, { symbol = '', lang = 'en' } = {}) {
  const v = pickPublishedValuation(pub, { symbol, lang });
  const currency = v.currency;
  const lines = [];

  if (v.valuationStatus === 'non_computable') {
    const label = labels.notComputable || v.notComputableLabel || 'not computable';
    lines.push(`**${labels.intrinsic || 'Intrinsic value'} :** ${label}`);
    if (v.currentPrice != null) {
      const asOfBit = v.priceAsOf
        ? ` (${labels.priceAsOf || 'price as of'} ${v.priceAsOf})`
        : '';
      lines.push(`**${labels.priceNow || 'Current price'} :** ${fmtPrice(v.currentPrice)}${currency ? ` ${currency}` : ''}${asOfBit}`);
    }
    lines.push(`**${labels.margin || 'Margin of safety'} :** ${label}`);
    return lines.join('\n');
  }

  if (v.intrinsicValue != null) {
    lines.push(`**${labels.intrinsic || 'Intrinsic value'} :** ${fmtPrice(v.intrinsicValue)}${currency ? ` ${currency}` : ''}`);
  } else {
    lines.push(
      `**${labels.intrinsic || 'Intrinsic value'} :** ${labels.ivUnavailable || 'not available yet'} — ${v.url}`
    );
  }

  if (v.currentPrice != null) {
    const asOfBit = v.priceAsOf
      ? ` (${labels.priceAsOf || 'price as of'} ${v.priceAsOf})`
      : '';
    lines.push(`**${labels.priceNow || 'Current price'} :** ${fmtPrice(v.currentPrice)}${currency ? ` ${currency}` : ''}${asOfBit}`);
  } else {
    lines.push(
      `**${labels.priceNow || 'Current price'} :** ${labels.ivUnavailable || 'not available yet'} — ${v.url}`
    );
  }

  if (v.marginOfSafety != null) {
    lines.push(`**${labels.margin || 'Margin of safety'} :** ${fmtMargin(v.marginOfSafety)}`);
  } else {
    lines.push(
      `**${labels.margin || 'Margin of safety'} :** ${labels.ivUnavailable || 'not available yet'} — ${v.url}`
    );
  }

  return lines.join('\n');
}

/** Cellules compactes pour screen_stocks (pas de calcul local). */
export function screenerValuationCells(pub, { symbol = '', lang = 'en' } = {}) {
  const v = pickPublishedValuation(pub, { symbol, lang });
  const currency = v.currency;
  if (v.valuationStatus === 'non_computable') {
    const label = v.notComputableLabel || (lang === 'fr' ? 'non calculable' : 'not computable');
    return {
      price: v.currentPrice != null
        ? `${fmtPrice(v.currentPrice)}${currency ? ` ${currency}` : ''}`
        : '—',
      iv: label,
      margin: label,
      url: v.url,
      missing: true,
      excludeFromRanking: true
    };
  }
  return {
    price: v.currentPrice != null
      ? `${fmtPrice(v.currentPrice)}${currency ? ` ${currency}` : ''}`
      : '—',
    iv: v.intrinsicValue != null
      ? `${fmtPrice(v.intrinsicValue)}${currency ? ` ${currency}` : ''}`
      : '—',
    margin: v.marginOfSafety != null ? fmtMargin(v.marginOfSafety) : '—',
    url: v.url,
    missing: v.intrinsicValue == null || v.marginOfSafety == null || v.currentPrice == null,
    excludeFromRanking: false
  };
}
