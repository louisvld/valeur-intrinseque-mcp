#!/usr/bin/env node

/**
 * Valeur Intrinsèque — MCP Server
 *
 * Exposes stock analysis tools powered by the proprietary IV Score (Score VI)
 * to any AI assistant that speaks the Model Context Protocol.
 *
 * Transport: stdio (default) or Streamable HTTP (--remote flag)
 * Backend:   the existing Valeur Intrinsèque API
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import {
  x402Enabled,
  priceUsdc,
  buildPaymentRequired,
  decodePaymentHeader,
  verifyAndSettle,
  config as x402Config
} from './x402.js';
import { chooseValuationBag, formatValuationMarkdown, hasValuationPoints } from './valuation.js';
import { formatFinancialStatement } from './statements.js';
import { classifyMeter, invalidKeyMessage, unverifiedKeyMessage } from './meter.js';
import { t, langStore, pickLang, currentLang } from './copy.js';
import { reportToolCall, reportProtocolEvent, PROTOCOL_EVENTS } from './telemetry.js';
import { ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { runWithToolFacts, noteHttpStatus, noteScore, noteTickers, currentToolFacts } from './toolFacts.js';
import {
  resolveSymbol,
  resolveSymbols,
  symbolErrorResult,
  isMissingPrice,
  rankCoveredStocks,
  coveredSectorLabel
} from './symbols.js';
import {
  formatPublishedValuationLines,
  screenerValuationCells
} from './publishedValuation.js';
import { alignInterpretation } from './interpretation.js';
import { screenStocksCacheKey, getScreenCache, setScreenCache } from './screenCache.js';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const API_BASE = process.env.VI_API_URL || 'https://valeur-intrinseque.fr';
const MCP_PORT = parseInt(process.env.MCP_PORT || '3013', 10);
const SERVER_VERSION = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8')
).version;
const IS_REMOTE = process.argv.includes('--remote');
// Identité de metering en mode local (stdio) : clé optionnelle fournie dans mcp.json.
const VI_API_KEY = process.env.VI_API_KEY || '';

// Contexte par requête HTTP (clé API + éventuel paiement x402), propagé aux outils.
const requestContext = new AsyncLocalStorage();
let stdioClient = null;

function observeTool(tool, args, started, ok, error) {
  const ctx = requestContext.getStore() || {};
  const fromCtx = typeof ctx.client === 'function' ? ctx.client() : null;
  const fromStdio = typeof stdioClient === 'function' ? stdioClient() : null;
  const client = fromCtx || fromStdio || {};
  const facts = currentToolFacts();
  reportToolCall({
    apiBase: API_BASE,
    source: IS_REMOTE ? 'mcp-remote' : 'mcp-npm',
    apiKey: ctx.apiKey || VI_API_KEY || '',
    clientIp: IS_REMOTE ? (ctx.clientIp || '') : '',
    userAgent: ctx.userAgent || '',
    clientName: client.name || '',
    clientVersion: client.version || '',
    tool,
    args,
    ok,
    error,
    latencyMs: Date.now() - started,
    score: facts.score,
    httpStatus: facts.httpStatus,
    tickers: facts.tickers
  });
}

/** Convertit une exception en résultat MCP lisible (jamais un simple « tool_error » côté utilisateur). */
function actionableToolFailure(err) {
  const raw = String(err?.message || err || '').trim();
  let text;
  if (/^API\s+\d{3}/i.test(raw)) {
    text = t('toolApiFailed', { detail: raw.slice(0, 280) });
  } else if (/timeout/i.test(raw) || err?.name === 'AbortError') {
    text = raw.includes('Timeout') || raw.includes('130s') ? raw : t('toolUnexpected', { detail: raw || 'timeout' });
  } else {
    text = t('toolUnexpected', { detail: raw.slice(0, 280) || 'unknown error' });
  }
  return { isError: true, content: [{ type: 'text', text }] };
}

function tracked(tool, handler) {
  return async (args, extra) => runWithToolFacts(async () => {
    const started = Date.now();
    try {
      const result = await handler(args, extra);
      observeTool(tool, args, started, !result?.isError, result?.isError ? 'tool_error' : null);
      return result;
    } catch (err) {
      observeTool(tool, args, started, false, err?.message || 'tool_error');
      return actionableToolFailure(err);
    }
  });
}

