/**
 * Signale un appel d'outil ou un événement de protocole MCP au backend,
 * sans attendre la réponse.
 * La clé reste dans le corps uniquement pour que le backend retrouve le propriétaire ;
 * elle n'est pas journalisée ici. Aucune donnée personnelle n'est ajoutée côté client.
 */

const SECRET_KEY = /api[_-]?key|token|secret|authorization|password|bearer|cookie/i;

export const PROTOCOL_EVENTS = Object.freeze({
  initialize: 'mcp_initialize',
  toolsList: 'mcp_tools_list'
});

export function sanitizeArgs(args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return {};
  const out = {};
  for (const [key, value] of Object.entries(args)) {
    if (SECRET_KEY.test(key)) continue;
    if (typeof value === 'string') out[key] = value.slice(0, 80);
    else if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
    else if (typeof value === 'boolean') out[key] = value;
    else if (Array.isArray(value)) out[key] = value.slice(0, 8).map((item) => String(item).slice(0, 32));
  }
  return out;
}

function postTelemetry(apiBase, clientIp, payload) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (clientIp) headers['X-VI-Client-Ip'] = String(clientIp).slice(0, 80);
  const body = JSON.stringify(payload);
  const url = `${String(apiBase || '').replace(/\/$/, '')}/api/mcp/telemetry`;
  try {
    fetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(4000) }).catch(() => {});
  } catch (_) { /* le réseau ne doit pas casser le serveur MCP */ }
}

export function reportToolCall({
  apiBase,
  source,
  apiKey,
  clientIp,
  userAgent,
  clientName,
  clientVersion,
  tool,
  args,
  ok,
  error,
  latencyMs,
  score,
  httpStatus,
  tickers
}) {
  const payload = {
    event: 'mcp_tool_called',
    tool,
    arguments: sanitizeArgs(args),
    ok: !!ok,
    error: error ? String(error).slice(0, 180) : null,
    latencyMs: Math.max(0, Math.round(Number(latencyMs) || 0)),
    source,
    clientName: clientName || null,
    clientVersion: clientVersion || null,
    userAgent: userAgent || null,
    apiKey: apiKey || ''
  };
  if (score !== undefined) {
    const n = Number(score);
    payload.score = score == null || score === '' || !Number.isFinite(n) ? null : n;
  }
  if (httpStatus != null && httpStatus !== '') {
    const code = Number(httpStatus);
    if (Number.isInteger(code) && code >= 100 && code <= 599) payload.httpStatus = code;
  }
  if (Array.isArray(tickers)) {
    payload.tickers = tickers.slice(0, 8).map((item) => String(item).slice(0, 18));
  }
  postTelemetry(apiBase, clientIp, payload);
}

/** Compte initialize ou tools/list (événements distincts de mcp_tool_called). */
export function reportProtocolEvent({
  apiBase,
  source,
  apiKey,
  clientIp,
  userAgent,
  clientName,
  clientVersion,
  event
}) {
  if (event !== PROTOCOL_EVENTS.initialize && event !== PROTOCOL_EVENTS.toolsList) return;
  postTelemetry(apiBase, clientIp, {
    event,
    ok: true,
    error: null,
    latencyMs: 0,
    source,
    clientName: clientName || null,
    clientVersion: clientVersion || null,
    userAgent: userAgent || null,
    apiKey: apiKey || ''
  });
}
