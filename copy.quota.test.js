import test from 'node:test';
import assert from 'node:assert/strict';
import { t, langStore } from './copy.js';

function withLang(lang, fn) {
  return langStore.run(lang, fn);
}

test('message de quota EN : clé gratuite, pas de paiement, lien /en/', () => {
  withLang('en', () => {
    const blob = [t('paywallTitle'), t('paywallBody', { limit: 2 }), t('paywallPitch'), t('paywallFreeKey'), t('paywallMore', { url: 'https://valeur-intrinseque.fr/en/mcp-pro' }), t('x402Error', { limit: 2 })].join('\n');
    assert.match(blob, /free API key/i);
    assert.match(blob, /10 Score VI analyses per month/);
    assert.match(blob, /https:\/\/valeur-intrinseque\.fr\/en\/mcp-pro/);
    assert.equal(blob.includes('/fr/mcp-pro'), false);
    assert.equal(/pay for|payable|pay to continue|USDC/i.test(blob), false);
    assert.equal(/graham/i.test(blob), false);
  });
});

test('message de quota FR : lien /fr/ uniquement', () => {
  withLang('fr', () => {
    const blob = [t('paywallPitch'), t('paywallFreeKey'), t('paywallMore', { url: 'https://valeur-intrinseque.fr/fr/mcp-pro' }), t('x402Error', { limit: 2 })].join('\n');
    assert.match(blob, /clé API gratuite/i);
    assert.match(blob, /10 analyses Score VI par mois/);
    assert.match(blob, /https:\/\/valeur-intrinseque\.fr\/fr\/mcp-pro/);
    assert.equal(blob.includes('/en/mcp-pro'), false);
    assert.equal(/payable par une IA|paiement pour continuer/i.test(blob), false);
  });
});
