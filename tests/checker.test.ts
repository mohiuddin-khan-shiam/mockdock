import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { checkTrafficAgainstSpec, loadOpenApiSpec } from '../src/index.ts';
import type { TrafficExchange } from '../src/index.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const petstorePath = path.resolve(__dirname, '..', 'examples', 'petstore.openapi.json');
const trafficPath = path.resolve(__dirname, '..', 'examples', 'traffic.json');

describe('checkTrafficAgainstSpec', () => {
  it('passes all valid example traffic exchanges', () => {
    const spec = loadOpenApiSpec(petstorePath);
    const traffic = JSON.parse(fs.readFileSync(trafficPath, 'utf8')) as TrafficExchange[];
    const report = checkTrafficAgainstSpec(spec, traffic);
    assert.equal(report.total, 3);
    assert.equal(report.passed, 3);
    assert.equal(report.failed, 0);
  });

  it('catches missing header, invalid body, bad path param pattern, and undocumented status', () => {
    const spec = loadOpenApiSpec(petstorePath);
    const badTraffic: TrafficExchange[] = [
      {
        request: { method: 'POST', path: '/pets', body: { name: 'X', species: 'dragon' } },
        response: { status: 201, body: { id: 1, name: 'X', species: 'dragon' } },
      },
      {
        request: { method: 'GET', path: '/pets/not-a-number' },
        response: { status: 500, body: { error: 'boom' } },
      },
      {
        request: { method: 'GET', path: '/unknown' },
        response: { status: 200, body: {} },
      },
    ];
    const report = checkTrafficAgainstSpec(spec, badTraffic);
    assert.equal(report.failed, 3);
    assert.ok(report.results[0].issues.some((i) => i.code === 'MISSING_PARAMETER'));
    assert.ok(report.results[0].issues.some((i) => i.code === 'ENUM_MISMATCH'));
    assert.ok(report.results[1].issues.some((i) => i.code === 'PATTERN_MISMATCH'));
    assert.ok(report.results[1].issues.some((i) => i.code === 'UNDOCUMENTED_STATUS'));
    assert.ok(report.results[2].issues.some((i) => i.code === 'UNKNOWN_ROUTE'));
  });
});
