import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_REPO = 'https://github.com/louisvld/valeur-intrinseque-mcp';

function readJson(name) {
  return JSON.parse(readFileSync(path.join(root, name), 'utf8'));
}

function readText(name) {
  return readFileSync(path.join(root, name), 'utf8');
}

test('package.json et le lockfile sont en 1.0.13', () => {
  const pkg = readJson('package.json');
  const lock = readJson('package-lock.json');
  assert.equal(pkg.name, 'valeur-intrinseque-mcp');
  assert.equal(pkg.version, '1.0.13');
  assert.equal(lock.version, '1.0.13');
  assert.equal(lock.packages[''].version, '1.0.13');
  assert.ok(pkg.files.includes('LICENSE'));
  assert.ok(pkg.files.includes('statements.js'));
  assert.ok(pkg.files.includes('meter.js'));
  assert.ok(pkg.files.includes('telemetry.js'));
  assert.ok(pkg.files.includes('toolFacts.js'));
  assert.ok(pkg.files.includes('symbols.js'));
  assert.ok(pkg.files.includes('covered-stocks.json'));
  assert.ok(pkg.files.includes('copy.js'));
  assert.ok(pkg.files.includes('publishedValuation.js'));
  assert.ok(pkg.files.includes('valuation.js'));
  assert.match(readText('LICENSE'), /MIT License/);
  assert.match(readText('LICENSE'), /Louis Vieillard/);
  assert.equal(pkg.mcpName, 'fr.valeur-intrinseque/valeur-intrinseque');
  assert.equal(pkg.version, readJson('server.json').version);
  assert.equal(pkg.repository.url, 'git+https://github.com/louisvld/valeur-intrinseque-mcp.git');
  assert.equal(pkg.homepage, PUBLIC_REPO);
  assert.equal(pkg.bugs.url, 'https://github.com/louisvld/valeur-intrinseque-mcp/issues');
  assert.match(pkg.description, /intrinsic value/i);
  assert.match(pkg.description, /DCF/);
  assert.match(pkg.description, /European stocks/);
  assert.match(pkg.description, /https:\/\/mcp\.valeur-intrinseque\.fr\/mcp/);
  assert.match(pkg.description, /no API key/i);
});

test('LICENSE et .gitignore permettent un export GitHub autonome', () => {
  assert.equal(existsSync(path.join(root, 'LICENSE')), true);
  assert.equal(existsSync(path.join(root, '.gitignore')), true);
  const ignore = readText('.gitignore');
  assert.match(ignore, /^node_modules\/$/m);
  assert.match(ignore, /^\.env$/m);
});

test('server.json correspond au paquet et au schéma registre', () => {
  const pkg = readJson('package.json');
  const server = readJson('server.json');
  assert.equal(server.name, pkg.mcpName);
  assert.equal(server.version, pkg.version);
  assert.ok(server.description.length > 0 && server.description.length <= 100);
  assert.match(server.description, /DCF/);
  assert.match(server.description, /US & European stocks/);
  assert.match(server.description, /no key/i);
  assert.equal(server.repository.url, PUBLIC_REPO);
  assert.equal(server.repository.source, 'github');
  assert.equal(server.repository.subfolder, undefined);
  assert.equal(server.packages[0].identifier, pkg.name);
  assert.equal(server.packages[0].version, pkg.version);
  assert.equal(server.packages[0].transport.type, 'stdio');
  assert.equal(server.remotes[0].type, 'streamable-http');
  assert.equal(server.remotes[0].url, 'https://mcp.valeur-intrinseque.fr/mcp');
  assert.equal(server.remotes[0].headers[0].isRequired, false);
});

test('les textes publics ne citent pas Graham ni le GitLab privé', () => {
  const files = ['README.md', 'LISTING.md', 'REGISTRY_LISTINGS.md', 'server.json', 'package.json'];
  const blob = files.map((name) => readText(name)).join('\n');
  assert.equal(/graham/i.test(blob), false);
  assert.equal(/benjamin\s+graham/i.test(blob), false);
  assert.equal(blob.includes('gitlab.com/louisvld/valeur-intrinseque'), false);
  assert.equal(blob.includes('github.com/louis-vld/valeur-intrinseque'), false);
  assert.equal(/claude\/chatgpt connector|connecteur claude/i.test(blob), false);
});

test('README : endpoint distant, npx, outils et pages FR/EN', () => {
  const readme = readText('README.md');
  assert.match(readme, /https:\/\/mcp\.valeur-intrinseque\.fr\/mcp/);
  assert.match(readme, /npx(?: -y)? valeur-intrinseque-mcp/);
  assert.match(readme, /https:\/\/valeur-intrinseque\.fr\/en\/mcp/);
  assert.match(readme, /https:\/\/valeur-intrinseque\.fr\/fr\/mcp/);
  assert.match(readme, /github\.com\/louisvld\/valeur-intrinseque-mcp/);
  assert.match(readme, /10 Score VI calls per month/);
  assert.match(readme, /use valeur-intrinseque/);
  assert.match(readme, /Is LVMH undervalued\?/);
  assert.match(readme, /Compare LVMH and Hermès/);
  assert.match(readme, /top 5 European stocks/);
  for (const tool of [
    'analyze_stock',
    'get_intrinsic_value',
    'compare_stocks',
    'screen_stocks',
    'get_financial_statements',
    'get_valuation_metrics',
    'get_stock_price',
    'get_price_history',
    'get_moat_score',
    'get_management_score'
  ]) {
    assert.match(readme, new RegExp(`\`${tool}\``));
  }
});

