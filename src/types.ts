/**
 * Type definitions for the OpenAPI 3.0 / 3.1 subset supported by mockdock.
 * Strictly erasable TypeScript syntax for native Node.js 24 type stripping.
 */

export type HttpMethod =
  | 'get'
  | 'post'
  | 'put'
  | 'patch'
  | 'delete'
  | 'head'
  | 'options';

export interface SchemaObject {
  $ref?: string;
  type?: string | string[];
  format?: string;
  title?: string;
  description?: string;
  nullable?: boolean;
  enum?: unknown[];
  const?: unknown;
  default?: unknown;
  example?: unknown;
  properties?: Record<string, SchemaObject>;
  required?: string[];
  additionalProperties?: boolean | SchemaObject;
  items?: SchemaObject;
  minItems?: number;
  maxItems?: number;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number | boolean;
  exclusiveMaximum?: number | boolean;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  oneOf?: SchemaObject[];
  anyOf?: SchemaObject[];
  allOf?: SchemaObject[];
}

export interface ExampleObject {
  summary?: string;
  value?: unknown;
}

export interface MediaTypeObject {
  schema?: SchemaObject;
  example?: unknown;
  examples?: Record<string, ExampleObject>;
}

export interface ParameterObject {
  $ref?: string;
  name: string;
  in: 'path' | 'query' | 'header' | 'cookie';
  required?: boolean;
  description?: string;
  schema?: SchemaObject;
  example?: unknown;
}

export interface RequestBodyObject {
  required?: boolean;
  description?: string;
  content?: Record<string, MediaTypeObject>;
}

export interface ResponseObject {
  $ref?: string;
  description?: string;
  headers?: Record<string, { schema?: SchemaObject; required?: boolean }>;
  content?: Record<string, MediaTypeObject>;
}

export interface OperationObject {
  operationId?: string;
  summary?: string;
  tags?: string[];
  parameters?: ParameterObject[];
  requestBody?: RequestBodyObject;
  responses?: Record<string, ResponseObject>;
}

export type PathItemObject = {
  parameters?: ParameterObject[];
} & Partial<Record<HttpMethod, OperationObject>>;

export interface OpenApiSpec {
  openapi: string;
  info: {
    title: string;
    version: string;
    description?: string;
  };
  servers?: Array<{ url: string; description?: string }>;
  paths: Record<string, PathItemObject>;
  components?: {
    schemas?: Record<string, SchemaObject>;
    parameters?: Record<string, ParameterObject>;
    responses?: Record<string, ResponseObject>;
  };
}

export interface ValidationIssue {
  path: string;
  message: string;
  code: string;
  severity: 'error' | 'warning';
}

export interface CompiledRoute {
  method: HttpMethod;
  pathTemplate: string;
  regex: RegExp;
  paramNames: string[];
  operation: OperationObject;
  parameters: ParameterObject[];
  specificity: number;
}

export interface MatchedRoute {
  route: CompiledRoute;
  params: Record<string, string>;
}

export interface TrafficExchange {
  id?: string;
  request: {
    method: string;
    path: string;
    query?: Record<string, string>;
    headers?: Record<string, string>;
    body?: unknown;
  };
  response: {
    status: number;
    headers?: Record<string, string>;
    body?: unknown;
  };
}

export interface ExchangeCheckResult {
  index: number;
  id?: string;
  method: string;
  path: string;
  status: number;
  valid: boolean;
  issues: ValidationIssue[];
}

export interface TrafficCheckReport {
  specTitle: string;
  total: number;
  passed: number;
  failed: number;
  results: ExchangeCheckResult[];
}

export interface RecordedRequest {
  id: number;
  timestamp: string;
  method: string;
  url: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  body: unknown;
  matchedRoute: string | null;
  status: number;
  chaosInjected: boolean;
  validationIssues: ValidationIssue[];
}

export interface MockServerOptions {
  port?: number;
  host?: string;
  cors?: boolean;
  strict?: boolean;
  chaosRate?: number;
  chaosStatus?: number;
  delayMs?: number;
  rng?: () => number;
}
