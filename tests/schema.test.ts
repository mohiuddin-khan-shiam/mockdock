import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validateValueAgainstSchema } from '../src/index.ts';
import type { OpenApiSpec } from '../src/index.ts';

const spec: OpenApiSpec = {
  openapi: '3.1.0',
  info: { title: 'Schema Test', version: '1.0.0' },
  paths: {},
  components: {
    schemas: {
      Tag: { type: 'string', pattern: '^[a-z0-9-]+$' },
    },
  },
};

describe('validateValueAgainstSchema', () => {
  it('validates required, enum, min/max, pattern, and nested objects/arrays', () => {
    const schema = {
      type: 'object',
      required: ['name', 'role', 'score', 'tags'],
      additionalProperties: false,
      properties: {
        name: { type: 'string', minLength: 2, maxLength: 10 },
        role: { type: 'string', enum: ['admin', 'user'] },
        score: { type: 'number', minimum: 0, maximum: 100 },
        tags: { type: 'array', minItems: 1, items: { $ref: '#/components/schemas/Tag' } },
      },
    };

    const ok = validateValueAgainstSchema(
      { name: 'Ada', role: 'admin', score: 98.5, tags: ['core-team'] },
      schema,
      spec,
    );
    assert.equal(ok.length, 0);

    const bad = validateValueAgainstSchema(
      { name: 'A', role: 'guest', score: 150, tags: ['BAD TAG!'], extra: true },
      schema,
      spec,
    );
    const codes = new Set(bad.map((i) => i.code));
    assert.ok(codes.has('MIN_LENGTH'));
    assert.ok(codes.has('ENUM_MISMATCH'));
    assert.ok(codes.has('MAXIMUM'));
    assert.ok(codes.has('PATTERN_MISMATCH'));
    assert.ok(codes.has('ADDITIONAL_PROPERTY'));
  });

  it('supports OpenAPI 3.0 nullable and OpenAPI 3.1 type arrays', () => {
    assert.equal(
      validateValueAgainstSchema(null, { type: 'string', nullable: true }, spec).length,
      0,
    );
    assert.equal(
      validateValueAgainstSchema(null, { type: ['integer', 'null'] }, spec).length,
      0,
    );
    assert.equal(
      validateValueAgainstSchema('nope', { type: ['integer', 'null'] }, spec)[0].code,
      'TYPE_MISMATCH',
    );
  });

  it('handles unresolved refs and combinators cleanly', () => {
    const missing = validateValueAgainstSchema(1, { $ref: '#/components/schemas/Missing' }, spec);
    assert.equal(missing[0].code, 'UNRESOLVED_REF');

    const oneOf = {
      oneOf: [{ type: 'string' }, { type: 'integer' }],
    };
    assert.equal(validateValueAgainstSchema('hi', oneOf, spec).length, 0);
    assert.equal(validateValueAgainstSchema(42, oneOf, spec).length, 0);
    assert.equal(validateValueAgainstSchema(true, oneOf, spec)[0].code, 'ONE_OF_MISMATCH');
  });
});
