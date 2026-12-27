/**
 * mockdock CLI implementation supporting validate, check, routes, and serve.
 */

import fs from 'node:fs';
import { checkTrafficAgainstSpec } from './checker.ts';
import { startMockServer } from './server.ts';
import { compileRoutes, loadOpenApiSpec, validateOpenApiSpec } from './spec.ts';
import type { TrafficExchange } from './types.ts';

export const VERSION = '1.0.0';

const HELP = `mockdock v${VERSION} — Type-safe OpenAPI 3.0/3.1 validator & local mock server

Usage:
  mockdock <command> [arguments] [options]

Commands:
  validate <spec.json>                  Validate an OpenAPI JSON specification
  routes   <spec.json>                  List compiled routes and required parameters
  check    <spec.json> <traffic.json>   Check recorded HTTP traffic against the contract
  serve    <spec.json>                  Start local mock/replay HTTP server

Options:
  -p, --port <num>         Port for "serve" (default: 0 for ephemeral)
      --host <addr>        Bind address for "serve" (default: 127.0.0.1)
      --chaos-rate <0..1>  Fraction of requests returning chaos errors (default: 0)
      --chaos-status <num> HTTP status for chaos responses (default: 503)
      --delay-ms <num>     Artificial response latency in ms (default: 0)
      --no-cors            Disable CORS headers on mock responses
      --strict             Return 400 when requests violate the OpenAPI contract
      --json               Emit machine-readable JSON output
  -v, --version            Print version
  -h, --help               Show this help message
`;

interface ParsedCliArgs {
  command?: string;
  positionals: string[];
  port: number;
  host: string;
  chaosRate: number;
  chaosStatus: number;
  delayMs: number;
  cors: boolean;
  strict: boolean;
  json: boolean;
  help: boolean;
  version: boolean;
}

class UsageError extends Error {}

function parseArgs(argv: string[]): ParsedCliArgs {
  const args: ParsedCliArgs = {
    positionals: [],
    port: 0,
    host: '127.0.0.1',
    chaosRate: 0,
    chaosStatus: 503,
    delayMs: 0,
    cors: true,
    strict: false,
    json: false,
    help: false,
    version: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') args.help = true;
    else if (a === '-v' || a === '--version') args.version = true;
    else if (a === '--json') args.json = true;
    else if (a === '--no-cors') args.cors = false;
    else if (a === '--cors') args.cors = true;
    else if (a === '--strict') args.strict = true;
    else if (a === '-p' || a === '--port') {
      const val = argv[++i];
      if (val === undefined || !/^\d+$/.test(val)) throw new UsageError('--port requires an integer');
      args.port = Number.parseInt(val, 10);
    } else if (a === '--host') {
      const val = argv[++i];
      if (!val) throw new UsageError('--host requires a host address');
      args.host = val;
    } else if (a === '--chaos-rate') {
      const val = argv[++i];
      const num = val !== undefined ? Number(val) : NaN;
      if (!Number.isFinite(num) || num < 0 || num > 1) {
        throw new UsageError('--chaos-rate requires a number between 0 and 1');
      }
      args.chaosRate = num;
    } else if (a === '--chaos-status') {
      const val = argv[++i];
      if (val === undefined || !/^[45]\d\d$/.test(val)) {
        throw new UsageError('--chaos-status requires a 4xx or 5xx HTTP status');
      }
      args.chaosStatus = Number.parseInt(val, 10);
    } else if (a === '--delay-ms') {
      const val = argv[++i];
      if (val === undefined || !/^\d+$/.test(val)) {
        throw new UsageError('--delay-ms requires a non-negative integer');
      }
      args.delayMs = Number.parseInt(val, 10);
    } else if (a.startsWith('-')) {
      throw new UsageError(`Unknown option: ${a}`);
    } else {
      args.positionals.push(a);
    }
  }

  args.command = args.positionals.shift();
  return args;
}

