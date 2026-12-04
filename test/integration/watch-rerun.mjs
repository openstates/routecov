// Runs the vitest-app fixture in watch mode through Vitest's programmatic API, reruns one
// test file as Vitest does after the file changes, and prints the route report written
// after each run. Started with the fixture directory as the working directory.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createVitest } from 'vitest/node';

const reportsDirectory = process.env.FIXTURE_REPORTS_DIR;
const rerunFile = path.resolve('test/integration/users.test.js');

function readRouteReport() {
  return JSON.parse(readFileSync(path.join(reportsDirectory, 'routecov.json'), 'utf8'));
}

const vitest = await createVitest({ watch: true, coverage: { enabled: true } });
try {
  await vitest.start();
  const first = readRouteReport();
  await vitest.rerunTestSpecifications(vitest.getModuleSpecifications(rerunFile));
  const second = readRouteReport();
  console.log(`ROUTECOV_RESULT ${JSON.stringify({ first, second })}`);
} finally {
  await vitest.close();
}
