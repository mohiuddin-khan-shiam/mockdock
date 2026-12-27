import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { loadOpenApiSpec, startMockServer } from '../src/index.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const petstorePath = path.resolve(__dirname, '..', 'examples', 'petstore.openapi.json');

describe('mock HTTP server', () => {
  it('routes path params, serves mocks, records requests, and handles CORS/DELETE', async () => {
    const spec = loadOpenApiSpec(petstorePath);
    const srv = await startMockServer(spec, { port: 0, cors: true, strict: false });

    try {
      const health = await fetch(`${srv.url}/__mockdock/health`);
      assert.equal(health.status, 200);

      const pet = await fetch(`${srv.url}/pets/42`);
      assert.equal(pet.status, 200);
      assert.equal(pet.headers.get('access-control-allow-origin'), '*');
      const body = (await pet.json()) as { id: number; name: string };
      assert.equal(body.id, 42);
      assert.equal(body.name, 'Bella');

      const featured = await fetch(`${srv.url}/pets/featured`);
      assert.equal(featured.status, 200);
      assert.equal(((await featured.json()) as { name: string }).name, 'Sunny');

      const del = await fetch(`${srv.url}/pets/42`, { method: 'DELETE' });
      assert.equal(del.status, 204);

      const log = await fetch(`${srv.url}/__mockdock/requests`);
      const logJson = (await log.json()) as { count: number };
      assert.equal(logJson.count, 3);
      assert.equal(srv.getRecordedRequests().length, 3);

      const cleared = await fetch(`${srv.url}/__mockdock/requests`, { method: 'DELETE' });
      assert.equal(cleared.status, 200);
      assert.equal(srv.getRecordedRequests().length, 0);
    } finally {
      await srv.close();
    }
  });

  it('rejects invalid requests in strict mode and supports deterministic chaos injection', async () => {
    const spec = loadOpenApiSpec(petstorePath);
    const strictSrv = await startMockServer(spec, { port: 0, strict: true, cors: false });
    try {
      const bad = await fetch(`${strictSrv.url}/pets`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'X' }),
      });
      assert.equal(bad.status, 400);
      assert.equal(bad.headers.get('access-control-allow-origin'), null);
    } finally {
      await strictSrv.close();
    }

    const chaosSrv = await startMockServer(spec, {
      port: 0,
      chaosRate: 0.5,
      chaosStatus: 503,
      delayMs: 10,
      rng: () => 0.1,
    });
    try {
      const res = await fetch(`${chaosSrv.url}/pets`);
      assert.equal(res.status, 503);
      assert.equal(res.headers.get('x-mockdock-chaos'), 'true');
      assert.equal(chaosSrv.getRecordedRequests()[0].chaosInjected, true);
    } finally {
      await chaosSrv.close();
    }
  });
});
