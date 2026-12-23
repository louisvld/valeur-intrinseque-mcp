import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyMeter, invalidKeyMessage, unverifiedKeyMessage } from './meter.js';

test('une clé invalide n’ouvre pas le paywall ni l’outil', () => {
  assert.equal(classifyMeter({ allowed: false, error: 'invalid_key' }), 'invalid_key');
  assert.equal(classifyMeter({ allowed: false, error: 'unverified_key' }), 'unverified_key');
  assert.equal(classifyMeter({ allowed: true }), 'allow');
  assert.equal(classifyMeter({ allowed: true, degraded: true }), 'unavailable');
  assert.equal(classifyMeter({ allowed: false, error: 'meter_unavailable' }), 'unavailable');
  assert.equal(classifyMeter({ error: 'meter_error' }), 'unavailable');
  assert.equal(classifyMeter(null), 'unavailable');
  assert.equal(classifyMeter({ allowed: false, used: 2, limit: 2 }), 'paywall');
  const text = invalidKeyMessage();
  assert.match(text, /Invalid API key/);
  assert.match(text, /valeur-intrinseque\.fr\/en\/mcp/);
  assert.match(text, /valeur-intrinseque\.fr\/fr\/mcp/);
  assert.equal(/graham/i.test(text), false);
  process.env.VI_LANG = 'fr';
  assert.match(invalidKeyMessage(), /Clé API invalide/);
  assert.match(unverifiedKeyMessage(), /Confirmation e-mail/);
  delete process.env.VI_LANG;
});
