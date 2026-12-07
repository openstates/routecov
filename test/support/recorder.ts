// A route recorder installed for each test, as a routecov coverage run would install it
// in the worker, and removed afterwards.
import { afterEach, beforeEach } from 'vitest';
import { installRecorder, RECORDER_KEY, type Recorder } from '../../src/core/recorder.js';

/** Installs a recorder before each test and removes it afterwards. */
export function useRecorder(): () => Recorder {
  let recorder: Recorder | undefined;
  beforeEach(() => {
    recorder = installRecorder();
  });
  afterEach(() => {
    recorder = undefined;
    Reflect.deleteProperty(globalThis, RECORDER_KEY);
  });
  return () => {
    if (recorder === undefined) {
      throw new Error('The recorder is only available inside a test.');
    }
    return recorder;
  };
}
