/**
 * Zero-dependency local HTTP mock & stateful request-recording server.
 */

import http from 'node:http';
import { validateRequestAgainstRoute } from './checker.ts';
import { buildMockResponse } from './mock.ts';
import { compileRoutes, matchRoute } from './spec.ts';
import type { MockServerOptions, OpenApiSpec, RecordedRequest } from './types.ts';

function readRequestBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendJson(
  res: http.ServerResponse,
  status: number,
  payload: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  const body = payload === undefined ? '' : JSON.stringify(payload, null, 2);
  const headers: Record<string, string> = {
    ...extraHeaders,
  };
  if (payload !== undefined) {
    headers['content-type'] = 'application/json; charset=utf-8';
  }
  res.writeHead(status, headers);
  res.end(body);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface RunningMockServer {
  server: http.Server;
  url: string;
  port: number;
  getRecordedRequests(): RecordedRequest[];
  clearRecordedRequests(): void;
  close(): Promise<void>;
}

/**
 * Create and start a local OpenAPI mock server with request recording,
 * path-param routing, chaos injection, CORS toggle, and graceful shutdown.
 */
export async function startMockServer(
  spec: OpenApiSpec,
  options: MockServerOptions = {},
): Promise<RunningMockServer> {
  const port = options.port ?? 0;
  const host = options.host ?? '127.0.0.1';
  const cors = options.cors ?? true;
  const strict = options.strict ?? false;
  const chaosRate = Math.max(0, Math.min(1, options.chaosRate ?? 0));
  const chaosStatus = options.chaosStatus ?? 503;
  const delayMs = Math.max(0, options.delayMs ?? 0);
  const rng = options.rng ?? Math.random;

  const routes = compileRoutes(spec);
  const recorded: RecordedRequest[] = [];
  let nextId = 1;

  const server = http.createServer(async (req, res) => {
    const corsHeaders: Record<string, string> = cors
      ? {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD',
          'access-control-allow-headers': 'Content-Type,Authorization,X-Request-Id,X-API-Key',
        }
      : {};

    const method = (req.method ?? 'GET').toUpperCase();
    if (cors && method === 'OPTIONS') {
      res.writeHead(204, corsHeaders);
      res.end();
      return;
    }

    const parsedUrl = new URL(req.url ?? '/', `http://${host}`);
    const pathname = parsedUrl.pathname;
    const query: Record<string, string> = {};
    parsedUrl.searchParams.forEach((value, key) => {
      query[key] = value;
    });

    // Built-in introspection endpoints
    if (pathname === '/__mockdock/health' && method === 'GET') {
      sendJson(
        res,
        200,
        {
          status: 'ok',
          title: spec.info?.title ?? 'Untitled API',
          routes: routes.length,
          recorded: recorded.length,
        },
        corsHeaders,
      );
      return;
    }
    if (pathname === '/__mockdock/requests') {
      if (method === 'GET') {
        sendJson(res, 200, { count: recorded.length, requests: recorded }, corsHeaders);
        return;
      }
      if (method === 'DELETE') {
        recorded.length = 0;
        sendJson(res, 200, { cleared: true }, corsHeaders);
        return;
      }
    }

    if (delayMs > 0) {
      await sleep(delayMs);
    }

    const rawBody = await readRequestBody(req);
    let parsedBody: unknown = undefined;
    if (rawBody.trim().length > 0) {
      try {
        parsedBody = JSON.parse(rawBody);
      } catch {
        parsedBody = rawBody;
      }
    }

    const flatHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (typeof v === 'string') flatHeaders[k.toLowerCase()] = v;
      else if (Array.isArray(v)) flatHeaders[k.toLowerCase()] = v.join(', ');
    }

    const matched = matchRoute(routes, method, pathname);
    const shouldChaos = chaosRate > 0 && rng() < chaosRate;

    if (shouldChaos) {
      recorded.push({
        id: nextId++,
        timestamp: new Date().toISOString(),
        method,
        url: req.url ?? pathname,
        path: pathname,
        query,
        headers: flatHeaders,
        body: parsedBody,
        matchedRoute: matched ? `${matched.route.method.toUpperCase()} ${matched.route.pathTemplate}` : null,
        status: chaosStatus,
        chaosInjected: true,
        validationIssues: [],
      });
      sendJson(
        res,
        chaosStatus,
        { error: 'Chaos fault injected by mockdock', status: chaosStatus },
        { ...corsHeaders, 'x-mockdock-chaos': 'true' },
      );
      return;
    }

    if (!matched) {
      recorded.push({
        id: nextId++,
        timestamp: new Date().toISOString(),
        method,
        url: req.url ?? pathname,
        path: pathname,
        query,
        headers: flatHeaders,
        body: parsedBody,
        matchedRoute: null,
        status: 404,
        chaosInjected: false,
        validationIssues: [],
      });
      sendJson(
        res,
        404,
        { error: `No mock route matches ${method} ${pathname}` },
        corsHeaders,
      );
      return;
    }

    const issues = validateRequestAgainstRoute(matched.route, spec, {
      query,
      headers: flatHeaders,
      body: parsedBody,
      pathParams: matched.params,
    });
    const errorIssues = issues.filter((i) => i.severity === 'error');

    if (strict && errorIssues.length > 0) {
      recorded.push({
        id: nextId++,
        timestamp: new Date().toISOString(),
        method,
        url: req.url ?? pathname,
        path: pathname,
        query,
        headers: flatHeaders,
        body: parsedBody,
        matchedRoute: `${matched.route.method.toUpperCase()} ${matched.route.pathTemplate}`,
        status: 400,
        chaosInjected: false,
        validationIssues: errorIssues,
      });
      sendJson(
        res,
        400,
        { error: 'Request violated OpenAPI contract', issues: errorIssues },
        corsHeaders,
      );
      return;
    }

    const mock = buildMockResponse(matched.route.operation, spec, matched.params);
    const extraHeaders: Record<string, string> = {
      ...corsHeaders,
      'x-mockdock-route': `${matched.route.method.toUpperCase()} ${matched.route.pathTemplate}`,
    };
    if (errorIssues.length > 0) {
      extraHeaders['x-mockdock-validation-errors'] = String(errorIssues.length);
    }

    recorded.push({
      id: nextId++,
      timestamp: new Date().toISOString(),
      method,
      url: req.url ?? pathname,
      path: pathname,
      query,
      headers: flatHeaders,
      body: parsedBody,
      matchedRoute: `${matched.route.method.toUpperCase()} ${matched.route.pathTemplate}`,
      status: mock.status,
      chaosInjected: false,
      validationIssues: errorIssues,
    });

    sendJson(res, mock.status, mock.body, extraHeaders);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve());
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const url = `http://${host}:${actualPort}`;

  return {
    server,
    url,
    port: actualPort,
    getRecordedRequests: () => recorded.slice(),
    clearRecordedRequests: () => {
      recorded.length = 0;
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