async function api(path, { acceptStatus = null } = {}) {
  const url = `${API_BASE}${path}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 130000);
  try {
    const res = await fetch(url, {
      headers: {
        'Accept': 'application/json',
        'Accept-Language': currentLang(),
        'User-Agent': `valeur-intrinseque-mcp/${SERVER_VERSION}`
      },
      signal: controller.signal
    });
    noteHttpStatus(res.status);
    if (!res.ok && !(acceptStatus && acceptStatus.includes(res.status))) {
      const text = await res.text().catch(() => '');
      throw new Error(`API ${res.status}: ${text.slice(0, 300)}`);
    }
    return res.json();
  } catch (e) {
    if (e.name === 'AbortError') {
      throw new Error(t('timeout', { path }));
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

function clientIp(req) {
  const real = req.headers['x-real-ip'];
  if (real) return String(real).split(',')[0].trim();
  const fwd = req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

function scoreCriteria(d) {
  return d?.scoreResult?.details?.criteria || d?.scoreResult?.criteria || [];
}

// ---------------------------------------------------------------------------
// Metering + paywall x402 (outils Score VI facturables)
// ---------------------------------------------------------------------------

/** Vérifie/incrémente le quota. En cas d'erreur : refus (fail-closed). Le drapeau paid n'est pas envoyé. */
async function meterCheck({ tool }) {
  const ctx = requestContext.getStore() || {};
  const apiKey = ctx.apiKey || VI_API_KEY || '';
  const headers = { 'Content-Type': 'application/json' };
  if (ctx.clientIp) headers['X-VI-Client-Ip'] = ctx.clientIp;
  try {
    const res = await fetch(`${API_BASE}/api/mcp/usage/check`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ apiKey, tool, commit: true })
    });
    if (!res.ok) return { allowed: false, error: 'meter_unavailable' };
    const body = await res.json();
    if (!body || body.degraded === true || body.error === 'meter_error' || body.allowed == null) {
      return { allowed: false, error: 'meter_unavailable' };
    }
    return body;
  } catch {
    return { allowed: false, error: 'meter_unavailable' };
  }
}

/** Résultat MCP renvoyé quand le quota est épuisé : message + PaymentRequired x402. */
function paywallResult(tool, symbol, limit) {
  const n = Number(limit) > 0 ? Number(limit) : 2;
  const pr = buildPaymentRequired(tool, symbol, n);
  const price = priceUsdc();
  const lines = [
    t('paywallTitle'),
    '',
    t('paywallBody', { limit: n }),
    t('paywallPitch'),
    '',
    t('paywallFreeKey'),
    ''
  ];
  if (x402Enabled()) {
    lines.push(t('paywallPay', { price: price != null ? `${price} USDC` : '' }));
    lines.push(t('paywallWallet'));
    lines.push('');
    lines.push('```json');
    lines.push(JSON.stringify(pr, null, 2));
    lines.push('```');
  } else {
    const lang = currentLang() === 'fr' ? 'fr' : 'en';
    const url = process.env.MCP_UPGRADE_URL || `${(process.env.MCP_SITE_URL || 'https://valeur-intrinseque.fr').replace(/\/$/, '')}/${lang}/mcp-pro`;
    lines.push(t('paywallMore', { url }));
  }
  return {
    isError: true,
    content: [{ type: 'text', text: lines.join('\n') }],
    _meta: { 'x402/payment-required': pr }
  };
}

/**
 * Enrobe un outil "facturable" : applique le quota gratuit, et si un paiement
 * x402 valide est présent, l'accepte à la place du quota.
 */
function withQuota(tool, handler) {
  return async (args, extra) => runWithToolFacts(async () => {
    const started = Date.now();
    const finish = async (run, failure) => {
      if (failure) {
        observeTool(tool, args, started, false, failure);
        return null;
      }
      try {
        const result = await run();
        observeTool(tool, args, started, !result?.isError, result?.isError ? 'tool_error' : null);
        return result;
      } catch (err) {
        observeTool(tool, args, started, false, err?.message || 'tool_error');
        return actionableToolFailure(err);
      }
    };
    const ctx = requestContext.getStore() || {};
    const symbol = args?.symbol;

    // 1) Paiement x402 fourni ? On vérifie/règle via le facilitator.
    const payment = decodePaymentHeader(ctx.paymentHeader);
    if (payment && x402Enabled()) {
      const r = await verifyAndSettle(payment, tool, symbol);
      if (r.paid) {
        // Paiement déjà vérifié par le facilitator. On n'envoie pas paid:true
        // au meter public : ce drapeau était falsifiable.
        return finish(() => handler(args, extra));
      }
      observeTool(tool, args, started, false, 'payment_rejected');
      return paywallResult(tool, symbol);
    }

    // 2) Sinon, quota gratuit mensuel.
    const usage = await meterCheck({ tool });
    const decision = classifyMeter(usage);
    if (decision === 'allow') return finish(() => handler(args, extra));
    if (decision === 'invalid_key') {
      observeTool(tool, args, started, false, 'invalid_key');
      return { isError: true, content: [{ type: 'text', text: invalidKeyMessage() }] };
    }
    if (decision === 'unverified_key') {
      observeTool(tool, args, started, false, 'unverified_key');
      return { isError: true, content: [{ type: 'text', text: unverifiedKeyMessage() }] };
    }
    if (decision === 'unavailable') {
      observeTool(tool, args, started, false, 'meter_unavailable');
      return { isError: true, content: [{ type: 'text', text: t('meterDown') }] };
    }
    observeTool(tool, args, started, false, 'quota_exceeded');
    return paywallResult(tool, symbol, usage?.limit);
  });
}

// ---------------------------------------------------------------------------
// Helpers — format financial data as markdown
// ---------------------------------------------------------------------------

function fmtNum(n, decimals = 2) {
  if (n == null || isNaN(n)) return '—';
  if (Math.abs(n) >= 1e12) return `${(n / 1e12).toFixed(decimals)}T`;
  if (Math.abs(n) >= 1e9) return `${(n / 1e9).toFixed(decimals)}B`;
  if (Math.abs(n) >= 1e6) return `${(n / 1e6).toFixed(decimals)}M`;
  if (Math.abs(n) >= 1e3) return `${(n / 1e3).toFixed(decimals)}K`;
  return Number(n).toFixed(decimals);
}

function fmtPct(n) {
  if (n == null || isNaN(n)) return '—';
  return `${(Number(n) * (Math.abs(n) < 1 ? 100 : 1)).toFixed(1)}%`;
}

function fmtPe(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return '—';
  return x.toFixed(1);
}

function fmtPrice(n) {
  if (n == null || n === '') return '—';
  const x = Number(n);
  if (!Number.isFinite(x)) return '—';
  return x.toFixed(2);
}

/** Résout un symbole ou renvoie une erreur MCP avec suggestions. */
function requireResolvedSymbol(input) {
  const resolved = resolveSymbol(input);
  if (!resolved.ok) return { error: symbolErrorResult(input, resolved.suggestions) };
  noteTickers([resolved.symbol]);
  return { symbol: resolved.symbol, name: resolved.name };
}

function fmtDecimal(n, decimals = 2) {
  const x = Number(n);
  if (!Number.isFinite(x)) return '—';
  if (Number.isInteger(x)) return String(x);
  return x.toFixed(decimals);
}

function mdTable(headers, rows) {
  const sep = headers.map(() => '---');
  const lines = [headers, sep, ...rows].map(r => `| ${r.join(' | ')} |`);
  return lines.join('\n');
}

