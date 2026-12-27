import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import {
  buildMockResponse,
  compileRoutes,
  generateMockFromSchema,
  loadOpenApiSpec,
  matchRoute,
  validateOpenApiSpec,
} from '../src/index.ts';
import type { OpenApiSpec } from '../src/index.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const petstorePath = path.resolve(__dirname, '..', 'examples', 'petstore.openapi.json');

describe('spec loader, router, and mock generator', () => {
  it('validates the example petstore OpenAPI 3.1 spec with zero errors', () => {
    const spec = loadOpenApiSpec(petstorePath);
    const issues = validateOpenApiSpec(spec);
    assert.deepEqual(
      issues.filter((i) => i.severity === 'error'),
      [],
    );
  });

  it('reports structural spec errors and unresolved refs', () => {
    const bad: OpenApiSpec = {
      openapi: '2.0',
      info: { title: '', version: '' },
      paths: {
        'missing-slash/{id}': {
          get: {
            parameters: [{ name: 'id', in: 'path', required: false }],
            responses: {
              '200': {
                description: 'broken',
                content: {
                  'application/json': {
                    schema: { $ref: '#/components/schemas/Ghost' },
                  },
                },
              },
            },
          },
        },
      },
    };
    const codes = new Set(validateOpenApiSpec(bad).map((i) => i.code));
    assert.ok(codes.has('UNSUPPORTED_VERSION'));
    assert.ok(codes.has('MISSING_TITLE'));
    assert.ok(codes.has('INVALID_PATH_KEY'));
    assert.ok(codes.has('PATH_PARAM_NOT_REQUIRED'));
    assert.ok(codes.has('UNRESOLVED_REF'));
  });

  it('matches static routes before parameterized templates', () => {
    const spec = loadOpenApiSpec(petstorePath);
    const routes = compileRoutes(spec);

    const featured = matchRoute(routes, 'GET', '/pets/featured');
    assert.equal(featured?.route.operation.operationId, 'getFeaturedPet');

    const byId = matchRoute(routes, 'GET', '/pets/123');
    assert.equal(byId?.route.operation.operationId, 'getPetById');
    assert.deepEqual(byId?.params, { id: '123' });
  });

  it('generates deterministic mocks from example, examples, and schemas', () => {
    const spec = loadOpenApiSpec(petstorePath);
    const routes = compileRoutes(spec);

    const listOp = matchRoute(routes, 'GET', '/pets')!.route.operation;
    const listMock = buildMockResponse(listOp, spec);
    assert.equal(listMock.status, 200);
    assert.ok(Array.isArray(listMock.body));
    assert.equal((listMock.body as Array<{ name: string }>)[0].name, 'Milo');

    const featOp = matchRoute(routes, 'GET', '/pets/featured')!.route.operation;
    const featMock = buildMockResponse(featOp, spec);
    assert.equal((featMock.body as { name: string }).name, 'Sunny');

    const byIdOp = matchRoute(routes, 'GET', '/pets/77')!.route.operation;
    const byIdMock = buildMockResponse(byIdOp, spec, { id: '77' });
    assert.equal((byIdMock.body as { id: number }).id, 77);

    const formatted = generateMockFromSchema(
      {
        type: 'object',
        properties: {
          email: { type: 'string', format: 'email' },
          createdAt: { type: 'string', format: 'date-time' },
          status: { type: 'string', enum: ['open', 'closed'] },
        },
      },
      spec,
    ) as Record<string, unknown>;
    assert.equal(formatted.email, 'user@example.com');
    assert.equal(formatted.status, 'open');
  });
});
