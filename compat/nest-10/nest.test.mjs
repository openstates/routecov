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
  label: 'NestJS 10.2 on platform-express 9.4 and Express 4',
  common,
  constants,
  core,
  testing,
  express,
  RoutePathFactory,
  installedVersions: () => Object.fromEntries(PACKAGES.map((name) => [name, require(`${name}/package.json`).version])),
  expectedVersions: {
    '@nestjs/core': '10.2.10',
    '@nestjs/common': '10.2.7',
    '@nestjs/platform-express': '9.4.3',
    express: '4.18.2',
  },
  routerProperty: '_router',
  filesRoute: '/v2/files/*',
  // Nest's not-found handler is plain middleware, so unmatched requests have no route.
  unmatchedResponses: [
    { request: 'GET /v2/nope', baseUrl: '', route: null, status: 404 },
    { request: 'GET /nope', baseUrl: '', route: null, status: 404 },
    { request: 'POST /health', baseUrl: '', route: null, status: 404 },
  ],
  afterInitResponses: [],
  nestNotFoundRoutes: [],
  mountedRouterRoutes: [['GET /thing/:id']],
});
