// Validates a configuration and resolves it into the form the policies use: defaults
// applied and selectors parsed. Every problem is collected, so one failed run lists every
// invalid entry, each named by its location and selector.
import { isValidCaseName } from '../core/cases.js';
import { createOutcomeClassifier, DEFAULT_OUTCOME_CLASSES, type OutcomeOverrides } from '../core/outcomes.js';
import { AUTH_POSTURES, type AuthPosture } from '../core/route.js';
import type { RoutePredicate } from './define.js';
import { parseRoutePattern, type ConfigEntry, type Selector } from './selector.js';

export const DEFAULT_BASELINE_FILE = 'routecov.baseline.json';
export const DEFAULT_SUMMARY_LIMIT = 20;
/** The label for routes that match no label, used when labels are configured. */
export const UNLABELED = 'unlabeled';

export interface Label extends ConfigEntry {
  readonly name: string;
}

/** An exemption or a public route allowlist entry. */
export interface ReasonedEntry extends ConfigEntry {
  readonly reason: string;
}

export interface Expectation extends ConfigEntry {
  readonly outcomes: readonly string[];
  readonly cases: readonly string[];
}

export interface ResolvedConfig {
  readonly outcomes: OutcomeOverrides;
  readonly labels: readonly Label[];
  readonly exempt: readonly ReasonedEntry[];
  readonly expect: readonly Expectation[];
  readonly publicRoutes: { readonly enforce: boolean; readonly allow: readonly ReasonedEntry[] };
  /** `null` when the configuration has no `baseline` option. */
  readonly baseline: { readonly file: string; readonly failOnNewUntested: boolean } | null;
  readonly failOnUnmetExpectations: boolean;
  readonly failOnStaleConfig: boolean;
  readonly summaryLimit: number;
}

export class ConfigError extends Error {
  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    this.name = 'ConfigError';
  }
}

type Fields = Record<string, unknown>;

const TOP_LEVEL_KEYS = [
  'outcomes',
  'labels',
  'exempt',
  'expect',
  'publicRoutes',
  'baseline',
  'failOnUnmetExpectations',
  'failOnStaleConfig',
  'summaryLimit',
];
const SELECTOR_KEYS = ['route', 'app', 'auth'];
const OUTCOME_NAME_SYNTAX = /^[a-z0-9][a-z0-9-]*$/;

class Problems {
  readonly list: string[] = [];

  add(location: string | null, problem: string): void {
    this.list.push(location === null ? problem : `${location}: ${problem}`);
  }
}

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isStatus(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 100 && (value as number) <= 599;
}

function checkKeys(fields: Fields, allowed: readonly string[], location: string | null, problems: Problems): void {
  for (const key of Object.keys(fields)) {
    if (!allowed.includes(key)) {
      problems.add(location, `unknown option "${key}"`);
    }
  }
}

function readOptionFields(value: unknown, location: string, allowed: readonly string[], problems: Problems): Fields | undefined {
  if (!isFields(value)) {
    problems.add(location, 'must be an object');
    return undefined;
  }
  checkKeys(value, allowed, location, problems);
  return value;
}

function readBoolean(value: unknown, location: string, problems: Problems): boolean {
  if (value === undefined) {
    return false;
  }
  if (typeof value !== 'boolean') {
    problems.add(location, 'must be a boolean');
    return false;
  }
  return value;
}

function readEntries<T>(
  value: unknown,
  location: string,
  problems: Problems,
  readItem: (item: unknown, itemLocation: string) => T | undefined,
): T[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    problems.add(location, 'must be an array');
    return [];
  }
  return value
    .map((item, index) => readItem(item, `${location}[${index}]`))
    .filter((item): item is T => item !== undefined);
}

function describeRouteField(route: unknown): string | undefined {
  if (typeof route === 'function') {
    return 'route predicate';
  }
  return typeof route === 'string' ? `route "${route}"` : undefined;
}

// Names an entry by its location and selector, such as `exempt[0] (route "GET /health")`.
function describeEntry(location: string, fields: Fields): string {
  const parts = [
    describeRouteField(fields.route),
    typeof fields.app === 'string' ? `app "${fields.app}"` : undefined,
    typeof fields.auth === 'string' ? `auth "${fields.auth}"` : undefined,
  ].filter((part) => part !== undefined);
  return parts.length === 0 ? location : `${location} (${parts.join(', ')})`;
}

function readSelectorRoute(value: unknown, entry: string, problems: Problems): Selector['route'] | undefined {
  if (typeof value === 'function') {
    return value as RoutePredicate;
  }
  if (typeof value !== 'string') {
    problems.add(entry, 'route must be a "METHOD /template" string or a predicate function');
    return undefined;
  }
  const parsed = parseRoutePattern(value);
  if ('problem' in parsed) {
    problems.add(entry, `route ${parsed.problem}`);
    return undefined;
  }
  return parsed.pattern;
}

