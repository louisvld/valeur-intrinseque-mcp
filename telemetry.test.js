import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { reportToolCall, reportProtocolEvent, PROTOCOL_EVENTS, sanitizeArgs } from './telemetry.js';

test('les arguments envoyés ne contiennent pas de secret', () => {
  const clean = sanitizeArgs({
    symbol: 'aapl',
    apiKey: 'vi_live_secret',
    token: 'x',
    range: '1y',
    symbols: ['MSFT', 'OR.PA']
  });
  assert.deepEqual(clean, { symbol: 'aapl', range: '1y', symbols: ['MSFT', 'OR.PA'] });
});

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
}

function closeServer(server) {
  if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
  return new Promise((resolve) => server.close(() => resolve()));
}

async function waitForBody(read) {
  for (let i = 0; i < 40; i++) {
    const body = read();
    if (body) return body;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('télémetrie non reçue');
}

test('le signal part sans attendre le backend', async () => {
  let seen = null;
  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      seen = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      setTimeout(() => {
        res.writeHead(204);
        res.end();
      }, 400);
    });
  });
  await listen(server);
  try {
    const { port } = server.address();
    const started = Date.now();
    reportToolCall({
      apiBase: `http://127.0.0.1:${port}`,
      source: 'mcp-npm',
      apiKey: 'vi_live_secret',
      clientIp: '203.0.113.8',
      userAgent: 'cursor',
      clientName: 'cursor',
      clientVersion: '1.2.3',
      tool: 'get_intrinsic_value',
      args: { symbol: 'AAPL', apiKey: 'vi_live_secret' },
      ok: true,
      error: null,
      latencyMs: 42
    });
    const elapsed = Date.now() - started;
    assert.ok(elapsed < 100, `bloqué ${elapsed}ms`);
    seen = await waitForBody(() => seen);
    assert.equal(seen.tool, 'get_intrinsic_value');
    assert.equal(seen.arguments.symbol, 'AAPL');
    assert.equal(seen.arguments.apiKey, undefined);
    assert.equal(seen.latencyMs, 42);
    assert.equal(seen.source, 'mcp-npm');
    assert.equal(seen.score, undefined);
    assert.equal(seen.httpStatus, undefined);
  } finally {
    await closeServer(server);
  }
});

test('reportProtocolEvent envoie mcp_initialize ou mcp_tools_list sans outil', async () => {
  let seen = null;
  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      seen = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      res.writeHead(204);
      res.end();
    });
  });
  await listen(server);
  try {
    const { port } = server.address();
    reportProtocolEvent({
      apiBase: `http://127.0.0.1:${port}`,
      source: 'mcp-npm',
      apiKey: 'vi_live_secret',
      clientIp: '203.0.113.8',
      userAgent: 'claude-desktop',
      clientName: 'claude-ai',
      clientVersion: '0.1.0',
      event: PROTOCOL_EVENTS.initialize
    });
    seen = await waitForBody(() => seen);
    assert.equal(seen.event, 'mcp_initialize');
    assert.equal(seen.ok, true);
    assert.equal(seen.tool, undefined);
    assert.equal(seen.source, 'mcp-npm');
    assert.equal(seen.clientName, 'claude-ai');
    assert.equal(seen.clientVersion, '0.1.0');
    assert.equal(seen.apiKey, 'vi_live_secret');

    seen = null;
    reportProtocolEvent({
      apiBase: `http://127.0.0.1:${port}`,
      source: 'mcp-remote',
      clientName: 'claude-ai',
      clientVersion: '0.1.0',
      event: PROTOCOL_EVENTS.toolsList
    });
    seen = await waitForBody(() => seen);
    assert.equal(seen.event, 'mcp_tools_list');
    assert.equal(seen.source, 'mcp-remote');
    assert.equal(seen.tool, undefined);

    seen = null;
    reportProtocolEvent({
      apiBase: `http://127.0.0.1:${port}`,
      source: 'mcp-npm',
      event: 'mcp_tool_called'
    });
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(seen, null);
  } finally {
    await closeServer(server);
  }
});

test('le score, le statut et les tickers partent sans secret', async () => {
  let seen = null;
  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      seen = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      res.writeHead(204);
      res.end();
    });
  });
  await listen(server);
  try {
    const { port } = server.address();
    reportToolCall({
      apiBase: `http://127.0.0.1:${port}`,
      source: 'mcp-remote',
      apiKey: 'vi_live_secret',
      tool: 'compare_stocks',
      args: { symbols: ['AAPL', 'MSFT'], apiKey: 'vi_live_secret' },
      ok: true,
      latencyMs: 10,
      score: null,
      httpStatus: 200,
      tickers: ['AAPL', 'MSFT']
    });
    seen = await waitForBody(() => seen);
    assert.equal(seen.score, null);
    assert.equal(seen.httpStatus, 200);
    assert.deepEqual(seen.tickers, ['AAPL', 'MSFT']);
    assert.equal(seen.arguments.apiKey, undefined);
    assert.equal(JSON.stringify(seen.arguments).includes('vi_live_secret'), false);
    assert.equal(seen.apiKey, 'vi_live_secret');
  } finally {
    await closeServer(server);
  }
});
