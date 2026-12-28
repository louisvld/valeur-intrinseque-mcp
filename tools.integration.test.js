import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = path.dirname(fileURLToPath(import.meta.url));

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function startMockApi({ allowUsage = true } = {}) {
  const hits = { screener: 0, publicScore: 0 };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const pathName = decodeURIComponent(url.pathname);

    if (pathName === '/api/mcp/usage/check' && req.method === 'POST') {
      return json(res, 200, allowUsage
        ? { allowed: true, used: 0, limit: 10 }
        : { allowed: false, used: 2, limit: 2 });
    }

    if (pathName === '/api/graham/yahoo-quote/AZN.L') {
      return json(res, 200, { symbol: 'AZN.L', price: null, currency: 'USD' });
    }
    if (pathName === '/api/graham/yahoo-quote/OR.PA' || pathName === '/api/graham/yahoo-quote/FR0000120321') {
      return json(res, 200, { symbol: 'OR.PA', price: 453.75, currency: 'EUR' });
    }
    if (pathName === '/api/graham/yahoo-quote/AAPL') {
      return json(res, 200, { symbol: 'AAPL', price: 190.5, currency: 'USD' });
    }

    if (pathName === '/api/public/score/AZN.L') {
      return json(res, 200, {
        symbol: 'AZN.L',
        companyName: 'AstraZeneca PLC',
        score: 61,
        currentPrice: 13840,
        currency: 'GBp',
        priceAsOf: '2026-12-24',
        interpretation: 'Lecture mixte sur les critères, et le cours est au-dessus de la valeur intrinsèque.'
      });
    }
    if (pathName === '/api/public/score/OR.PA' || pathName === '/api/public/score/FR0000120321') {
      return json(res, 200, {
        symbol: 'OR.PA',
        companyName: "L'Oréal S.A.",
        score: 50,
        currentPrice: 453.75,
        currency: 'EUR',
        interpretation: 'Lecture mixte sur les critères, et le cours est au-dessus de la valeur intrinsèque.'
      });
    }
    if (pathName === '/api/public/score/NVDA') {
      const lang = url.searchParams.get('lang') || req.headers['accept-language'] || 'fr';
      return json(res, 200, {
        symbol: 'NVDA',
        companyName: 'NVIDIA Corporation',
        score: 94,
        interpretation: String(lang).startsWith('en')
          ? 'Strong company on quality and price — worth a closer look.'
          : 'Entreprise solide côté qualité et prix — à étudier en détail.',
        currentPrice: 140.81,
        currency: 'USD',
        intrinsicValue: 69.37,
        marginOfSafety: -50.7,
        priceAsOf: '2026-12-23',
        calculatedOn: '2026-12-23'
      });
    }
    if (pathName.startsWith('/api/public/score/')) {
      hits.publicScore += 1;
      const symbol = pathName.split('/').pop();
      return json(res, 200, {
        symbol,
        score: 80,
        currentPrice: 10,
        currency: 'USD',
        intrinsicValue: 12,
        marginOfSafety: 20,
        valuationStatus: 'ok'
      });
    }

    if (pathName === '/api/graham/screener/results') {
      hits.screener += 1;
      const limit = Number(url.searchParams.get('limit') || 10);
      const region = url.searchParams.get('region');
      const sector = url.searchParams.get('sector');
      const minScore = url.searchParams.get('minScore');
      const minMargin = url.searchParams.get('minMargin');
      let rows = [
        { symbol: 'NVDA', name: 'NVIDIA Corporation', score: 94, sector: 'Technology', region: 'US', valuationStatus: 'ok' },
        { symbol: 'BKNG', name: 'Booking Holdings Inc.', score: 93, sector: 'Consumer Cyclical', region: 'US', valuationStatus: 'ok' },
        { symbol: 'NOVO-B.CO', name: 'Novo Nordisk A/S', score: 92, sector: 'Healthcare', region: 'EU', valuationStatus: 'ok' },
        { symbol: '2330.TW', name: 'Taiwan Semiconductor Manufacturing Company Limited', score: 85, sector: 'Technology', region: 'ASIA', valuationStatus: 'ok' },
        { symbol: 'ACGL', name: 'Arch Capital Group Ltd.', score: 83, sector: 'Financial Services', region: 'US', valuationStatus: 'ok' },
        { symbol: 'FICO', name: 'Fair Isaac Corporation', score: 82, sector: 'Technology', region: 'US', valuationStatus: 'ok' },
        { symbol: 'MCD', name: "McDonald's Corporation", score: 81, sector: 'Consumer Cyclical', region: 'US', valuationStatus: 'ok' },
        { symbol: 'ASML.AS', name: 'ASML Holding', score: 80, sector: 'Technology', region: 'EU', valuationStatus: 'ok' },
        { symbol: 'MC.PA', name: 'LVMH', score: 78, sector: 'Luxury', region: 'EU', valuationStatus: 'ok' },
        { symbol: 'SAP.DE', name: 'SAP SE', score: 77, sector: 'Technology', region: 'EU', valuationStatus: 'ok' },
        { symbol: 'AAPL', name: 'Apple Inc.', score: 76, sector: 'Technology', region: 'US', valuationStatus: 'ok' }
      ];
      if (region) rows = rows.filter((row) => row.region === region.toUpperCase() || (region.toLowerCase() === 'europe' && row.region === 'EU'));
      if (sector) rows = rows.filter((row) => String(row.sector).toLowerCase().includes(sector.toLowerCase()));
      if (minScore) rows = rows.filter((row) => row.score >= Number(minScore));
      if (minMargin) rows = rows.filter((row) => row.symbol !== 'NVDA');
      return json(res, 200, { results: rows.slice(0, Math.max(limit, 10)), limited: true, limit });
    }

    json(res, 404, { error: 'not found', path: pathName });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, port, hits });
    });
  });
}