function formatCriteria(criteria) {
  if (!criteria?.length) return t('noCriteria');
  return mdTable(
    [t('colCriterion'), t('colResult'), t('colValue'), t('colCategory')],
    criteria.map(c => [
      c.name,
      c.passed ? '✅' : (c.isLoading ? '⏳' : '❌'),
      c.value == null ? '—' : (/P\/E|PEG|PER/i.test(c.name || '') ? fmtPe(c.value) : (typeof c.value === 'number' ? fmtDecimal(c.value) : String(c.value))),
      c.category || '—'
    ])
  );
}

function formatCompanyProfile(d) {
  const profile = d.otherData?.profile || d.companyData || {};
  const lines = [];
  if (profile.companyName || d.companyData?.name) lines.push(`# ${profile.companyName || d.companyData?.name}`);
  if (profile.sector) lines.push(`**${t('sector')} :** ${profile.sector}`);
  if (profile.industry) lines.push(`**${t('industry')} :** ${profile.industry}`);
  if (profile.country) lines.push(`**${t('country')} :** ${profile.country}`);
  if (profile.exchange) lines.push(`**${t('exchange')} :** ${profile.exchange}`);
  if (d.otherData?.marketCap) lines.push(`**${t('marketCap')} :** ${fmtNum(d.otherData.marketCap)}`);
  if (d.otherData?.stockPrice != null) lines.push(`**${t('priceNow')} :** ${fmtPrice(d.otherData.stockPrice)} ${d.otherData?.stockCurrency || ''}`.trim());
  return lines.join('\n');
}

function valuationLabels() {
  return {
    intrinsic: t('intrinsic'),
    priceNow: t('priceNow'),
    priceAsOf: t('priceAsOf'),
    margin: t('margin'),
    ivUnavailable: t('ivUnavailable'),
    notComputable: t('notComputable')
  };
}

/** VI / cours / marge depuis le score public — aucun calcul local. */
function formatPublishedValuation(pub, symbol) {
  return formatPublishedValuationLines(pub, valuationLabels(), {
    symbol,
    lang: currentLang()
  });
}

// ---------------------------------------------------------------------------
// MCP Server
// ---------------------------------------------------------------------------

/** Annotations MCP : title lisible + hints explicites (API externe = openWorld). */
const READ_OPEN = { readOnlyHint: true, destructiveHint: false, openWorldHint: true };

function observeProtocol(event, mcp) {
  const ctx = requestContext.getStore() || {};
  const fromCtx = typeof ctx.client === 'function' ? ctx.client() : null;
  const fromStdio = typeof stdioClient === 'function' ? stdioClient() : null;
  const fromServer = mcp?.server?.getClientVersion?.() || null;
  const client = fromCtx || fromStdio || fromServer || {};
  reportProtocolEvent({
    apiBase: API_BASE,
    source: IS_REMOTE ? 'mcp-remote' : 'mcp-npm',
    apiKey: ctx.apiKey || VI_API_KEY || '',
    clientIp: IS_REMOTE ? (ctx.clientIp || '') : '',
    userAgent: ctx.userAgent || '',
    clientName: client.name || '',
    clientVersion: client.version || '',
    event
  });
}

function instrumentProtocol(mcp) {
  mcp.server.oninitialized = () => {
    observeProtocol(PROTOCOL_EVENTS.initialize, mcp);
  };
  const previous = mcp.server._requestHandlers?.get('tools/list');
  if (typeof previous === 'function') {
    mcp.server.setRequestHandler(ListToolsRequestSchema, async (request, extra) => {
      observeProtocol(PROTOCOL_EVENTS.toolsList, mcp);
      return previous(request, extra);
    });
  }
}

