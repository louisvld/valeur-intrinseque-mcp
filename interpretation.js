/**
 * Verdict Score VI aligné sur la marge de sécurité publiée.
 * Un score élevé ne suffit pas à parler de prix favorable.
 */

function finite(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function pickLang(lang) {
  return String(lang || '').toLowerCase().startsWith('fr') ? 'fr' : 'en';
}

function marginBucket(marginOfSafety) {
  const margin = finite(marginOfSafety);
  if (margin == null) return null;
  if (margin >= 10) return 'below';
  if (margin <= -10) return 'above';
  return 'close';
}

const COPY = {
  fr: {
    highBelow: 'Score VI élevé : qualité solide et cours sous la valeur intrinsèque — à étudier en détail.',
    highAbove: 'Score VI élevé côté qualité, mais le cours est nettement au-dessus de la valeur intrinsèque.',
    highClose: 'Score VI élevé côté qualité ; le cours est proche de la valeur intrinsèque.',
    highUnknown: 'Score VI élevé côté qualité. La lecture de prix dépend de l’écart entre le cours et la valeur intrinsèque.',
    midBelow: 'Lecture mixte sur les critères ; le cours est sous la valeur intrinsèque.',
    midAbove: 'Lecture mixte sur les critères, et le cours est au-dessus de la valeur intrinsèque.',
    midClose: 'Mixte : des points forts, au moins une faiblesse. Lire les 10 critères.',
    midUnknown: 'Mixte : des points forts, au moins une faiblesse. Lire les 10 critères.',
    lowBelow: 'Plusieurs critères de qualité ou de prix échouent. Le cours est sous la valeur intrinsèque, sans effacer ces faiblesses. Prudence.',
    lowAbove: 'Plusieurs critères de qualité ou de prix échouent, et le cours est au-dessus de la valeur intrinsèque. Prudence.',
    lowClose: 'Plusieurs critères de qualité ou de prix échouent. Prudence.',
    lowUnknown: 'Plusieurs critères de qualité ou de prix échouent. Prudence.'
  },
  en: {
    highBelow: 'High Score VI: solid quality, and the price sits below the estimated intrinsic value — worth a closer look.',
    highAbove: 'High Score VI on quality, but the price sits well above the estimated intrinsic value.',
    highClose: 'High Score VI on quality; the price is close to the estimated intrinsic value.',
    highUnknown: 'High Score VI on quality. The price reading depends on the gap between the share price and the estimated intrinsic value.',
    midBelow: 'Mixed reading on the criteria; the price sits below the estimated intrinsic value.',
    midAbove: 'Mixed reading on the criteria, and the price sits above the estimated intrinsic value.',
    midClose: 'Mixed: some strengths, and at least one weakness. Read the 10 criteria.',
    midUnknown: 'Mixed: some strengths, and at least one weakness. Read the 10 criteria.',
    lowBelow: 'Several quality or price criteria fail. The price is below the estimated intrinsic value, which does not erase those weaknesses. Read with care.',
    lowAbove: 'Several quality or price criteria fail, and the price sits above the estimated intrinsic value. Read with care.',
    lowClose: 'Several quality or price criteria fail. Read with care.',
    lowUnknown: 'Several quality or price criteria fail. Read with care.'
  }
};

function bandOf(score) {
  const n = finite(score);
  if (n == null) return null;
  if (n >= 70) return 'high';
  if (n >= 40) return 'mid';
  return 'low';
}

export function interpretPublishedScore(score, { marginOfSafety = null, lang = 'en' } = {}) {
  const copy = COPY[pickLang(lang)];
  const band = bandOf(score);
  if (!band) return null;
  const bucket = marginBucket(marginOfSafety);
  const suffix = bucket === 'below' ? 'Below' : bucket === 'above' ? 'Above' : bucket === 'close' ? 'Close' : 'Unknown';
  return copy[`${band}${suffix}`];
}

export function alignInterpretation(score, marginOfSafety, apiText, lang = 'en') {
  const local = interpretPublishedScore(score, { marginOfSafety, lang });
  if (finite(marginOfSafety) != null && local) return local;
  const text = String(apiText || '');
  if (/qualité et prix|quality and price|solide côté qualité/i.test(text) && local) return local;
  return text || local;
}
