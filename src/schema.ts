/**
 * Local JSON pointer ($ref) resolver and JSON Schema / OpenAPI 3.0-3.1 subset validator.
 */

import type { OpenApiSpec, SchemaObject, ValidationIssue } from './types.ts';

/**
 * Resolve a local JSON pointer reference such as `#/components/schemas/Pet`.
 */
export function resolveRef<T>(spec: OpenApiSpec, ref: string): T | undefined {
  if (!ref.startsWith('#/')) return undefined;
  const segments = ref
    .slice(2)
    .split('/')
    .map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));

  let current: unknown = spec;
  for (const seg of segments) {
    if (current === null || typeof current !== 'object' || !(seg in current)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[seg];
  }
  return current as T;
}

/**
 * Dereference a schema object if it contains a local `$ref`.
 */
export function derefSchema(
  spec: OpenApiSpec,
  schema: SchemaObject,
  seen: Set<string> = new Set(),
): SchemaObject {
  if (!schema.$ref) return schema;
  if (seen.has(schema.$ref)) return schema;
  seen.add(schema.$ref);
  const resolved = resolveRef<SchemaObject>(spec, schema.$ref);
  if (!resolved) return schema;
  return derefSchema(spec, resolved, seen);
}

function getValueType(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  const t = typeof value;
  if (t === 'number') {
    return Number.isInteger(value) ? 'integer' : 'number';
  }
  return t;
}

function matchesDeclaredType(actual: string, expected: string): boolean {
  if (expected === actual) return true;
  if (expected === 'number' && actual === 'integer') return true;
  return false;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((v, i) => deepEqual(v, b[i]));
  }
  const ka = Object.keys(a as Record<string, unknown>);
  const kb = Object.keys(b as Record<string, unknown>);
  if (ka.length !== kb.length) return false;
  return ka.every(
    (k) =>
      Object.hasOwn(b, k) &&
      deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
  );
}

/**
 * Validate a runtime value against an OpenAPI 3.0 / 3.1 subset schema.
 */
