// Fixture for a TypeScript project's Vitest setup: two projects, the forks pool with
// isolation, no file parallelism, and TypeScript compiled by a Vite plugin that calls
// ts.transpileModule instead of Vite's built-in transform.
import ts from 'typescript';
import { defineConfig } from 'vitest/config';

const SOURCE_MAP_COMMENT = /\n\/\/# sourceMappingURL=.*$/;

// Source coverage thresholds as JSON, such as {"branches":100}, for the tests that check
// route policies and source thresholds fail independently.
const thresholds = process.env.FIXTURE_THRESHOLDS;

function transpileTypeScript() {
  return {
    name: 'transpile-typescript',
    enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('.ts')) {
        return null;
      }
      const { outputText, sourceMapText } = ts.transpileModule(code, {
        fileName: id,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          sourceMap: true,
          inlineSources: true,
        },
      });
      return { code: outputText.replace(SOURCE_MAP_COMMENT, ''), map: JSON.parse(sourceMapText) };
    },
  };
}

export default defineConfig({
  plugins: [transpileTypeScript()],
  oxc: false,
  test: {
    pool: 'forks',
    isolate: true,
    fileParallelism: false,
    coverage: {
      provider: 'custom',
      customProviderModule: 'routecov/vitest/v8',
      include: ['src/**'],
      reporter: ['json'],
      reportsDirectory: process.env.FIXTURE_REPORTS_DIR ?? './coverage',
      ...(thresholds === undefined ? {} : { thresholds: JSON.parse(thresholds) }),
    },
    projects: [
      { extends: true, test: { name: 'unit', include: ['test/unit/**/*.test.ts'] } },
      { extends: true, test: { name: 'integration', include: ['test/integration/**/*.test.ts'] } },
    ],
  },
});