async function withClient(apiPort, fn, extraEnv = {}) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['index.js'],
    cwd: root,
    env: { ...process.env, VI_API_URL: `http://127.0.0.1:${apiPort}`, ...extraEnv },
    stderr: 'pipe'
  });
  const client = new Client({ name: 'vi-tools-test', version: '1.0.0' });
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close();
  }
}

test('get_stock_price AZN.L : repli Score VI, cours GBp', async () => {
  const { server, port } = await startMockApi();
  try {
    await withClient(port, async (client) => {
      const tools = await client.listTools();
      const priceTool = tools.tools.find((tool) => tool.name === 'get_stock_price');
      assert.match(priceTool.description, /ISIN/);
      assert.match(priceTool.inputSchema.properties.symbol.description, /ISIN|FR0000120321/);

      const azn = await client.callTool({ name: 'get_stock_price', arguments: { symbol: 'AZN.L' } });
      const aznText = azn.content.map((part) => part.text || '').join('\n');
      assert.equal(azn.isError, undefined);
      assert.match(aznText, /AZN\.L/);
      assert.match(aznText, /13840/);
      assert.match(aznText, /GBp/);

      const isin = await client.callTool({ name: 'get_stock_price', arguments: { symbol: 'FR0000120321' } });
      const isinText = isin.content.map((part) => part.text || '').join('\n');
      assert.match(isinText, /OR\.PA/);
      assert.match(isinText, /453\.75/);
      assert.match(isinText, /EUR/);
    });
  } finally {
    server.close();
  }
});