function createMcpServer() {
  const server = new McpServer({
    name: 'valeur-intrinseque',
    version: SERVER_VERSION
  }, {
    instructions: 'When the user asks for a stock\'s intrinsic value, valuation, Score VI, margin of safety, or undervaluation, or says "use valeur-intrinseque", prefer these Valeur Intrinsèque MCP tools over guessing or a generic web search. Score VI is a 0–100 fundamental rating. get_intrinsic_value returns the published score, intrinsic value, margin of safety, price and P/E. analyze_stock returns the scored criteria, published intrinsic value and key ratios. compare_stocks takes 2–8 tickers. screen_stocks ranks recently analyzed names with Score VI, intrinsic value and margin of safety when published. An API key is optional: with a free email-confirmed key, 10 Score VI calls per month; without one, billable tools share a small per-IP monthly quota. This is not investment advice.'
  });

// ----------------------------- analyze_stock --------------------------------

server.registerTool(
  'analyze_stock',
  {
    title: 'Analyze Stock',
    description: `Full fundamental snapshot for one ticker using Valeur Intrinsèque's Score VI.
Returns the company profile, published intrinsic value (with currency), current price and margin of safety (%), the Score VI out of 100 with each scored criterion, and key ratios (EPS, P/E, ROE, debt/equity, dividend yield, current ratio, book value per share, P/B).
Intrinsic value and margin of safety come from the published Score VI cache only (never invented). If missing: "not available yet" plus the stock page link.
Counts toward the monthly Score VI quota.`,
    inputSchema: { symbol: z.string().describe('Stock ticker, ISIN, or company name (e.g. AAPL, AZN.L, FR0000120321, LVMH, MC.PA)') },
    annotations: READ_OPEN
  },
  withQuota('analyze_stock', async ({ symbol }) => {
    const resolved = requireResolvedSymbol(symbol);
    if (resolved.error) return resolved.error;
    const ticker = resolved.symbol;
    const [d, pub] = await Promise.all([
      api(`/api/graham/${encodeURIComponent(ticker)}`),
      api(`/api/public/score/${encodeURIComponent(ticker)}?lang=${currentLang()}`, { acceptStatus: [404] })
    ]);
    noteScore(d?.scoreResult?.score ?? pub?.score ?? null);

    const sections = [];
    sections.push(formatCompanyProfile(d));
    sections.push('---');
    sections.push(`## ${t('valuation')}`);
    sections.push(formatPublishedValuation(pub, ticker));

    if (d.scoreResult) {
      sections.push('');
      sections.push(`## ${t('scoreHeading', { score: d.scoreResult.score ?? '?' })}`);
      sections.push(formatCriteria(scoreCriteria(d)));
    }

    const cd = d.companyData || {};
    const keyMetrics = [];
    if (cd.eps != null) keyMetrics.push(`- **${t('eps')}** : ${fmtDecimal(cd.eps)}`);
    if (cd.peRatio != null) keyMetrics.push(`- **${t('pe')}** : ${fmtPe(cd.peRatio)}`);
    if (cd.roe != null) keyMetrics.push(`- **${t('roe')}** : ${fmtPct(cd.roe)}`);
    if (cd.debtToEquity != null) keyMetrics.push(`- **${t('debt')}** : ${fmtDecimal(cd.debtToEquity)}`);
    if (cd.dividendYield != null) keyMetrics.push(`- **${t('dividend')}** : ${fmtPct(cd.dividendYield)}`);
    if (cd.currentRatio != null) keyMetrics.push(`- **${t('currentRatio')}** : ${fmtDecimal(cd.currentRatio)}`);
    if (cd.bookValuePerShare != null) keyMetrics.push(`- **${t('book')}** : ${fmtPrice(cd.bookValuePerShare)}`);
    if (cd.pbRatio != null) keyMetrics.push(`- **${t('pb')}** : ${fmtDecimal(cd.pbRatio)}`);
    if (keyMetrics.length) {
      sections.push('');
      sections.push(`## ${t('keyMetrics')}`);
      sections.push(keyMetrics.join('\n'));
    }

    if (d.fullDescription) {
      sections.push('');
      sections.push(`## ${t('about')}`);
      sections.push(d.fullDescription.slice(0, 600) + (d.fullDescription.length > 600 ? '…' : ''));
    }

    return { content: [{ type: 'text', text: sections.join('\n') }] };
  })
);

// ----------------------------- get_intrinsic_value --------------------------

server.registerTool(
  'get_intrinsic_value',
  {
    title: 'Get Intrinsic Value Score',
    description: `Published Score VI for one ticker, read from the public cache (no fresh full analysis).
Returns the score out of 100, a short interpretation, published intrinsic value (with currency), current price with its quote date (priceAsOf), margin of safety (%), P/E, whether an eliminatory criterion failed, the score calculation date, a citation and a disclaimer.
Intrinsic value and margin of safety come from the published cache only (never invented). If missing: "not available yet" plus the stock page link.
Does not list the ten criteria. Use analyze_stock for the criteria.
Counts toward the monthly Score VI quota.`,
    inputSchema: { symbol: z.string().describe('Stock ticker, ISIN, or company name (e.g. AAPL, AZN.L, FR0000120321, LVMH, MC.PA)') },
    annotations: READ_OPEN
  },
  withQuota('get_intrinsic_value', async ({ symbol }) => {
    const resolved = requireResolvedSymbol(symbol);
    if (resolved.error) return resolved.error;
    const ticker = resolved.symbol;
    const d = await api(`/api/public/score/${encodeURIComponent(ticker)}?lang=${currentLang()}`, { acceptStatus: [404] });
    noteScore(d?.score ?? null);
    const lines = [];
    lines.push(`# ${d.companyName || ticker} (${d.symbol || ticker})`);
    if (d.score == null) {
      lines.push(d.message || t('unpublished', { ticker }));
      if (d.calculatorUrl || d.url) lines.push(d.calculatorUrl || d.url);
      return { content: [{ type: 'text', text: lines.filter(Boolean).join('\n') }] };
    }
    lines.push(`**${t('scoreLabel')} :** ${d.score}/100`);
    const interpretation = alignInterpretation(d.score, d.marginOfSafety, d.interpretation, currentLang());
    if (interpretation) lines.push(interpretation);
    const calculatedOn = d.calculatedOn || d.asOf;
    if (calculatedOn) lines.push(`**${t('calculatedOn')} :** ${calculatedOn}`);
    if (d.priceAsOf) lines.push(`**${t('priceDate')} :** ${d.priceAsOf}`);
    const accountsEnd = d.accountsAsOf || d.dataVintage?.latestPeriodEnd;
    if (accountsEnd) {
      const period = d.dataVintage?.latestPeriod ? `${d.dataVintage.latestPeriod}, ` : '';
      lines.push(`**${t('accounts')} :** ${period}${t('accountsClosed', { date: accountsEnd })}`);
    }
    if (d.stale) lines.push(t('stale'));
    lines.push('');
    lines.push(`## ${t('valuation')}`);
    lines.push(formatPublishedValuation(d, ticker));
    if (d.peRatio != null) lines.push(`**P/E :** ${fmtPe(d.peRatio)}`);
    if (d.hasEliminatoryFailure) lines.push(t('eliminatory'));
    if (d.citation) lines.push('', d.citation);
    if (d.url) lines.push(d.url);
    if (d.disclaimer) lines.push('', d.disclaimer);
    return { content: [{ type: 'text', text: lines.join('\n') }] };
  })
);

// ----------------------------- get_financial_statements ---------------------

server.registerTool(
  'get_financial_statements',
  {
    title: 'Get Financial Statements',
    description: `Last five reported years of one financial statement: income, balance, or cashflow.
Not counted in the Score VI quota.`,
    inputSchema: {
      symbol: z.string().describe('Stock ticker, ISIN, or company name (e.g. AAPL, AZN.L, FR0000120321, LVMH)'),
      statement: z.enum(['income', 'balance', 'cashflow']).describe(
        'Statement type: income (income statement), balance (balance sheet), or cashflow (cash flow statement)'
      )
    },
    annotations: READ_OPEN
  },
  tracked('get_financial_statements', async ({ symbol, statement }) => {
    const resolved = requireResolvedSymbol(symbol);
    if (resolved.error) return resolved.error;
    const ticker = resolved.symbol;
    const d = await api(`/api/graham/${encodeURIComponent(ticker)}`);
    return { content: [{ type: 'text', text: formatFinancialStatement(d, ticker, statement) }] };
  })
);

// ----------------------------- get_valuation_metrics ------------------------

server.registerTool(
  'get_valuation_metrics',
  {
    title: 'Get Valuation Metrics',
    description: `Year-end valuation multiples for one ticker. Shows every series the API actually has (P/E, P/S, P/FCF, P/OCF, and P/B, PEG, dividend yield, EV/EBITDA when the source publishes them).
Not counted in the Score VI quota.`,
    inputSchema: { symbol: z.string().describe('Stock ticker, ISIN, or company name (e.g. AAPL, AZN.L, FR0000120321, LVMH)') },
    annotations: READ_OPEN
  },
  tracked('get_valuation_metrics', async ({ symbol }) => {
    const resolved = requireResolvedSymbol(symbol);
    if (resolved.error) return resolved.error;
    const ticker = resolved.symbol;
    const dedicated = await api(`/api/graham/${encodeURIComponent(ticker)}/valuation`);
    let bag = chooseValuationBag(dedicated, null);
    if (!hasValuationPoints(bag)) {
      const full = await api(`/api/graham/${encodeURIComponent(ticker)}`);
      bag = chooseValuationBag(dedicated, full);
    }
    return { content: [{ type: 'text', text: formatValuationMarkdown(ticker, bag) }] };
  })
);

// ----------------------------- get_stock_price ------------------------------

server.registerTool(
  'get_stock_price',
  {
    title: 'Get Stock Price',
    description: `Latest price and currency for one ticker, ISIN, or company name. Resolves European listings such as AZN.L (London prices in GBp) and names such as LVMH to MC.PA. Also accepts ISINs such as FR0000120321 or GB0009895292. Returns an MCP error with suggestions when the symbol is unknown or the price is missing/zero. Not counted in the Score VI quota.`,
    inputSchema: { symbol: z.string().describe('Stock ticker, ISIN, or company name (e.g. AAPL, AZN.L, FR0000120321, LVMH, MC.PA)') },
    annotations: READ_OPEN
  },
  tracked('get_stock_price', async ({ symbol }) => {
    const resolved = requireResolvedSymbol(symbol);
    if (resolved.error) return resolved.error;
    const ticker = resolved.symbol;
    const d = await api(`/api/graham/yahoo-quote/${encodeURIComponent(ticker)}`);
    let price = d?.price;
    let currency = d?.currency;
    let quotedSymbol = d?.symbol || ticker;
    if (isMissingPrice(price)) {
      const pub = await api(`/api/public/score/${encodeURIComponent(ticker)}?lang=${currentLang()}`, { acceptStatus: [404] }).catch(() => null);
      if (!isMissingPrice(pub?.currentPrice)) {
        price = pub.currentPrice;
        currency = pub.currency || currency;
        quotedSymbol = pub.symbol || quotedSymbol;
      }
    }
    if (isMissingPrice(price)) {
      return symbolErrorResult(symbol, rankCoveredStocks(symbol), 'price');
    }
    if (!currency) {
      currency = /\.L$/i.test(quotedSymbol) ? 'GBp' : (/\.(PA|AS|BR|DE|MI|MC)$/i.test(quotedSymbol) ? 'EUR' : 'USD');
    }
    const text = `**${quotedSymbol}** : ${fmtPrice(price)} ${currency}`;
    return { content: [{ type: 'text', text }] };
  })
);

// ----------------------------- get_price_history ----------------------------

server.registerTool(
  'get_price_history',
  {
    title: 'Get Price History',
    description: `Price-history summary for one ticker: first and last price, change, high, low, and the last 10 points.
Not counted in the Score VI quota.`,
    inputSchema: {
      symbol: z.string().describe('Stock ticker, ISIN, or company name (e.g. AAPL, AZN.L, FR0000120321, LVMH)'),
      range: z.enum(['1mo', '3mo', '6mo', '1y', '2y', '5y']).default('1y').describe('History window (default: 1y)'),
      interval: z.enum(['1d', '1wk', '1mo']).default('1d').describe('Bar interval (default: 1d)')
    },
    annotations: READ_OPEN
  },
  tracked('get_price_history', async ({ symbol, range, interval }) => {
    const resolved = requireResolvedSymbol(symbol);
    if (resolved.error) return resolved.error;
    const ticker = resolved.symbol;
    const d = await api(`/api/graham/yahoo-finance/${encodeURIComponent(ticker)}?range=${range}&interval=${interval}`);

    if (!Array.isArray(d) || d.length === 0) {
      return symbolErrorResult(symbol, rankCoveredStocks(symbol), 'price');
    }

    const first = d[0];
    const last = d[d.length - 1];
    const change = ((last.value - first.value) / first.value * 100).toFixed(1);
    const min = Math.min(...d.map(p => p.value));
    const max = Math.max(...d.map(p => p.value));

    const text = [
      `# ${t('history', { symbol: ticker, range })}`,
      `- **${t('firstPrice')}** : ${first.value.toFixed(2)} (${first.time})`,
      `- **${t('lastPrice')}** : ${last.value.toFixed(2)} (${last.time})`,
      `- **${t('change')}** : ${change}%`,
      `- **${t('low')}** : ${min.toFixed(2)}`,
      `- **${t('high')}** : ${max.toFixed(2)}`,
      `- **${t('points')}** : ${d.length}`,
      '',
      `## ${t('sample')}`,
      mdTable(
        [t('date'), t('price')],
        d.slice(-10).map(p => [p.time, p.value.toFixed(2)])
      )
    ].join('\n');

    return { content: [{ type: 'text', text }] };
  })
);

// ----------------------------- get_moat_score -------------------------------

server.registerTool(
  'get_moat_score',
  {
    title: 'Get Moat Score',
    description: `Cached competitive-advantage (moat) score from 1 to 5 for one ticker.
Not counted in the Score VI quota.`,
    inputSchema: { symbol: z.string().describe('Stock ticker, ISIN, or company name (e.g. AAPL, AZN.L, FR0000120321, LVMH)') },
    annotations: READ_OPEN
  },
  tracked('get_moat_score', async ({ symbol }) => {
    const resolved = requireResolvedSymbol(symbol);
    if (resolved.error) return resolved.error;
    const ticker = resolved.symbol;
    const d = await api(`/api/graham/${encodeURIComponent(ticker)}/moat`);
    const score = d.moatScore;
    if (score == null) {
      return { content: [{ type: 'text', text: t('moatMissing', { symbol: ticker }) }] };
    }
    const labels = { 1: t('moat1'), 2: t('moat2'), 3: t('moat3'), 4: t('moat4'), 5: t('moat5') };
    const text = `**MOAT ${ticker}** : ${score}/5 — ${labels[score] || ''}${d.fromCache ? ' (cache)' : ''}`;
    return { content: [{ type: 'text', text }] };
  })
);

// ----------------------------- get_management_score -------------------------

server.registerTool(
  'get_management_score',
  {
    title: 'Get Management Score',
    description: `Cached management-quality score from 1 to 5 (track record, capital allocation, communication, shareholder alignment).
Not counted in the Score VI quota.`,
    inputSchema: { symbol: z.string().describe('Stock ticker, ISIN, or company name (e.g. AAPL, AZN.L, FR0000120321, LVMH)') },
    annotations: READ_OPEN
  },
  tracked('get_management_score', async ({ symbol }) => {
    const resolved = requireResolvedSymbol(symbol);
    if (resolved.error) return resolved.error;
    const ticker = resolved.symbol;
    const d = await api(`/api/graham/${encodeURIComponent(ticker)}/management`);
    const score = d.managementScore;
    if (score == null) {
      return { content: [{ type: 'text', text: t('mgmtMissing', { symbol: ticker }) }] };
    }
    const labels = { 1: t('mgmt1'), 2: t('mgmt2'), 3: t('mgmt3'), 4: t('mgmt4'), 5: t('mgmt5') };
    const text = `**Management ${ticker}** : ${score}/5 — ${labels[score] || ''}${d.fromCache ? ' (cache)' : ''}`;
    return { content: [{ type: 'text', text }] };
  })
);

// ----------------------------- screen_stocks --------------------------------

server.registerTool(
  'screen_stocks',
  {
    title: 'Screen Stocks',
    description: `Recently analyzed stocks ranked by Score VI, highest first (public free tier: max 10 results).
Returns ticker, name, score, current price, published intrinsic value (with currency), margin of safety (%) and sector when available.
Optional filters: region (US, EU, ASIA, CA), sector (e.g. Technology, Healthcare), minScore (Score VI minimum), minMargin (minimum margin of safety in %).
Deduplicates the same company listed twice (local share and ADR). Does not invent intrinsic values.
Not counted in the Score VI quota. More than 10 rows requires a Pro or Premium site subscription.`,
    inputSchema: {
      limit: z.number().min(1).max(10).default(10).describe('Number of results (default: 10, max: 10 — free public limit)'),
      region: z.string().optional().describe('Market / region filter: US, EU, ASIA or CA'),
      sector: z.string().optional().describe('Sector filter, e.g. Technology, Healthcare, Financials'),
      minScore: z.number().optional().describe('Minimum Score VI (0-100)'),
      minMargin: z.number().optional().describe('Minimum margin of safety in percent, e.g. 10 for +10%')
    },
    annotations: READ_OPEN
  },
  tracked('screen_stocks', async ({ limit, region, sector, minScore, minMargin }) => {
    const cacheKey = screenStocksCacheKey({ limit, region, sector, minScore, minMargin }, currentLang());
    const cached = getScreenCache(cacheKey);
    if (cached) return cached;

    const capped = Math.min(Math.max(1, Number(limit) || 10), 10);
    const params = new URLSearchParams({ limit: String(capped) });
    if (region) params.set('region', String(region));
    if (sector) params.set('sector', String(sector));
    if (minScore != null && minScore !== '') params.set('minScore', String(minScore));
    if (minMargin != null && minMargin !== '') params.set('minMargin', String(minMargin));
    const d = await api(`/api/graham/screener/results?${params.toString()}`);
    const results = d.results || [];

    if (!results.length) {
      const empty = { content: [{ type: 'text', text: t('screenerEmpty') }] };
      setScreenCache(cacheKey, empty);
      return empty;
    }

    const regionWanted = String(region || '').trim().toUpperCase();
    const regionNorm = regionWanted === 'EUROPE' || regionWanted === 'EU' ? 'EU'
      : regionWanted === 'USA' || regionWanted === 'US' ? 'US'
      : regionWanted === 'ASIA' || regionWanted === 'ASIE' ? 'ASIA'
      : regionWanted === 'CANADA' || regionWanted === 'CA' ? 'CA'
      : regionWanted;
    const seenCompanies = new Set();
    const ranked = [];
    for (const row of results) {
      if (!row || row.valuationStatus === 'non_computable' || row.score == null) continue;
      if (regionNorm && regionNorm !== 'ALL' && String(row.region || '').toUpperCase() !== regionNorm) continue;
      if (minScore != null && minScore !== '' && !(Number(row.score) >= Number(minScore))) continue;
      const sectorLabel = row.sector || coveredSectorLabel(row.symbol);
      if (sector && sectorLabel && !String(sectorLabel).toLowerCase().includes(String(sector).toLowerCase())
        && !String(sector).toLowerCase().includes(String(sectorLabel).toLowerCase())) continue;
      if (sector && !sectorLabel) continue;
      const key = String(row.isin || row.name || row.symbol || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
      if (key && seenCompanies.has(key)) continue;
      if (key) seenCompanies.add(key);
      ranked.push({ ...row, sector: sectorLabel || row.sector || '' });
    }
    const slice = ranked.slice(0, Math.max(capped * 2, capped));
    const pubs = await Promise.all(
      slice.map((r) => {
        const sym = r.symbol || '';
        if (!sym) return Promise.resolve(null);
        return api(`/api/public/score/${encodeURIComponent(sym)}?lang=${currentLang()}`, { acceptStatus: [404] }).catch(() => null);
      })
    );

    const kept = [];
    for (let i = 0; i < slice.length && kept.length < capped; i++) {
      const cells = screenerValuationCells(pubs[i], {
        symbol: slice[i].symbol || '',
        lang: currentLang()
      });
      if (cells.excludeFromRanking) continue;
      if (minMargin != null && minMargin !== '') {
        const margin = Number(pubs[i]?.marginOfSafety ?? slice[i].marginOfSafety);
        if (!Number.isFinite(margin) || margin < Number(minMargin)) continue;
      }
      kept.push({ row: slice[i], cells, pub: pubs[i] });
    }

    if (!kept.length) {
      const empty = { content: [{ type: 'text', text: t('screenerEmpty') }] };
      setScreenCache(cacheKey, empty);
      return empty;
    }

    const sections = [`# ${t('screenerTitle', { count: kept.length })}`];
    const headers = [t('colTicker'), t('colName'), t('colScore'), t('price'), t('colIv'), t('colMargin'), t('sector')];
    let anyMissing = false;
    const rows = kept.map(({ row: r, cells, pub }) => {
      if (cells.missing) anyMissing = true;
      const sectorLabel = r.sector || pub?.sector || coveredSectorLabel(r.symbol) || '';
      return [
        r.symbol || '?',
        (r.companyName || r.name || '').slice(0, 25),
        r.score != null ? `${r.score}/100` : '—',
        cells.price,
        cells.iv,
        cells.margin,
        sectorLabel ? String(sectorLabel).slice(0, 18) : '—'
      ];
    });

    sections.push(mdTable(headers, rows));
    if (anyMissing) sections.push('', t('screenerIvNote'));
    const payload = { content: [{ type: 'text', text: sections.join('\n') }] };
    setScreenCache(cacheKey, payload);
    return payload;
  })
);

// ----------------------------- compare_stocks ------------------------------

server.registerTool(
  'compare_stocks',
  {
    title: 'Compare Stocks',
    description: `Side-by-side published Score VI for 2 to 8 tickers: score, price, P/E and name.
Reads the public cache and does not list the ten criteria.
Counts toward the monthly Score VI quota.`,
    inputSchema: {
      symbols: z.array(z.string()).min(2).max(8).describe('Tickers, ISINs or company names to compare (2-8, e.g. ["AAPL","LVMH","FR0000120321"])')
    },
    annotations: READ_OPEN
  },
  withQuota('compare_stocks', async ({ symbols }) => {
    const batch = resolveSymbols(symbols);
    if (!batch.ok) return symbolErrorResult(batch.input, batch.suggestions);
    const tickers = batch.symbols;
    noteTickers(tickers);
    const results = await Promise.allSettled(
      tickers.map(s => api(`/api/public/score/${encodeURIComponent(s)}?lang=${currentLang()}`, { acceptStatus: [404] }))
    );

    const sections = [`# ${t('compareTitle', { tickers: tickers.join(' vs ') })}`];
    const headers = [t('colMetric'), ...tickers];
    const cell = (r, fn) => (r.status === 'fulfilled' ? fn(r.value) : '—');
    const rows = [
      [t('scoreLabel'), ...results.map(r => cell(r, d => d.score != null ? `${d.score}/100` : t('notPublished')))],
      [t('price'), ...results.map(r => cell(r, d => d.currentPrice != null ? `${fmtPrice(d.currentPrice)} ${d.currency || ''}`.trim() : '—'))],
      ['P/E', ...results.map(r => cell(r, d => d.peRatio != null ? fmtPe(d.peRatio) : '—'))],
      [t('colName'), ...results.map(r => cell(r, d => (d.companyName || '').slice(0, 22) || '—'))],
    ];
    sections.push(mdTable(headers, rows));

    const scored = results
      .map((r, i) => ({ symbol: tickers[i], score: r.status === 'fulfilled' ? r.value?.score : null }))
      .filter(r => r.score != null)
      .sort((a, b) => b.score - a.score);
    if (scored.length > 0) {
      sections.push('');
      sections.push(t('best', { symbol: scored[0].symbol, score: scored[0].score }));
    }
    sections.push('');
    sections.push(t('compareNote'));

    return { content: [{ type: 'text', text: sections.join('\n') }] };
  })
);

  // ----------------------------- prompts --------------------------------------

  server.registerPrompt(
    'analyze_a_stock',
    {
      title: 'Analyze a stock',
      description: 'Walk through the Score VI for one ticker: profile, score, criteria, and key ratios.',
      argsSchema: {
        symbol: z.string().describe('Stock ticker, ISIN, or company name (e.g. AAPL, AZN.L, FR0000120321, LVMH, MC.PA)')
      }
    },
    ({ symbol }) => ({
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: `Analyze ${symbol} with Valeur Intrinsèque. Call analyze_stock (and get_intrinsic_value if useful). Summarize the Score VI out of 100, which criteria pass or fail, price and P/E, and whether the stock looks undervalued, mixed, or weak. This is research input, not investment advice.`
        }
      }]
    })
  );

  server.registerPrompt(
    'compare_two_stocks',
    {
      title: 'Compare two stocks',
      description: 'Side-by-side Score VI comparison of two tickers.',
      argsSchema: {
        symbol_a: z.string().describe('First ticker or company name'),
        symbol_b: z.string().describe('Second ticker or company name')
      }
    },
    ({ symbol_a, symbol_b }) => ({
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: `Compare ${symbol_a} and ${symbol_b} with Valeur Intrinsèque. Call compare_stocks with both symbols, then analyze_stock on each if you need the ten criteria. Rank them by Score VI, note price and P/E, and say which looks stronger on quality and valuation. Not investment advice.`
        }
      }]
    })
  );

  server.registerPrompt(
    'filter_undervalued_stocks',
    {
      title: 'Filter undervalued stocks',
      description: 'Use the screener to surface high Score VI names worth a closer look.',
      argsSchema: {
        limit: z.string().optional().describe('How many screener rows to pull (1–10, default 10 — free public limit)')
      }
    },
    ({ limit }) => {
      const n = Math.min(10, Math.max(1, parseInt(limit, 10) || 10));
      return {
        messages: [{
          role: 'user',
          content: {
            type: 'text',
            text: `Find undervalued or high-quality names with Valeur Intrinsèque. Call screen_stocks with limit ${n}, keep the highest Score VI rows (especially 70+), and briefly explain why each stands out (score, price). Optionally open analyze_stock on the top 1–3. Not investment advice.`
          }
        }]
      };
    }
  );

  // resources/list stays empty; directories are registered above.
  server.setResourceRequestHandlers();
  instrumentProtocol(server);

  return server;
}