function readSelector(fields: Fields, entry: string, problems: Problems): Selector | undefined {
  const route = readSelectorRoute(fields.route, entry, problems);
  const { app, auth } = fields;
  const validApp = app === undefined || isNonEmptyString(app);
  const validAuth = auth === undefined || AUTH_POSTURES.includes(auth as AuthPosture);
  if (!validApp) {
    problems.add(entry, 'app must be a non-empty string');
  }
  if (!validAuth) {
    problems.add(entry, `auth must be one of ${AUTH_POSTURES.map((posture) => `"${posture}"`).join(', ')}`);
  }
  if (route === undefined || !validApp || !validAuth) {
    return undefined;
  }
  return { route, app: app as string | undefined, auth: auth as AuthPosture | undefined };
}

interface RawEntry {
  readonly fields: Fields;
  readonly entry: string;
  readonly selector: Selector | undefined;
}

function readEntry(item: unknown, location: string, extraKeys: readonly string[], problems: Problems): RawEntry | undefined {
  if (!isFields(item)) {
    problems.add(location, 'must be an object');
    return undefined;
  }
  const entry = describeEntry(location, item);
  checkKeys(item, [...SELECTOR_KEYS, ...extraKeys], entry, problems);
  return { fields: item, entry, selector: readSelector(item, entry, problems) };
}

function readLabel(item: unknown, location: string, problems: Problems): Label | undefined {
  const raw = readEntry(item, location, ['name'], problems);
  if (raw === undefined) {
    return undefined;
  }
  const { name } = raw.fields;
  if (!isNonEmptyString(name)) {
    problems.add(raw.entry, 'name must be a non-empty string');
    return undefined;
  }
  if (name === UNLABELED) {
    problems.add(raw.entry, `the label name "${UNLABELED}" is reserved for routes that match no label`);
    return undefined;
  }
  return raw.selector && { entry: raw.entry, selector: raw.selector, name };
}

function readReasonedEntry(item: unknown, location: string, problems: Problems): ReasonedEntry | undefined {
  const raw = readEntry(item, location, ['reason'], problems);
  if (raw === undefined) {
    return undefined;
  }
  const { reason } = raw.fields;
  if (!isNonEmptyString(reason)) {
    problems.add(raw.entry, 'reason must be a non-empty string');
    return undefined;
  }
  return raw.selector && { entry: raw.entry, selector: raw.selector, reason };
}

// Returns the names without duplicates, `[]` when the field is absent, or `undefined`
// after recording a problem.
function readNames(
  value: unknown,
  entry: string,
  field: string,
  problems: Problems,
  problemWith: (name: string) => string | undefined,
): string[] | undefined {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value) || !value.every((name) => typeof name === 'string')) {
    problems.add(entry, `${field} must be an array of strings`);
    return undefined;
  }
  const invalid = value.map(problemWith).filter((problem) => problem !== undefined);
  invalid.forEach((problem) => problems.add(entry, problem));
  return invalid.length === 0 ? [...new Set(value)] : undefined;
}

function readExpectation(
  item: unknown,
  location: string,
  knownOutcomes: ReadonlySet<string>,
  problems: Problems,
): Expectation | undefined {
  const raw = readEntry(item, location, ['outcomes', 'cases'], problems);
  if (raw === undefined) {
    return undefined;
  }
  const outcomes = readNames(raw.fields.outcomes, raw.entry, 'outcomes', problems, (name) =>
    knownOutcomes.has(name) ? undefined : `outcome class "${name}" is neither a default class nor defined in "outcomes"`,
  );
  const cases = readNames(raw.fields.cases, raw.entry, 'cases', problems, (name) =>
    isValidCaseName(name) ? undefined : `case name "${name}" must use lowercase letters, digits and hyphens`,
  );
  if (outcomes === undefined || cases === undefined) {
    return undefined;
  }
  if (outcomes.length === 0 && cases.length === 0) {
    problems.add(raw.entry, 'must list at least one outcome class in "outcomes" or case name in "cases"');
    return undefined;
  }
  return raw.selector && { entry: raw.entry, selector: raw.selector, outcomes, cases };
}

