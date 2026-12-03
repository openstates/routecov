// Stands in for a routecov adapter: writes to the process-global recorder that the
// coverage provider module creates in the worker. Lives outside src/ so it is not part of
// the source coverage being compared.
import { threadId } from 'node:worker_threads';

const RECORDER = Symbol.for('routecov.recorder');

export function recordHit(route) {
  const recorder = globalThis[RECORDER];
  if (recorder === undefined) {
    return false;
  }
  recorder.hits.push({ route, pid: process.pid, threadId });
  return true;
}
