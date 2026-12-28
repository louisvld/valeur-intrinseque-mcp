import test from 'node:test';
import assert from 'node:assert/strict';
import { alignInterpretation, interpretPublishedScore } from './interpretation.js';

test('NVDA : le verdict MCP suit la marge négative même si l’API est ancienne', () => {
  const text = alignInterpretation(
    94,
    -50.7,
    'Entreprise solide côté qualité et prix — à étudier en détail.',
    'fr'
  );
  assert.match(text, /au-dessus de la valeur intrinsèque/);
  assert.equal(/qualité et prix|solide côté qualité et prix/i.test(text), false);
});

test('score élevé et marge positive : cours sous la valeur', () => {
  const text = interpretPublishedScore(88, { marginOfSafety: 22, lang: 'fr' });
  assert.match(text, /cours sous la valeur intrinsèque/);
});
