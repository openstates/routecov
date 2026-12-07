// Checks that docs/reports.md describes every property in the report's JSON Schema, named
// by its dotted path such as `routes[].statuses[].outcome`.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { REPORT_SCHEMA } from '../support/report-schema.js';

interface SchemaNode {
  readonly $ref?: string;
  readonly properties?: Record<string, SchemaNode>;
  readonly items?: SchemaNode;
  readonly oneOf?: readonly SchemaNode[];
  readonly anyOf?: readonly SchemaNode[];
}

const DEFINITIONS = (REPORT_SCHEMA.$defs ?? {}) as Record<string, SchemaNode>;

function resolve(node: SchemaNode): SchemaNode {
  if (node.$ref === undefined) {
    return node;
  }
  const definition = DEFINITIONS[node.$ref.replace('#/$defs/', '')];
  if (definition === undefined) {
    throw new Error(`Unresolved schema reference ${node.$ref}`);
  }
  return resolve(definition);
}

function propertyPaths(node: SchemaNode, prefix: string): string[] {
  const resolved = resolve(node);
  const alternatives = [...(resolved.oneOf ?? []), ...(resolved.anyOf ?? [])];
  return [
    ...alternatives.flatMap((alternative) => propertyPaths(alternative, prefix)),
    ...(resolved.items === undefined ? [] : propertyPaths(resolved.items, `${prefix}[]`)),
    ...Object.entries(resolved.properties ?? {}).flatMap(([name, child]) => {
      const path = prefix === '' ? name : `${prefix}.${name}`;
      return [path, ...propertyPaths(child, path)];
    }),
  ];
}

describe('docs/reports.md', () => {
  const doc = readFileSync(new URL('../../docs/reports.md', import.meta.url), 'utf8');
  const paths = [...new Set(propertyPaths(REPORT_SCHEMA as SchemaNode, ''))];

  it('finds the nested properties of the schema', () => {
    expect(paths).toContain('routes[].statuses[].outcome');
    expect(paths).toContain('policies.baseline.removable[].reason');
    expect(paths).toContain('applications[].labels[].routes.exempt');
  });

  it.each(paths)('describes %s', (path) => {
    expect(doc).toContain(`| \`${path}\` |`);
  });
});
