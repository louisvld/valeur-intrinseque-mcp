import test from 'node:test';
import assert from 'node:assert/strict';
import { runWithToolFacts, noteHttpStatus, noteScore, noteTickers, currentToolFacts } from './toolFacts.js';

test('les faits restent dans l’appel en cours', async () => {
  await runWithToolFacts(async () => {
    noteHttpStatus(200);
    noteHttpStatus(404);
    noteScore(null);
    noteTickers(['aapl', ' msft ']);
    const facts = currentToolFacts();
    assert.equal(facts.httpStatus, 404);
    assert.equal(facts.score, null);
    assert.deepEqual(facts.tickers, ['AAPL', 'MSFT']);
  });
  assert.deepEqual(currentToolFacts(), { httpStatus: null });
});

test('un succès ne masque pas une erreur, un 200 isolé reste 200', async () => {
  await runWithToolFacts(async () => {
    noteHttpStatus(200);
    noteHttpStatus(200);
    noteScore(47.2);
    assert.equal(currentToolFacts().httpStatus, 200);
    assert.equal(currentToolFacts().score, 47.2);
  });
});