export function validateValueAgainstSchema(
  value: unknown,
  rawSchema: SchemaObject | undefined,
  spec: OpenApiSpec,
  instancePath = '$',
  depth = 0,
): ValidationIssue[] {
  if (!rawSchema || depth > 24) return [];

  if (rawSchema.$ref) {
    const resolved = resolveRef<SchemaObject>(spec, rawSchema.$ref);
    if (!resolved) {
      return [
        {
          path: instancePath,
          code: 'UNRESOLVED_REF',
          severity: 'error',
          message: `Unresolved schema reference "${rawSchema.$ref}"`,
        },
      ];
    }
    return validateValueAgainstSchema(value, resolved, spec, instancePath, depth + 1);
  }

  const schema = rawSchema;
  const issues: ValidationIssue[] = [];

  if (value === null && schema.nullable === true) {
    return issues;
  }

  // Combinators
  if (schema.allOf) {
    for (const sub of schema.allOf) {
      issues.push(...validateValueAgainstSchema(value, sub, spec, instancePath, depth + 1));
    }
  }
  if (schema.anyOf && schema.anyOf.length > 0) {
    const anyPass = schema.anyOf.some(
      (sub) => validateValueAgainstSchema(value, sub, spec, instancePath, depth + 1).length === 0,
    );
    if (!anyPass) {
      issues.push({
        path: instancePath,
        code: 'ANY_OF_MISMATCH',
        severity: 'error',
        message: 'Value does not match any schema in anyOf.',
      });
    }
  }
  if (schema.oneOf && schema.oneOf.length > 0) {
    const passCount = schema.oneOf.filter(
      (sub) => validateValueAgainstSchema(value, sub, spec, instancePath, depth + 1).length === 0,
    ).length;
    if (passCount !== 1) {
      issues.push({
        path: instancePath,
        code: 'ONE_OF_MISMATCH',
        severity: 'error',
        message: `Value must match exactly 1 schema in oneOf (matched ${passCount}).`,
      });
    }
  }

  // Type checking (supports OpenAPI 3.0 single string and OpenAPI 3.1 string[])
  const actualType = getValueType(value);
  if (schema.type !== undefined) {
    const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
    const ok = allowed.some((expected) => matchesDeclaredType(actualType, expected));
    if (!ok) {
      issues.push({
        path: instancePath,
        code: 'TYPE_MISMATCH',
        severity: 'error',
        message: `Expected type ${allowed.join(' | ')}, received ${actualType}.`,
      });
      return issues;
    }
  }

  // const / enum
  if (Object.hasOwn(schema, 'const') && !deepEqual(value, schema.const)) {
    issues.push({
      path: instancePath,
      code: 'CONST_MISMATCH',
      severity: 'error',
      message: `Expected constant value ${JSON.stringify(schema.const)}.`,
    });
  }
  if (schema.enum && !schema.enum.some((entry) => deepEqual(value, entry))) {
    issues.push({
      path: instancePath,
      code: 'ENUM_MISMATCH',
      severity: 'error',
      message: `Value ${JSON.stringify(value)} is not in enum [${schema.enum.map((v) => JSON.stringify(v)).join(', ')}].`,
    });
  }

  // String rules
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      issues.push({
        path: instancePath,
        code: 'MIN_LENGTH',
        severity: 'error',
        message: `String length ${value.length} is less than minLength ${schema.minLength}.`,
      });
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      issues.push({
        path: instancePath,
        code: 'MAX_LENGTH',
        severity: 'error',
        message: `String length ${value.length} exceeds maxLength ${schema.maxLength}.`,
      });
    }
    if (schema.pattern !== undefined) {
      try {
        const re = new RegExp(schema.pattern);
        if (!re.test(value)) {
          issues.push({
            path: instancePath,
            code: 'PATTERN_MISMATCH',
            severity: 'error',
            message: `String "${value}" does not match pattern /${schema.pattern}/.`,
          });
        }
      } catch {
        issues.push({
          path: instancePath,
          code: 'INVALID_PATTERN',
          severity: 'warning',
          message: `Schema pattern "${schema.pattern}" is not a valid regular expression.`,
        });
      }
    }
  }

  // Numeric rules
  if (typeof value === 'number') {
    if (schema.minimum !== undefined) {
      const fail = schema.exclusiveMinimum === true ? value <= schema.minimum : value < schema.minimum;
      if (fail) {
        issues.push({
          path: instancePath,
          code: 'MINIMUM',
          severity: 'error',
          message: `Value ${value} violates minimum ${schema.minimum}.`,
        });
      }
    }
    if (typeof schema.exclusiveMinimum === 'number' && value <= schema.exclusiveMinimum) {
      issues.push({
        path: instancePath,
        code: 'EXCLUSIVE_MINIMUM',
        severity: 'error',
        message: `Value ${value} must be greater than ${schema.exclusiveMinimum}.`,
      });
    }
    if (schema.maximum !== undefined) {
      const fail = schema.exclusiveMaximum === true ? value >= schema.maximum : value > schema.maximum;
      if (fail) {
        issues.push({
          path: instancePath,
          code: 'MAXIMUM',
          severity: 'error',
          message: `Value ${value} violates maximum ${schema.maximum}.`,
        });
      }
    }
    if (typeof schema.exclusiveMaximum === 'number' && value >= schema.exclusiveMaximum) {
      issues.push({
        path: instancePath,
        code: 'EXCLUSIVE_MAXIMUM',
        severity: 'error',
        message: `Value ${value} must be less than ${schema.exclusiveMaximum}.`,
      });
    }
  }

  // Array rules
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      issues.push({
        path: instancePath,
        code: 'MIN_ITEMS',
        severity: 'error',
        message: `Array length ${value.length} is less than minItems ${schema.minItems}.`,
      });
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      issues.push({
        path: instancePath,
        code: 'MAX_ITEMS',
        severity: 'error',
        message: `Array length ${value.length} exceeds maxItems ${schema.maxItems}.`,
      });
    }
    if (schema.items) {
      value.forEach((item, idx) => {
        issues.push(
          ...validateValueAgainstSchema(
            item,
            schema.items,
            spec,
            `${instancePath}[${idx}]`,
            depth + 1,
          ),
        );
      });
    }
  }

  // Object rules
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    if (schema.required) {
      for (const reqKey of schema.required) {
        if (!Object.hasOwn(obj, reqKey) || obj[reqKey] === undefined) {
          issues.push({
            path: `${instancePath}.${reqKey}`,
            code: 'REQUIRED_PROPERTY',
            severity: 'error',
            message: `Missing required property "${reqKey}".`,
          });
        }
      }
    }
    const props = schema.properties ?? {};
    for (const [key, propVal] of Object.entries(obj)) {
      if (Object.hasOwn(props, key)) {
        issues.push(
          ...validateValueAgainstSchema(
            propVal,
            props[key],
            spec,
            `${instancePath}.${key}`,
            depth + 1,
          ),
        );
      } else if (schema.additionalProperties === false) {
        issues.push({
          path: `${instancePath}.${key}`,
          code: 'ADDITIONAL_PROPERTY',
          severity: 'error',
          message: `Unexpected property "${key}" is not allowed.`,
        });
      } else if (typeof schema.additionalProperties === 'object') {
        issues.push(
          ...validateValueAgainstSchema(
            propVal,
            schema.additionalProperties,
            spec,
            `${instancePath}.${key}`,
            depth + 1,
          ),
        );
      }
    }
  }

  return issues;
}
