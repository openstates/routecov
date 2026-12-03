// Declared test cases travel in a request header, so they survive `server.inject`, real
// sockets and proxies that forward headers (design D6).

export const CASE_HEADER = 'x-routecov-case';

const CASE_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

export interface ParsedCases {
  /** Valid case names, sorted and without duplicates. */
  readonly cases: readonly string[];
  /** Names that do not match the case name pattern, in the order they appeared. */
  readonly invalid: readonly string[];
}

export function isValidCaseName(name: string): boolean {
  return CASE_NAME_PATTERN.test(name);
}

/**
 * Parses the comma-separated case header. Frameworks pass a repeated header either joined
 * into one string or as an array, so both forms are accepted.
 */
export function parseCaseHeader(value: string | readonly string[] | undefined): ParsedCases {
  if (value === undefined) {
    return { cases: [], invalid: [] };
  }
  const names = (typeof value === 'string' ? value : value.join(','))
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name.length > 0);
  const cases = [...new Set(names.filter(isValidCaseName))].sort();
  const invalid = [...new Set(names.filter((name) => !isValidCaseName(name)))];
  return { cases, invalid };
}

export interface CaseHeaders {
  readonly 'x-routecov-case': string;
}

/**
 * Returns the header that declares the given test cases, for spreading into a request's
 * headers: `fetch(url, { headers: { ...caseHeader('other-tenant') } })`.
 */
export function caseHeader(...names: string[]): CaseHeaders {
  if (names.length === 0) {
    throw new TypeError('caseHeader() needs at least one case name.');
  }
  const invalid = names.filter((name) => !isValidCaseName(name));
  if (invalid.length > 0) {
    const quoted = invalid.map((name) => `"${name}"`).join(', ');
    throw new TypeError(`Invalid case name ${quoted}: use lowercase letters, digits and hyphens.`);
  }
  return { 'x-routecov-case': names.join(',') };
}
