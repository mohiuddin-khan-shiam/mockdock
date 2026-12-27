/**
 * Deterministic mock response generator from OpenAPI example/examples and schemas.
 */

import { derefSchema } from './schema.ts';
import { resolveResponse } from './spec.ts';
import type { MediaTypeObject, OpenApiSpec, OperationObject, SchemaObject } from './types.ts';

/**
 * Generate a deterministic mock value for a JSON Schema / OpenAPI Schema object.
 */
export function generateMockFromSchema(
  rawSchema: SchemaObject | undefined,
  spec: OpenApiSpec,
  depth = 0,
): unknown {
  if (!rawSchema || depth > 8) return null;
  const schema = derefSchema(spec, rawSchema);

  if (Object.hasOwn(schema, 'example')) return schema.example;
  if (Object.hasOwn(schema, 'const')) return schema.const;
  if (Object.hasOwn(schema, 'default')) return schema.default;
  if (schema.enum && schema.enum.length > 0) return schema.enum[0];

  if (schema.allOf && schema.allOf.length > 0) {
    const merged: Record<string, unknown> = {};
    for (const part of schema.allOf) {
      const sample = generateMockFromSchema(part, spec, depth + 1);
      if (sample && typeof sample === 'object' && !Array.isArray(sample)) {
        Object.assign(merged, sample);
      }
    }
    return merged;
  }

  if (schema.oneOf && schema.oneOf.length > 0) {
    return generateMockFromSchema(schema.oneOf[0], spec, depth + 1);
  }
  if (schema.anyOf && schema.anyOf.length > 0) {
    return generateMockFromSchema(schema.anyOf[0], spec, depth + 1);
  }

  const declaredType = Array.isArray(schema.type)
    ? schema.type.find((t) => t !== 'null') ?? schema.type[0]
    : schema.type;

  switch (declaredType) {
    case 'object': {
      const obj: Record<string, unknown> = {};
      const props = schema.properties ?? {};
      for (const [key, propSchema] of Object.entries(props)) {
        obj[key] = generateMockFromSchema(propSchema, spec, depth + 1);
      }
      return obj;
    }
    case 'array': {
      const count = Math.max(1, Math.min(schema.minItems ?? 1, schema.maxItems ?? 3));
      const itemSchema = schema.items;
      return Array.from({ length: count }, () =>
        generateMockFromSchema(itemSchema, spec, depth + 1),
      );
    }
    case 'integer': {
      const min = typeof schema.minimum === 'number' ? Math.ceil(schema.minimum) : 1;
      const max = typeof schema.maximum === 'number' ? Math.floor(schema.maximum) : min;
      return Math.min(min, max);
    }
    case 'number': {
      const min = typeof schema.minimum === 'number' ? schema.minimum : 1.5;
      const max = typeof schema.maximum === 'number' ? schema.maximum : min;
      return Math.min(min, max);
    }
    case 'boolean':
      return true;
    case 'null':
      return null;
    case 'string':
    default: {
      if (schema.format === 'email') return 'user@example.com';
      if (schema.format === 'date-time') return '2026-01-15T12:00:00Z';
      if (schema.format === 'date') return '2026-01-15';
      if (schema.format === 'uuid') return '00000000-0000-4000-8000-000000000001';
      if (schema.format === 'uri' || schema.format === 'url') return 'https://example.com';
      const base = schema.title ?? 'string';
      const minLen = schema.minLength ?? 0;
      const result = base.length < minLen ? base.padEnd(minLen, 'x') : base;
      return schema.maxLength !== undefined ? result.slice(0, schema.maxLength) : result;
    }
  }
}

function pickJsonMedia(content: Record<string, MediaTypeObject> | undefined): MediaTypeObject | undefined {
  if (!content) return undefined;
  if (content['application/json']) return content['application/json'];
  const firstJsonKey = Object.keys(content).find((k) => k.includes('json'));
  return firstJsonKey ? content[firstJsonKey] : undefined;
}

/**
 * Generate the preferred mock HTTP status code and JSON body for an operation.
 */
export function buildMockResponse(
  operation: OperationObject,
  spec: OpenApiSpec,
  pathParams: Record<string, string> = {},
): { status: number; body: unknown; contentType: string | null } {
  const responses = operation.responses ?? {};
  const codes = Object.keys(responses);
  const preferred =
    codes.find((c) => /^2\d\d$/.test(c)) ??
    codes.find((c) => c === 'default') ??
    codes[0];

  if (!preferred) {
    return { status: 200, body: { ok: true }, contentType: 'application/json' };
  }

  const status = /^\d{3}$/.test(preferred) ? Number.parseInt(preferred, 10) : 200;
  if (status === 204) {
    return { status: 204, body: undefined, contentType: null };
  }

  const responseObj = resolveResponse(spec, responses[preferred]);
  const media = pickJsonMedia(responseObj?.content);
  if (!media) {
    return { status, body: undefined, contentType: null };
  }

  let body: unknown;
  if (Object.hasOwn(media, 'example')) {
    body = structuredClone(media.example);
  } else if (media.examples) {
    const first = Object.values(media.examples)[0];
    body = first && Object.hasOwn(first, 'value') ? structuredClone(first.value) : null;
  } else {
    body = generateMockFromSchema(media.schema, spec);
  }

  // Echo matching path parameters (like `id` or `petId`) into object mocks for realism.
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const record = body as Record<string, unknown>;
    for (const [key, val] of Object.entries(pathParams)) {
      if (Object.hasOwn(record, key)) {
        record[key] = typeof record[key] === 'number' && /^-?\d+$/.test(val)
          ? Number.parseInt(val, 10)
          : val;
      }
    }
  }

  return { status, body, contentType: 'application/json' };
}