export async function runCli(argv: string[]): Promise<number> {
  let args: ParsedCliArgs;
  try {
    args = parseArgs(argv);
  } catch (err) {
    process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
    return 2;
  }

  if (args.version) {
    process.stdout.write(`${args.json ? JSON.stringify({ version: VERSION }) : VERSION}\n`);
    return 0;
  }

  if (args.help || !args.command) {
    process.stdout.write(HELP);
    return args.help ? 0 : 2;
  }

  const specPath = args.positionals[0];
  if (!specPath) {
    process.stderr.write(`Error: Command "${args.command}" requires a <spec.json> path.\n`);
    return 2;
  }

  let spec;
  try {
    spec = loadOpenApiSpec(specPath);
  } catch (err) {
    process.stderr.write(`Error loading spec: ${err instanceof Error ? err.message : String(err)}\n`);
    return 1;
  }

  if (args.command === 'validate') {
    const issues = validateOpenApiSpec(spec);
    const errors = issues.filter((i) => i.severity === 'error');
    if (args.json) {
      process.stdout.write(
        `${JSON.stringify({ valid: errors.length === 0, errorCount: errors.length, issues }, null, 2)}\n`,
      );
    } else if (errors.length === 0) {
      process.stdout.write(
        `VALID: ${spec.info.title} v${spec.info.version} (OpenAPI ${spec.openapi})\n`,
      );
      for (const i of issues) {
        process.stdout.write(`  [WARNING] ${i.path}: ${i.message}\n`);
      }
    } else {
      process.stderr.write(`INVALID: ${errors.length} error(s) found.\n`);
      for (const i of issues) {
        process.stderr.write(`  [${i.severity.toUpperCase()}] ${i.path}: ${i.message}\n`);
      }
    }
    return errors.length === 0 ? 0 : 1;
  }

  if (args.command === 'routes') {
    const routes = compileRoutes(spec);
    if (args.json) {
      process.stdout.write(
        `${JSON.stringify(
          routes.map((r) => ({
            method: r.method.toUpperCase(),
            path: r.pathTemplate,
            operationId: r.operation.operationId ?? null,
            requiredParams: r.parameters.filter((p) => p.required || p.in === 'path').map((p) => `${p.in}:${p.name}`),
            statuses: Object.keys(r.operation.responses ?? {}),
          })),
          null,
          2,
        )}\n`,
      );
      return 0;
    }
    for (const r of routes) {
      const req = r.parameters
        .filter((p) => p.required || p.in === 'path')
        .map((p) => `${p.in}:${p.name}`)
        .join(', ');
      const op = r.operation.operationId ? ` (${r.operation.operationId})` : '';
      process.stdout.write(
        `${r.method.toUpperCase().padEnd(7)} ${r.pathTemplate.padEnd(24)}${op}${req ? `  [required: ${req}]` : ''}\n`,
      );
    }
    return 0;
  }

  if (args.command === 'check') {
    const trafficPath = args.positionals[1];
    if (!trafficPath) {
      process.stderr.write('Error: Command "check" requires <spec.json> <traffic.json>.\n');
      return 2;
    }
    let exchanges: TrafficExchange[];
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(trafficPath, 'utf8'));
      if (!Array.isArray(parsed)) {
        throw new Error('Traffic file must contain a JSON array of exchanges.');
      }
      exchanges = parsed as TrafficExchange[];
    } catch (err) {
      process.stderr.write(`Error loading traffic: ${err instanceof Error ? err.message : String(err)}\n`);
      return 1;
    }

    const report = checkTrafficAgainstSpec(spec, exchanges);
    if (args.json) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      process.stdout.write(
        `Checked ${report.total} exchange(s) against "${report.specTitle}": ${report.passed} passed, ${report.failed} failed\n`,
      );
      for (const r of report.results) {
        const tag = r.valid ? 'PASS' : 'FAIL';
        process.stdout.write(`  [${tag}] #${r.index} ${r.method} ${r.path} -> ${r.status}\n`);
        for (const issue of r.issues) {
          process.stdout.write(`         - ${issue.path}: ${issue.message}\n`);
        }
      }
    }
    return report.failed === 0 ? 0 : 1;
  }

  if (args.command === 'serve') {
    const running = await startMockServer(spec, {
      port: args.port,
      host: args.host,
      cors: args.cors,
      strict: args.strict,
      chaosRate: args.chaosRate,
      chaosStatus: args.chaosStatus,
      delayMs: args.delayMs,
    });
    process.stdout.write(`mockdock listening on ${running.url}\n`);
    process.stdout.write(`Introspection: ${running.url}/__mockdock/health | /__mockdock/requests\n`);

    await new Promise<void>((resolve) => {
      const shutdown = async () => {
        process.stdout.write('\nShutting down mockdock...\n');
        await running.close();
        resolve();
      };
      process.once('SIGINT', shutdown);
      process.once('SIGTERM', shutdown);
    });
    return 0;
  }

  process.stderr.write(`Error: Unknown command "${args.command}". Run "mockdock --help" for usage.\n`);
  return 2;
}
