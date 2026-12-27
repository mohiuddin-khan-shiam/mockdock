/**
 * OpenAPI 3.0 / 3.1 JSON spec loader, structural validator, and route matcher.
 */

import fs from 'node:fs';
import { resolveRef } from './schema.ts';
import type {
  CompiledRoute,
  HttpMethod,
  MatchedRoute,
  OpenApiSpec,
  ParameterObject,
  ResponseObject,
  ValidationIssue,
} from './types.ts';

export const HTTP_METHODS: readonly HttpMethod[] = [
  'get',
  'post',
  'put',
  'patch',
  'delete',
  'head',
  'options',
];

/**
 * Load an OpenAPI JSON specification from disk.
 */
export function loadOpenApiSpec(filePath: string): OpenApiSpec {
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed: unknown = JSON.parse(raw);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`OpenAPI spec at "${filePath}" must be a JSON object.`);
  }
  return parsed as OpenApiSpec;
}

function escapeRegex(segment: string): string {
  return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compilePathTemplate(template: string): {
  regex: RegExp;
  paramNames: string[];
  specificity: number;
} {
  const paramNames: string[] = [];
  const normalized = template.startsWith('/') ? template : `/${template}`;
  const segments = normalized.split('/').filter((s, idx) => idx > 0 || s.length > 0);
  let specificity = 0;

  const patternParts = segments.map((seg) => {
    const match = /^\{([^}]+)\}$/.exec(seg);
    if (match) {
      paramNames.push(match[1]);
      return '([^/]+)';
    }
    specificity += 10;
    return escapeRegex(seg);
  });

  const pattern = patternParts.length === 0 ? '^/$' : `^/${patternParts.join('/')}/?$`;
  return { regex: new RegExp(pattern), paramNames, specificity };
}

function resolveParameter(spec: OpenApiSpec, param: ParameterObject): ParameterObject | undefined {
  if (!param.$ref) return param;
  return resolveRef<ParameterObject>(spec, param.$ref);
}

/**
 * Resolve a response object (handling local `$ref`).
 */
export function resolveResponse(
  spec: OpenApiSpec,
  response: ResponseObject | undefined,
): ResponseObject | undefined {
  if (!response) return undefined;
  if (!response.$ref) return response;
  return resolveRef<ResponseObject>(spec, response.$ref);
}

/**
 * Compile all operations from an OpenAPI spec into matchable routes,
 * ordered by static specificity so `/pets/featured` beats `/pets/{petId}`.
 */
export function compileRoutes(spec: OpenApiSpec): CompiledRoute[] {
  const routes: CompiledRoute[] = [];
  const paths = spec.paths ?? {};

  for (const [pathTemplate, pathItem] of Object.entries(paths)) {
    if (!pathItem || typeof pathItem !== 'object') continue;
    const pathParams = (pathItem.parameters ?? [])
      .map((p) => resolveParameter(spec, p))
      .filter((p): p is ParameterObject => Boolean(p));

    for (const method of HTTP_METHODS) {
      const op = pathItem[method];
      if (!op) continue;

      const opParams = (op.parameters ?? [])
        .map((p) => resolveParameter(spec, p))
        .filter((p): p is ParameterObject => Boolean(p));

      // Operation-level parameters override path-level parameters with the same name+in.
      const merged = new Map<string, ParameterObject>();
      for (const p of [...pathParams, ...opParams]) {
        merged.set(`${p.in}:${p.name}`, p);
      }

      const { regex, paramNames, specificity } = compilePathTemplate(pathTemplate);
      routes.push({
        method,
        pathTemplate,
        regex,
        paramNames,
        operation: op,
        parameters: Array.from(merged.values()),
        specificity,
      });
    }
  }

  return routes.sort((a, b) => {
    if (b.specificity !== a.specificity) return b.specificity - a.specificity;
    return a.pathTemplate.localeCompare(b.pathTemplate);
  });
}

/**
 * Find the matching compiled route for an HTTP method and pathname.
 */
export function matchRoute(
  routes: CompiledRoute[],
  method: string,
  pathname: string,
): MatchedRoute | null {
  const normalizedMethod = method.toLowerCase();
  for (const route of routes) {
    if (route.method !== normalizedMethod) continue;
    const match = route.regex.exec(pathname);
    if (!match) continue;
    const params: Record<string, string> = {};
    route.paramNames.forEach((name, idx) => {
      params[name] = decodeURIComponent(match[idx + 1]);
    });
    return { route, params };
  }
  return null;
}