test('instructions MCP incluent la phrase déclencheur use valeur-intrinseque', () => {
  const index = readText('index.js');
  const match = index.match(/instructions:\s*'((?:\\'|[^'])*)'/);
  assert.ok(match, 'champ instructions introuvable');
  const instructions = match[1].replace(/\\'/g, "'");
  assert.match(instructions, /use valeur-intrinseque/);
  assert.match(instructions, /10 Score VI calls per month/);
  assert.equal(/graham/i.test(instructions), false);
});

test('LISTING.md tient dans les limites des annuaires', () => {
  const listing = readText('LISTING.md');
  const tagline = listing.match(/## Tagline \(60 characters\)\n\n(.+)\n/)[1];
  const short = listing.match(/## Short description \(160 characters\)\n\n(.+)\n/)[1];
  const long = listing.match(/## Long description\n\n([\s\S]+?)\n\n## Tags/)[1].trim();
  assert.ok(tagline.length <= 60, tagline.length);
  assert.ok(short.length <= 160, short.length);
  const words = long.split(/\s+/).length;
  assert.ok(words >= 140 && words <= 170, words);
});

test('le serveur distant annonce la version du paquet sur /health', async () => {
  const pkg = readJson('package.json');
  const port = 18000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, ['index.js', '--remote'], {
    cwd: root,
    env: {
      ...process.env,
      MCP_PORT: String(port),
      VI_API_URL: 'http://127.0.0.1:9'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });

  try {
    let body = null;
    for (let i = 0; i < 50; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/health`);
        if (res.ok) {
          body = await res.json();
          break;
        }
      } catch {
        // le serveur démarre encore
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(body, `health n'a pas répondu\n${stderr}`);
    assert.equal(body.status, 'ok');
    assert.equal(body.service, 'valeur-intrinseque-mcp');
    assert.equal(body.version, pkg.version);
  } finally {
    child.kill('SIGTERM');
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        resolve();
      }, 2000);
      child.on('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
});

test('resources/list vide, 3 prompts, 10 outils avec title et annotations', async () => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['index.js'],
    cwd: root,
    env: { ...process.env, VI_API_URL: 'http://127.0.0.1:9' },
    stderr: 'pipe'
  });
  const client = new Client({ name: 'valeur-intrinseque-test', version: '1.0.0' });
  await client.connect(transport);
  try {
    const resources = await client.listResources();
    const prompts = await client.listPrompts();
    const tools = await client.listTools();
    assert.deepEqual(resources.resources, []);
    assert.deepEqual(
      prompts.prompts.map((prompt) => prompt.name).sort(),
      ['analyze_a_stock', 'compare_two_stocks', 'filter_undervalued_stocks']
    );
    assert.equal(prompts.prompts.length, 3);
    assert.deepEqual(
      tools.tools.map((tool) => tool.name).sort(),
      [
        'analyze_stock',
        'compare_stocks',
        'get_financial_statements',
        'get_intrinsic_value',
        'get_management_score',
        'get_moat_score',
        'get_price_history',
        'get_stock_price',
        'get_valuation_metrics',
        'screen_stocks'
      ]
    );
    for (const tool of tools.tools) {
      assert.ok(tool.title && String(tool.title).trim().length > 0, `${tool.name} sans title`);
      assert.equal(tool.annotations?.readOnlyHint, true, `${tool.name} readOnlyHint`);
      assert.equal(tool.annotations?.destructiveHint, false, `${tool.name} destructiveHint`);
      assert.equal(tool.annotations?.openWorldHint, true, `${tool.name} openWorldHint`);
    }
    const publicTexts = [
      ...tools.tools.map((tool) => [tool.title, tool.description].join('\n')),
      ...prompts.prompts.map((prompt) => [prompt.title, prompt.description].join('\n'))
    ].join('\n');
    assert.equal(/graham/i.test(publicTexts), false);

    const bad = await client.callTool({ name: 'get_stock_price', arguments: { symbol: 'coffee maker' } });
    assert.equal(bad.isError, true);
    const errText = bad.content.map((part) => part.text || '').join('\n');
    assert.ok(errText.length > 20);
    assert.notEqual(errText.trim(), 'tool_error');
    assert.equal(/^\s*tool_error\s*$/i.test(errText), false);
    assert.match(errText, /AAPL/);
    assert.match(errText, /MC\.PA/);
  } finally {
    await client.close();
  }
});
