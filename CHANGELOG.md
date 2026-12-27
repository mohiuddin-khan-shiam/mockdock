# Changelog

All notable changes to `mockdock` will be documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0] - 2026-12-27

### Added
- Native Node.js 24 type-stripping OpenAPI 3.0 / 3.1 subset validator (`src/spec.ts`, `src/schema.ts`) with zero runtime dependencies.
- Local `#/...` `$ref` resolver (no external fetching / SSRF safe).
- Deterministic mock response generator (`src/mock.ts`) honoring `example`, `examples`, `default`, `enum`, formats, and path-param echoing.
- Recorded traffic contract checker (`src/checker.ts`) checking routes, required query/header/path params, request bodies, status codes, and response bodies.
- Local HTTP mock/replay server (`src/server.ts`) with stateful request recording (`/__mockdock/requests`), health endpoint (`/__mockdock/health`), chaos fault/latency injection, CORS toggle, strict mode, and graceful shutdown.
- CLI (`bin/mockdock.ts`): `validate`, `routes`, `check`, and `serve` with `--json` output.
- Example Petstore Mini OpenAPI 3.1 spec and conforming traffic fixture under `examples/`.
- Built-in `node:test` TypeScript test suite (`tests/*.test.ts`).
