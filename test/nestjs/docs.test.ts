import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function readRepoFile(relativePath: string): string {
  return readFileSync(new URL(`../../${relativePath}`, import.meta.url), 'utf8');
}

describe('NestJS adapter docs', () => {
  it('show the nest-app fixture test setup as the attach example', () => {
    const docs = readRepoFile('docs/adapters/nestjs.md');
    const fixtureSetup = readRepoFile('test/fixtures/nest-app/test/support/app.ts');

    expect(docs).toContain(`\`\`\`ts\n${fixtureSetup}\`\`\``);
  });
});
