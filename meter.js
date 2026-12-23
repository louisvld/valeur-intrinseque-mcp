import { t } from './copy.js';

/** Décide quoi faire du résultat de POST /api/mcp/usage/check. */
export function classifyMeter(usage) {
  if (!usage || typeof usage !== 'object') return 'unavailable';
  if (usage.error === 'invalid_key') return 'invalid_key';
  if (usage.error === 'unverified_key') return 'unverified_key';
  if (usage.error === 'meter_unavailable' || usage.error === 'meter_error' || usage.degraded === true) {
    return 'unavailable';
  }
  if (usage.allowed === true) return 'allow';
  if (usage.allowed === false) return 'paywall';
  return 'unavailable';
}

export function invalidKeyMessage() {
  return [t('invalidTitle'), '', t('invalidBody'), t('invalidCta'), '', t('invalidAlt')].join('\n');
}

export function unverifiedKeyMessage() {
  return [t('unverifiedTitle'), '', t('unverifiedBody'), '', t('unverifiedAlt')].join('\n');
}
