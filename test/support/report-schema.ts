// Validates route reports against the JSON Schema shipped in the package.
import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';

export const REPORT_SCHEMA = JSON.parse(
  readFileSync(new URL('../../schema/report.schema.json', import.meta.url), 'utf8'),
) as Record<string, unknown>;

const ajv = new Ajv2020({ strict: true, allErrors: true });
const validate = ajv.compile(REPORT_SCHEMA);

/** Throws with every schema violation when the value is not a valid route report. */
export function assertValidReport(report: unknown): void {
  if (!validate(report)) {
    throw new Error(`routecov.json does not match schema/report.schema.json: ${ajv.errorsText(validate.errors)}`);
  }
}