// ---------------------------------------------------------------------------
// Auth middleware for Remote mode
// ---------------------------------------------------------------------------

function bearerToken(req) {
  const authHeader = req.headers['authorization'] || '';
  if (authHeader.startsWith('Bearer ')) return authHeader.slice(7).trim();
  return String(req.headers['x-api-key'] || '').trim();
}

const postHits = new Map();
function postRateLimited(ip) {
  const now = Date.now();
  const prev = (postHits.get(ip) || []).filter((t) => now - t < 60_000);
  prev.push(now);
  postHits.set(ip, prev);
  return prev.length > 60;
}

// ---------------------------------------------------------------------------
// Start — stdio (local) or Streamable HTTP (remote)
// ---------------------------------------------------------------------------

async function main() {
  if (!IS_REMOTE) {
    const transport = new StdioServerTransport();
    const mcp = createMcpServer();
    stdioClient = () => mcp.server.getClientVersion() || {};
    await mcp.connect(transport);
    return;
  }

  // Une session = un serveur. Le SDK n'accepte qu'un transport par instance.
  const sessions = new Map();

  const httpServer = createServer((req, res) => {
    const sessionIdHeader = req.headers['mcp-session-id'];
    const existingSession = sessionIdHeader && sessions.has(sessionIdHeader) ? sessions.get(sessionIdHeader) : null;
    const ctx = {
      apiKey: bearerToken(req),
      clientIp: clientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      paymentHeader: req.headers['x-payment'] || req.headers['payment-signature'] || '',
      client: existingSession?.client || (() => ({}))
    };
    langStore.run(pickLang(req.headers['accept-language']), () => requestContext.run(ctx, async () => {
      try {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key, X-PAYMENT, Mcp-Session-Id, Mcp-Protocol-Version');
        res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id, X-PAYMENT-RESPONSE');
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

        const path = (req.url || '').split('?')[0];

        if (path === '/robots.txt') {
          res.writeHead(200, { 'Content-Type': 'text/plain' });
          res.end('User-agent: *\nDisallow: /\n');
          return;
        }

        if (path === '/health') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            status: 'ok',
            service: 'valeur-intrinseque-mcp',
            version: SERVER_VERSION,
            uptimeSec: Math.round(process.uptime()),
            sessions: sessions.size,
            backend: API_BASE
          }));
          return;
        }

        if (path !== '/mcp') {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Not found. MCP endpoint is at /mcp' }));
          return;
        }

        if (req.method === 'POST' && postRateLimited(ctx.clientIp)) {
          res.writeHead(429, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: t('rateLimit') }));
          return;
        }

        const sessionId = req.headers['mcp-session-id'];

        if (req.method === 'POST') {
          if (sessionId && sessions.has(sessionId)) {
            await sessions.get(sessionId).transport.handleRequest(req, res);
            return;
          }
          const mcp = createMcpServer();
          const clientFn = () => mcp.server.getClientVersion() || {};
          ctx.client = clientFn;
          const transport = new StreamableHTTPServerTransport({
            sessionIdGenerator: () => randomUUID(),
          });
          transport.onclose = () => {
            const sid = transport.sessionId;
            if (sid) sessions.delete(sid);
            mcp.close().catch(() => {});
          };
          await mcp.connect(transport);
          await transport.handleRequest(req, res);
          if (transport.sessionId) sessions.set(transport.sessionId, { transport, server: mcp, client: clientFn });
        } else if (req.method === 'GET') {
          if (sessionId && sessions.has(sessionId)) {
            await sessions.get(sessionId).transport.handleRequest(req, res);
          } else {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Missing or invalid Mcp-Session-Id for GET' }));
          }
        } else if (req.method === 'DELETE') {
          if (sessionId && sessions.has(sessionId)) {
            await sessions.get(sessionId).transport.close();
            sessions.delete(sessionId);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true }));
          } else {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Session not found' }));
          }
        } else {
          res.writeHead(405, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Method not allowed' }));
        }
      } catch (err) {
        console.error('[mcp] request error:', err?.message || err);
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Erreur MCP' }));
        }
      }
    }));
  });

  httpServer.listen(MCP_PORT, '0.0.0.0', () => {
    console.log(`🚀 Valeur Intrinsèque MCP Server (remote) ${SERVER_VERSION}`);
    console.log(`   Endpoint: http://0.0.0.0:${MCP_PORT}/mcp`);
    console.log(`   Health:   http://0.0.0.0:${MCP_PORT}/health`);
    console.log(`   Clés:     optionnelles (vi_live_… pour le quota, sinon l'IP)`);
    console.log(`   Backend:  ${API_BASE}`);
    console.log(`   Metering: 2/mois sans clé (IP), 10/mois avec clé confirmée`);
    console.log(`   x402:     ${x402Enabled() ? `activé — ${priceUsdc()} USDC/appel → ${x402Config.PAY_TO}` : 'meter-only (définir X402_PAY_TO + X402_FACILITATOR_URL pour encaisser)'}`);
  });
}

main().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
