/**
 * Faits d'un appel d'outil (statut HTTP amont, score, tickers),
 * isolés par requête grâce au stockage asynchrone.
 */

import { AsyncLocalStorage } from 'node:async_hooks';

const storage = new AsyncLocalStorage();

export function runWithToolFacts(fn) {
  return storage.run({ httpStatus: null }, fn);
}

export function noteHttpStatus(status) {
  const bag = storage.getStore();
  if (!bag) return;
  const code = Number(status);
  if (!Number.isInteger(code) || code < 100 || code > 599) return;
  const current = bag.httpStatus;
  if (current == null || (code >= 400 && current < 400) || (code >= 400 && current >= 400 && code > current)) {
    bag.httpStatus = code;
  }
}

export function noteScore(value) {
  const bag = storage.getStore();
  if (!bag) return;
  if (value == null || value === '') {
    bag.score = null;
    return;
  }
  const n = Number(value);
  bag.score = Number.isFinite(n) ? n : null;
}

export function noteTickers(list) {
  const bag = storage.getStore();
  if (!bag || !Array.isArray(list)) return;
  bag.tickers = list
    .slice(0, 8)
    .map((item) => String(item || '').trim().toUpperCase())
    .filter(Boolean);
}

export function currentToolFacts() {
  const bag = storage.getStore() || {};
  const facts = { httpStatus: bag.httpStatus ?? null };
  if (Object.prototype.hasOwnProperty.call(bag, 'score')) facts.score = bag.score;
  if (Array.isArray(bag.tickers)) facts.tickers = bag.tickers;
  return facts;
}