function isOverride(name: string, statuses: unknown, problems: Problems): statuses is readonly number[] {
  const location = `outcomes["${name}"]`;
  const validName = OUTCOME_NAME_SYNTAX.test(name);
  const validStatuses = Array.isArray(statuses) && statuses.length > 0 && statuses.every(isStatus);
  if (!validName) {
    problems.add(location, 'outcome class names use lowercase letters, digits and hyphens');
  }
  if (!validStatuses) {
    problems.add(location, 'must be a non-empty array of HTTP status codes from 100 to 599');
  }
  return validName && validStatuses;
}

function readOutcomes(value: unknown, problems: Problems): OutcomeOverrides {
  if (value === undefined) {
    return {};
  }
  if (!isFields(value)) {
    problems.add('outcomes', 'must be an object that maps outcome class names to statuses');
    return {};
  }
  const overrides: Record<string, readonly number[]> = {};
  for (const [name, statuses] of Object.entries(value)) {
    if (isOverride(name, statuses, problems)) {
      overrides[name] = statuses;
    }
  }
  try {
    createOutcomeClassifier(overrides);
  } catch (error) {
    problems.add('outcomes', (error as Error).message);
  }
  return overrides;
}

function readPublicRoutes(value: unknown, problems: Problems): ResolvedConfig['publicRoutes'] {
  const fields = value === undefined ? {} : readOptionFields(value, 'publicRoutes', ['enforce', 'allow'], problems);
  if (fields === undefined) {
    return { enforce: false, allow: [] };
  }
  return {
    enforce: readBoolean(fields.enforce, 'publicRoutes.enforce', problems),
    allow: readEntries(fields.allow, 'publicRoutes.allow', problems, (item, location) =>
      readReasonedEntry(item, location, problems),
    ),
  };
}

function readBaseline(value: unknown, problems: Problems): ResolvedConfig['baseline'] {
  if (value === undefined) {
    return null;
  }
  const fields = readOptionFields(value, 'baseline', ['file', 'failOnNewUntested'], problems);
  if (fields === undefined) {
    return null;
  }
  const file = fields.file ?? DEFAULT_BASELINE_FILE;
  if (!isNonEmptyString(file)) {
    problems.add('baseline.file', 'must be a non-empty string');
  }
  return {
    file: String(file),
    failOnNewUntested: readBoolean(fields.failOnNewUntested, 'baseline.failOnNewUntested', problems),
  };
}

function readSummaryLimit(value: unknown, problems: Problems): number {
  if (value === undefined) {
    return DEFAULT_SUMMARY_LIMIT;
  }
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    problems.add('summaryLimit', 'must be a non-negative integer');
    return DEFAULT_SUMMARY_LIMIT;
  }
  return value as number;
}

function readEntryLists(fields: Fields, outcomes: OutcomeOverrides, problems: Problems) {
  const knownOutcomes = new Set<string>([...DEFAULT_OUTCOME_CLASSES, ...Object.keys(outcomes)]);
  return {
    labels: readEntries(fields.labels, 'labels', problems, (item, location) => readLabel(item, location, problems)),
    exempt: readEntries(fields.exempt, 'exempt', problems, (item, location) =>
      readReasonedEntry(item, location, problems),
    ),
    expect: readEntries(fields.expect, 'expect', problems, (item, location) =>
      readExpectation(item, location, knownOutcomes, problems),
    ),
  };
}

/**
 * Checks a configuration and returns it with defaults applied. Throws `ConfigError` listing
 * every problem, each named by its location; `source` names the configuration, such as
 * its file name.
 */
export function resolveConfig(value: unknown, source: string): ResolvedConfig {
  if (!isFields(value)) {
    throw new ConfigError(`routecov: ${source} must export an object, such as export default defineConfig({ ... }).`);
  }
  const problems = new Problems();
  checkKeys(value, TOP_LEVEL_KEYS, null, problems);
  const outcomes = readOutcomes(value.outcomes, problems);
  const config: ResolvedConfig = {
    outcomes,
    ...readEntryLists(value, outcomes, problems),
    publicRoutes: readPublicRoutes(value.publicRoutes, problems),
    baseline: readBaseline(value.baseline, problems),
    failOnUnmetExpectations: readBoolean(value.failOnUnmetExpectations, 'failOnUnmetExpectations', problems),
    failOnStaleConfig: readBoolean(value.failOnStaleConfig, 'failOnStaleConfig', problems),
    summaryLimit: readSummaryLimit(value.summaryLimit, problems),
  };
  if (problems.list.length > 0) {
    const list = problems.list.map((problem) => `- ${problem}`).join('\n');
    throw new ConfigError(`routecov: ${source} is not a valid configuration:\n${list}`);
  }
  return config;
}

/** The configuration used when the project has no `routecov.config.*` file: report only. */
export function defaultConfig(): ResolvedConfig {
  return resolveConfig({}, 'the default configuration');
}
