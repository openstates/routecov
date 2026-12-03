// Runs the shared NestJS spike against this project's installed stack.
import 'reflect-metadata';
import { createRequire } from 'node:module';
import * as common from '@nestjs/common';
import * as constants from '@nestjs/common/constants.js';
import * as core from '@nestjs/core';
import { RoutePathFactory } from '@nestjs/core/router/route-path-factory.js';
import * as testing from '@nestjs/testing';
import express from 'express';
import { defineNestSpike } from '../nest-shared/nest-spike.mjs';

const require = createRequire(import.meta.url);
const PACKAGES = ['@nestjs/core', '@nestjs/common', '@nestjs/platform-express', 'express'];

defineNestSpike({
  label: 'NestJS 12.6 on Express 5',
  common,
  constants,
  core,
  testing,
  express,
  RoutePathFactory,
  installedVersions: () => Object.fromEntries(PACKAGES.map((name) => [name, require(`${name}/package.json`).version])),
  expectedVersions: {
    '@nestjs/core': '12.6.3',
    '@nestjs/common': '12.6.3',
    '@nestjs/platform-express': '12.6.3',
    express: '5.3.0',
  },
  routerProperty: 'router',
  filesRoute: '/v2/files/{*path}',
  // With a global prefix, Nest mounts a router at the prefix whose `*path` route answers
  // unmatched requests, and adds an all-methods route at each excluded path for method
  // misses. Requests outside the prefix fall through to Express's final handler.
  unmatchedResponses: [
    { request: 'GET /v2/nope', baseUrl: '/v2', route: '*path', status: 404 },
    { request: 'GET /nope', baseUrl: null, route: null, status: 404 },
    { request: 'POST /health', baseUrl: '', route: '/health', status: 404 },
  ],
  afterInitResponses: [{ request: 'GET /nope', baseUrl: null, route: null, status: 404 }],
  nestNotFoundRoutes: ['* /health'],
  mountedRouterRoutes: [['GET /thing/:id'], ['* *path']],
});
