/**
 * Contract checker comparing HTTP requests and recorded traffic against an OpenAPI spec.
 */

import { validateValueAgainstSchema } from './schema.ts';
import { compileRoutes, matchRoute, resolveResponse } from './spec.ts';
import type {
  CompiledRoute,
  ExchangeCheckResult,
  OpenApiSpec,
  TrafficCheckReport,
  TrafficExchange,
  ValidationIssue,
} from './types.ts';

function normalizeHeaders(headers: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  for (const [k, v] of Object.entries(headers)) {
    out[k.toLowerCase()] = String(v);
  }
  return out;
}

function coerceScalarParam(raw: string, schemaType: string | string[] | undefined): unknown {
  const type = Array.isArray(schemaType) ? schemaType[0] : schemaType;
  if (type === 'integer' && /^-?\d+$/.test(raw)) return Number.parseInt(raw, 10);
  if (type === 'number' && raw.trim() !== '' && Number.isFinite(Number(raw))) return Number(raw);
  if (type === 'boolean' && (raw === 'true' || raw === 'false')) return raw === 'true';
  return raw;
}

/**
 * Validate an incoming HTTP request's parameters, required headers, and JSON body.
 */
export function validateRequestAgainstRoute(
  route: CompiledRoute,
  spec: OpenApiSpec,
  req: {
    query?: Record<string, string>;
    headers?: Record<string, string>;
    body?: unknown;
    pathParams?: Record<string, string>;
  },
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const query = req.query ?? {};
  const headers = normalizeHeaders(req.headers);
  const pathParams = req.pathParams ?? {};

  for (const param of route.parameters) {
    let rawValue: string | undefined;
    if (param.in === 'query') rawValue = query[param.name];
    else if (param.in === 'header') rawValue = headers[param.name.toLowerCase()];
    else if (param.in === 'path') rawValue = pathParams[param.name];

    if (rawValue === undefined) {
      if (param.required || param.in === 'path') {
        issues.push({
          path: `${param.in}.${param.name}`,
          code: 'MISSING_PARAMETER',
          severity: 'error',
          message: `Missing required ${param.in} parameter "${param.name}".`,
        });
      }
      continue;
    }

    if (param.schema) {
      const coerced = coerceScalarParam(rawValue, param.schema.type);
      issues.push(
        ...validateValueAgainstSchema(
          coerced,
          param.schema,
          spec,
          `${param.in}.${param.name}`,
        ),
      );
    }
  }

  const bodyDef = route.operation.requestBody;
  if (bodyDef) {
    if (req.body === undefined || req.body === null) {
      if (bodyDef.required) {
        issues.push({
          path: 'request.body',
          code: 'MISSING_BODY',
          severity: 'error',
          message: 'Request body is required.',
        });
      }
    } else {
      const jsonMedia = bodyDef.content?.['application/json'];
      if (jsonMedia?.schema) {
        issues.push(
          ...validateValueAgainstSchema(req.body, jsonMedia.schema, spec, 'request.body'),
        );
      }
    }
  }

  return issues;
}

/**
 * Validate a recorded HTTP traffic log against an OpenAPI specification.
 */
export function checkTrafficAgainstSpec(
  spec: OpenApiSpec,
  exchanges: TrafficExchange[],
): TrafficCheckReport {
  const routes = compileRoutes(spec);
  const results: ExchangeCheckResult[] = [];

  exchanges.forEach((ex, index) => {
    const issues: ValidationIssue[] = [];
    const matched = matchRoute(routes, ex.request.method, ex.request.path);

    if (!matched) {
      issues.push({
        path: `${ex.request.method.toUpperCase()} ${ex.request.path}`,
        code: 'UNKNOWN_ROUTE',
        severity: 'error',
        message: `No matching operation in spec for ${ex.request.method.toUpperCase()} ${ex.request.path}.`,
      });
    } else {
      issues.push(
        ...validateRequestAgainstRoute(matched.route, spec, {
          query: ex.request.query,
          headers: ex.request.headers,
          body: ex.request.body,
          pathParams: matched.params,
        }),
      );

      const responses = matched.route.operation.responses ?? {};
      const statusKey = String(ex.response.status);
      const rawResponse = responses[statusKey] ?? responses.default;
      if (!rawResponse) {
        issues.push({
          path: `response.status`,
          code: 'UNDOCUMENTED_STATUS',
          severity: 'error',
          message: `Status ${ex.response.status} is not documented for ${matched.route.method.toUpperCase()} ${matched.route.pathTemplate}.`,
        });
      } else {
        const resObj = resolveResponse(spec, rawResponse);
        const jsonMedia = resObj?.content?.['application/json'];
        if (jsonMedia?.schema) {
          issues.push(
            ...validateValueAgainstSchema(
              ex.response.body,
              jsonMedia.schema,
              spec,
              'response.body',
            ),
          );
        }
      }
    }

    const hasError = issues.some((i) => i.severity === 'error');
    results.push({
      index,
      id: ex.id,
      method: ex.request.method.toUpperCase(),
      path: ex.request.path,
      status: ex.response.status,
      valid: !hasError,
      issues,
    });
  });

  const passed = results.filter((r) => r.valid).length;
  return {
    specTitle: spec.info?.title ?? 'Untitled API',
    total: results.length,
    passed,
    failed: results.length - passed,
    results,
  };
}
