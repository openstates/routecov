import { afterEach, describe, expect, it } from 'vitest';
import { caseHeader as caseHeaderFromPackage } from '../../src/index.js';
import { caseHeader, parseCaseHeader } from '../../src/core/cases.js';
import { installRecorder, RECORDER_KEY } from '../../src/core/recorder.js';

afterEach(() => {
  Reflect.deleteProperty(globalThis, RECORDER_KEY);
});

describe('parseCaseHeader', () => {
  it('reads one case', () => {
    expect(parseCaseHeader('other-tenant')).toEqual({ cases: ['other-tenant'], invalid: [] });
  });

  it('reads several comma-separated cases, trimmed, sorted and without duplicates', () => {
    expect(parseCaseHeader(' other-tenant, expired-token ,other-tenant,,')).toEqual({
      cases: ['expired-token', 'other-tenant'],
      invalid: [],
    });
  });

  it('reads a repeated header passed as an array', () => {
    expect(parseCaseHeader(['other-tenant', 'expired-token'])).toEqual({
      cases: ['expired-token', 'other-tenant'],
      invalid: [],
    });
  });

  it('returns no cases when the header is absent', () => {
    expect(parseCaseHeader(undefined)).toEqual({ cases: [], invalid: [] });
  });

  it('separates names that are not lowercase letters, digits and hyphens', () => {
    expect(parseCaseHeader('Other Tenant,other-tenant,-leading,tier_0')).toEqual({
      cases: ['other-tenant'],
      invalid: ['Other Tenant', '-leading', 'tier_0'],
    });
  });
});

describe('invalid case names', () => {
  it('are recorded as request errors naming the case and the route', () => {
    const recorder = installRecorder();

    recorder.recordResponse({
      route: { app: 'nest', method: 'GET', template: '/v2/users/:id' },
      status: 404,
      caseHeader: 'Other Tenant',
    });
    const drained = recorder.drain();

    expect(drained.errors).toEqual([
      {
        app: 'nest',
        message:
          'Invalid case name "Other Tenant" in the x-routecov-case header of a request to GET /v2/users/:id ' +
          'in application "nest". Case names use lowercase letters, digits and hyphens.',
      },
    ]);
    expect(drained.requests).toEqual([
      { app: 'nest', method: 'GET', template: '/v2/users/:id', status: 404, cases: [], count: 1 },
    ]);
  });
});

describe('caseHeader', () => {
  it('returns the header for one case', () => {
    expect(caseHeader('other-tenant')).toEqual({ 'x-routecov-case': 'other-tenant' });
  });

  it('joins several cases with commas', () => {
    expect(caseHeader('other-tenant', 'expired-token')).toEqual({ 'x-routecov-case': 'other-tenant,expired-token' });
  });

  it('round-trips through the header parser', () => {
    const headers = { ...caseHeader('other-tenant', 'expired-token') };

    expect(parseCaseHeader(headers['x-routecov-case']).cases).toEqual(['expired-token', 'other-tenant']);
  });

  it('rejects a missing or invalid case name', () => {
    expect(() => caseHeader()).toThrow('caseHeader() needs at least one case name.');
    expect(() => caseHeader('Other Tenant')).toThrow(
      'Invalid case name "Other Tenant": use lowercase letters, digits and hyphens.',
    );
  });

  it('is exported from the package root', () => {
    expect(caseHeaderFromPackage).toBe(caseHeader);
  });
});
