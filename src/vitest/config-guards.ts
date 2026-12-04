// Vitest checks some configurations only when `coverage.provider` names a built-in
// provider, so a custom provider bypasses them. routecov repeats them here.
import type { Vitest } from 'vitest/node';

export type BaseName = 'v8' | 'istanbul';

// Vitest loads a custom provider module inside the browser for browser-mode projects,
// where routecov cannot record requests. This also covers Vitest's own guard against
// V8 coverage in browser mode.
function assertNoBrowserMode(vitest: Vitest): void {
  const browserProject = vitest.projects.find((project) => project.config.browser.enabled);
  if (browserProject === undefined) {
    return;
  }
  const name = browserProject.name === '' ? 'the root project' : `project "${browserProject.name}"`;
  throw new Error(
    `routecov: ${name} uses Vitest browser mode, which routecov does not support because it ` +
      'records requests in Node.js test workers. Run browser-mode projects in a separate Vitest run.',
  );
}

function assertIstanbulModuleRunner(vitest: Vitest): void {
  const configs = [vitest.config, ...vitest.projects.map((project) => project.config)];
  if (configs.every((config) => config.experimental.viteModuleRunner !== false)) {
    return;
  }
  throw new Error(
    'routecov: the Istanbul coverage provider is not compatible with "experimental.viteModuleRunner: false". ' +
      'Enable "viteModuleRunner" or use routecov/vitest/v8.',
  );
}

export function assertSupportedConfig(vitest: Vitest, baseName: BaseName): void {
  assertNoBrowserMode(vitest);
  if (baseName === 'istanbul') {
    assertIstanbulModuleRunner(vitest);
  }
}
