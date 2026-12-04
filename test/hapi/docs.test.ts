import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function readRepoFile(relativePath: string): string {
  return readFileSync(new URL(`../../${relativePath}`, import.meta.url), 'utf8');
}

describe('Hapi adapter docs', () => {
  it('show the hapi-app fixture test setup as the attach example', () => {
    const docs = readRepoFile('docs/adapters/hapi.md');
    const fixtureSetup = readRepoFile('test/fixtures/hapi-app/test/support/server.js');

    expect(docs).toContain(`\`\`\`js\n${fixtureSetup}\`\`\``);
  });
});