test('screen_stocks limit=10, secteurs, filtres, pas de quota', async () => {
  const { server, port } = await startMockApi();
  try {
    await withClient(port, async (client) => {
      const tools = await client.listTools();
      const screen = tools.tools.find((tool) => tool.name === 'screen_stocks');
      assert.match(screen.description, /minScore/);
      assert.match(screen.description, /region/);
      assert.ok(screen.inputSchema.properties.sector);
      assert.ok(screen.inputSchema.properties.minMargin);

      const top = await client.callTool({ name: 'screen_stocks', arguments: { limit: 10 } });
      const text = top.content.map((part) => part.text || '').join('\n');
      const tickers = [...text.matchAll(/^\| ([A-Z0-9.-]+) \|/gm)].map((m) => m[1]).filter((s) => s !== 'Ticker' && s !== '---');
      assert.equal(tickers.length, 10, text);
      assert.match(text, /Technology|Healthcare|Luxury/);
      assert.equal(text.includes('| NVDA |') && text.includes('| NVO |'), false);

      const filtered = await client.callTool({
        name: 'screen_stocks',
        arguments: { limit: 10, region: 'EU', sector: 'Technology', minScore: 77 }
      });
      const filteredText = filtered.content.map((part) => part.text || '').join('\n');
      assert.match(filteredText, /ASML\.AS/);
      assert.match(filteredText, /SAP\.DE/);
      assert.equal(filteredText.includes('NVDA'), false);
    });
  } finally {
    server.close();
  }
});

test('screen_stocks réutilise le cache mémoire pour les mêmes paramètres', async () => {
  const { server, port, hits } = await startMockApi();
  try {
    await withClient(port, async (client) => {
      const first = await client.callTool({ name: 'screen_stocks', arguments: { limit: 10 } });
      const second = await client.callTool({ name: 'screen_stocks', arguments: { limit: 10 } });
      const firstText = first.content.map((part) => part.text || '').join('\n');
      const secondText = second.content.map((part) => part.text || '').join('\n');
      assert.equal(firstText, secondText);
      assert.equal(hits.screener, 1);

      await client.callTool({
        name: 'screen_stocks',
        arguments: { limit: 10, region: 'EU', sector: 'Technology', minScore: 77 }
      });
      assert.equal(hits.screener, 2);

      await client.callTool({
        name: 'screen_stocks',
        arguments: { limit: 10, region: 'europe', sector: 'technology', minScore: 77 }
      });
      assert.equal(hits.screener, 2);
    });
  } finally {
    server.close();
  }
});

test('get_intrinsic_value NVDA : verdict cohérent avec une marge négative', async () => {
  const { server, port } = await startMockApi();
  try {
    await withClient(port, async (client) => {
      const result = await client.callTool({ name: 'get_intrinsic_value', arguments: { symbol: 'NVDA' } });
      const text = result.content.map((part) => part.text || '').join('\n');
      assert.match(text, /94\/100/);
      assert.match(text, /-50\.7%/);
      assert.match(text, /au-dessus de la valeur intrinsèque|above the estimated intrinsic value/);
      assert.equal(/qualité et prix|quality and price reading is favourable/i.test(text), false);
    }, { VI_LANG: 'fr' });
  } finally {
    server.close();
  }
});

test('quota épuisé : message clé gratuite sans paiement', async () => {
  const { server, port } = await startMockApi({ allowUsage: false });
  const mcpPort = 19000 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, ['index.js', '--remote'], {
    cwd: root,
    env: {
      ...process.env,
      MCP_PORT: String(mcpPort),
      VI_API_URL: `http://127.0.0.1:${port}`,
      VI_LANG: 'en'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  try {
    for (let i = 0; i < 40; i++) {
      try {
        const health = await fetch(`http://127.0.0.1:${mcpPort}/health`);
        if (health.ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 50));
    }
    const init = await fetch(`http://127.0.0.1:${mcpPort}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'quota-test', version: '1' } }
      })
    });
    const sid = init.headers.get('mcp-session-id');
    await fetch(`http://127.0.0.1:${mcpPort}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'Mcp-Session-Id': sid },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })
    });
    const call = await fetch(`http://127.0.0.1:${mcpPort}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'Mcp-Session-Id': sid,
        'Accept-Language': 'en'
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'get_intrinsic_value', arguments: { symbol: 'NVDA' } }
      })
    });
    const raw = await call.text();
    assert.match(raw, /Free quota reached/);
    assert.match(raw, /free API key/i);
    assert.match(raw, /\/en\/mcp-pro/);
    assert.equal(raw.includes('/fr/mcp-pro'), false);
    assert.equal(/pay for|payable|pay to continue/i.test(raw), false);
  } finally {
    child.kill('SIGTERM');
    server.close();
  }
});
