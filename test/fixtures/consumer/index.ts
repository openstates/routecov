// Imports every routecov entry point so each consumer tsconfig checks that its
// declarations resolve and type-check.
import * as root from 'routecov';
import * as hapi from 'routecov/hapi';
import * as nestjs from 'routecov/nestjs';
import * as vitestIstanbul from 'routecov/vitest/istanbul';
import * as vitestV8 from 'routecov/vitest/v8';

export const entryPoints = [root, hapi, nestjs, vitestIstanbul, vitestV8];

export const otherTenantHeaders: Record<string, string> = { ...root.caseHeader('other-tenant') };
