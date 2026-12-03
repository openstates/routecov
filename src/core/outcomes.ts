// Maps response statuses to outcome classes. The raw status is always kept next to its
// class, so a custom mapping never hides what the client received.

export type OutcomeOverrides = Readonly<Record<string, readonly number[]>>;

export interface ClassifiedStatus {
  readonly status: number;
  readonly outcome: string;
}

export const DEFAULT_OUTCOME_CLASSES = [
  'success',
  'redirect',
  'validation',
  'unauthenticated',
  'forbidden',
  'not-found',
  'server-error',
  'other',
] as const;

const DEFAULT_EXACT_STATUSES: ReadonlyMap<number, string> = new Map([
  [400, 'validation'],
  [401, 'unauthenticated'],
  [403, 'forbidden'],
  [404, 'not-found'],
  [422, 'validation'],
]);

const DEFAULT_STATUS_RANGES = [
  { from: 200, to: 299, outcome: 'success' },
  { from: 300, to: 399, outcome: 'redirect' },
  { from: 500, to: 599, outcome: 'server-error' },
] as const;

function defaultOutcome(status: number): string {
  const exact = DEFAULT_EXACT_STATUSES.get(status);
  if (exact !== undefined) {
    return exact;
  }
  const range = DEFAULT_STATUS_RANGES.find(({ from, to }) => status >= from && status <= to);
  return range?.outcome ?? 'other';
}

function overrideClassByStatus(overrides: OutcomeOverrides): Map<number, string> {
  const classByStatus = new Map<number, string>();
  for (const [outcome, statuses] of Object.entries(overrides)) {
    for (const status of statuses) {
      const assigned = classByStatus.get(status);
      if (assigned !== undefined && assigned !== outcome) {
        throw new Error(`Status ${status} is mapped to two outcome classes: "${assigned}" and "${outcome}".`);
      }
      classByStatus.set(status, outcome);
    }
  }
  return classByStatus;
}

/**
 * Returns a classifier that applies the overrides first and the default mapping to every
 * other status. Overrides map class names to statuses, so they can add classes such as
 * `conflict` or move a status to another default class.
 */
export function createOutcomeClassifier(overrides: OutcomeOverrides = {}): (status: number) => ClassifiedStatus {
  const classByStatus = overrideClassByStatus(overrides);
  return (status) => ({ status, outcome: classByStatus.get(status) ?? defaultOutcome(status) });
}