/**
 * Recursively check local `$ref` strings inside an object tree.
 */
function checkLocalRefs(
  spec: OpenApiSpec,
  node: unknown,
  currentPath: string,
  issues: ValidationIssue[],
): void {
  if (node === null || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((item, idx) => checkLocalRefs(spec, item, `${currentPath}[${idx}]`, issues));
    return;
  }
  const obj = node as Record<string, unknown>;
  if (typeof obj.$ref === 'string' && !resolveRef(spec, obj.$ref)) {
    issues.push({
      path: `${currentPath}.$ref`,
      code: 'UNRESOLVED_REF',
      severity: 'error',
      message: `Local reference "${obj.$ref}" cannot be resolved.`,
    });
  }
  for (const [k, v] of Object.entries(obj)) {
    checkLocalRefs(spec, v, `${currentPath}.${k}`, issues);
  }
}

/**
 * Validate structural correctness of an OpenAPI 3.0 / 3.1 JSON specification.
 */
export function validateOpenApiSpec(spec: OpenApiSpec): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (typeof spec.openapi !== 'string' || !/^3\.[01]\./.test(spec.openapi)) {
    issues.push({
      path: '$.openapi',
      code: 'UNSUPPORTED_VERSION',
      severity: 'error',
      message: `Expected OpenAPI 3.0.x or 3.1.x version string, got "${String(spec.openapi)}".`,
    });
  }

  if (!spec.info || typeof spec.info.title !== 'string' || !spec.info.title.trim()) {
    issues.push({
      path: '$.info.title',
      code: 'MISSING_TITLE',
      severity: 'error',
      message: 'info.title must be a non-empty string.',
    });
  }

  if (!spec.info || typeof spec.info.version !== 'string' || !spec.info.version.trim()) {
    issues.push({
      path: '$.info.version',
      code: 'MISSING_VERSION',
      severity: 'error',
      message: 'info.version must be a non-empty string.',
    });
  }

  if (!spec.paths || typeof spec.paths !== 'object' || Object.keys(spec.paths).length === 0) {
    issues.push({
      path: '$.paths',
      code: 'MISSING_PATHS',
      severity: 'error',
      message: 'Specification must define at least one path.',
    });
    return issues;
  }

  for (const [pathTemplate, pathItem] of Object.entries(spec.paths)) {
    if (!pathTemplate.startsWith('/')) {
      issues.push({
        path: `$.paths.${pathTemplate}`,
        code: 'INVALID_PATH_KEY',
        severity: 'error',
        message: `Path "${pathTemplate}" must start with "/".`,
      });
    }

    const templateParams = new Set(
      Array.from(pathTemplate.matchAll(/\{([^}]+)\}/g)).map((m) => m[1]),
    );

    if (!pathItem || typeof pathItem !== 'object') continue;
    let opCount = 0;

    for (const method of HTTP_METHODS) {
      const op = pathItem[method];
      if (!op) continue;
      opCount++;
      const opPath = `$.paths.${pathTemplate}.${method}`;

      if (!op.responses || Object.keys(op.responses).length === 0) {
        issues.push({
          path: `${opPath}.responses`,
          code: 'MISSING_RESPONSES',
          severity: 'warning',
          message: `Operation ${method.toUpperCase()} ${pathTemplate} declares no responses.`,
        });
      }

      const declaredParams = [...(pathItem.parameters ?? []), ...(op.parameters ?? [])]
        .map((p) => resolveParameter(spec, p))
        .filter((p): p is ParameterObject => Boolean(p));

      for (const paramName of templateParams) {
        const found = declaredParams.find((p) => p.in === 'path' && p.name === paramName);
        if (!found) {
          issues.push({
            path: `${opPath}.parameters`,
            code: 'UNDECLARED_PATH_PARAM',
            severity: 'warning',
            message: `Path parameter "{${paramName}}" is not declared in parameters.`,
          });
        } else if (found.required !== true) {
          issues.push({
            path: `${opPath}.parameters`,
            code: 'PATH_PARAM_NOT_REQUIRED',
            severity: 'error',
            message: `Path parameter "${paramName}" must set required: true.`,
          });
        }
      }
    }

    if (opCount === 0) {
      issues.push({
        path: `$.paths.${pathTemplate}`,
        code: 'EMPTY_PATH_ITEM',
        severity: 'warning',
        message: `Path "${pathTemplate}" defines no HTTP operations.`,
      });
    }
  }

  checkLocalRefs(spec, spec, '$', issues);
  return issues;
}
