// The fixture runs once per supported Hapi version. FIXTURE_HAPI names the installed
// package alias to use: hapi20 (20.2.2, the oldest supported major) or hapi21 (the latest 21).
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export const Hapi = require(process.env.FIXTURE_HAPI ?? 'hapi21');
