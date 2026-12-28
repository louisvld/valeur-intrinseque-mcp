/**
 * x402 (HTTP 402) — couche de paiement pour agents IA.
 *
 * Après le quota gratuit mensuel, un outil facturable peut renvoyer un objet
 * `PaymentRequired` (spec x402 v2) uniquement si un wallet et un facilitator
 * sont configurés. Un agent doté d'un wallet USDC signe alors le paiement
 * et rejoue l'appel avec l'en-tête `X-PAYMENT`.
 *
 * Tout est piloté par variables d'environnement. Si le wallet ou le facilitator
 * ne sont pas configurés, le serveur fonctionne en mode "meter-only" : quota
 * gratuit puis message d'upsell (sans encaissement).
 */

import { t } from './copy.js';

// --- Config (env) -----------------------------------------------------------
const PAY_TO = process.env.X402_PAY_TO || '';                     // wallet destinataire (0x...)
const NETWORK = process.env.X402_NETWORK || 'eip155:8453';        // Base mainnet (CAIP-2)
const ASSET = process.env.X402_ASSET || '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'; // USDC Base
const ASSET_NAME = process.env.X402_ASSET_NAME || 'USDC';
const ASSET_VERSION = process.env.X402_ASSET_VERSION || '2';
const PRICE_ATOMIC = process.env.X402_PRICE_ATOMIC || '50000';    // 0,05 USDC (6 décimales)
const MAX_TIMEOUT_SECONDS = parseInt(process.env.X402_MAX_TIMEOUT || '60', 10);
const FACILITATOR_URL = (process.env.X402_FACILITATOR_URL || '').replace(/\/$/, '');
const SITE = process.env.MCP_SITE_URL || 'https://valeur-intrinseque.fr';
function upgradeUrl() {
  if (process.env.MCP_UPGRADE_URL) return process.env.MCP_UPGRADE_URL;
  const lang = String(process.env.VI_LANG || '').toLowerCase().startsWith('fr') ? 'fr' : 'en';
  return `${SITE}/${lang}/mcp-pro`;
}
const UPGRADE_URL = upgradeUrl();

/** Le paiement x402 est-il activable (wallet + facilitator configurés) ? */
export function x402Enabled() {
  return Boolean(PAY_TO && FACILITATOR_URL);
}

/** Prix affichable en USDC (à partir des unités atomiques, 6 décimales USDC). */
export function priceUsdc() {
  const n = Number(PRICE_ATOMIC);
  if (!isFinite(n)) return null;
  return n / 1e6;
}

/** Construit l'objet PaymentRequired (x402 v2) pour un outil donné. */
export function buildPaymentRequired(tool, symbol, limit = 2) {
  const n = Number(limit) > 0 ? Number(limit) : 2;
  const resourceUrl = `${SITE}/api/mcp/${tool}${symbol ? `?symbol=${encodeURIComponent(symbol)}` : ''}`;
  return {
    x402Version: 2,
    error: t('x402Error', { limit: n }),
    resource: {
      url: resourceUrl,
      description: t('x402Desc', { tool }),
      mimeType: 'application/json',
      serviceName: 'Valeur Intrinseque Score VI',
      tags: ['finance', 'intrinsic-value', 'value-investing'],
      iconUrl: `${SITE}/favicon.ico`
    },
    accepts: x402Enabled() ? [{
      scheme: 'exact',
      network: NETWORK,
      amount: String(PRICE_ATOMIC),
      asset: ASSET,
      payTo: PAY_TO,
      maxTimeoutSeconds: MAX_TIMEOUT_SECONDS,
      extra: { name: ASSET_NAME, version: ASSET_VERSION }
    }] : [],
    extensions: {}
  };
}

/** Décode l'en-tête X-PAYMENT / PAYMENT-SIGNATURE (base64 JSON) en objet PaymentPayload. */
export function decodePaymentHeader(headerValue) {
  if (!headerValue) return null;
  try {
    // Certains clients envoient du JSON brut, d'autres du base64.
    const raw = headerValue.trim().startsWith('{')
      ? headerValue
      : Buffer.from(headerValue, 'base64').toString('utf-8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function facilitatorPost(path, body) {
  const res = await fetch(`${FACILITATOR_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify(body)
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, json };
}

/**
 * Vérifie puis règle un paiement x402 via le facilitator.
 * Retourne { paid: boolean, reason?, settlement? }.
 */
export async function verifyAndSettle(paymentPayload, tool, symbol) {
  if (!x402Enabled()) return { paid: false, reason: 'x402_not_configured' };
  if (!paymentPayload) return { paid: false, reason: 'no_payment_payload' };

  const paymentRequirements = buildPaymentRequired(tool, symbol).accepts[0];
  const requestBody = { x402Version: 2, paymentPayload, paymentRequirements };

  try {
    const verify = await facilitatorPost('/verify', requestBody);
    if (!verify.ok || verify.json?.isValid !== true) {
      return { paid: false, reason: verify.json?.invalidReason || 'verify_failed' };
    }
    const settle = await facilitatorPost('/settle', requestBody);
    if (!settle.ok || settle.json?.success !== true) {
      return { paid: false, reason: settle.json?.errorReason || 'settle_failed' };
    }
    return { paid: true, settlement: settle.json };
  } catch (err) {
    return { paid: false, reason: `facilitator_error: ${err.message}` };
  }
}

export const config = { PAY_TO, NETWORK, ASSET, PRICE_ATOMIC, FACILITATOR_URL, UPGRADE_URL, SITE };
