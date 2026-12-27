# mockdock

Type-safe OpenAPI 3.0 / 3.1 subset contract validator and local HTTP mock/replay server built strictly on native Node.js TypeScript type-stripping with **zero runtime dependencies**.

## Features

- **Zero compile step:** runs `.ts` source files and tests directly under Node.js 24 (`node --test tests/*.test.ts`) using erasable TypeScript syntax (`import type`, explicit `.ts` extensions, no `enum`/`namespace`/parameter properties).
- **OpenAPI 3.0 / 3.1 subset validator:** checks spec metadata, path templates, declared path parameters, and resolves local `#/...` `$ref` pointers.
- **JSON Schema contract validation:** validates `type` (including OpenAPI 3.1 type arrays and 3.0 `nullable`), `required`, `additionalProperties`, `enum`, `const`, `minimum`/`maximum`, `exclusiveMinimum`/`exclusiveMaximum`, `minLength`/`maxLength`, `pattern`, `minItems`/`maxItems`, nested objects/arrays, and `oneOf`/`anyOf`/`allOf`.
- **Deterministic mock generator:** builds realistic payloads from `example`, `examples`, `default`, `enum`, format hints (`email`, `date-time`, `uuid`, `uri`), and echoes matching path params (`{id}`).
- **Local HTTP mock/replay server:**
  - Specificity-ordered routing (`/pets/featured` matches before `/pets/{id}`)
  - Stateful request log (`GET /__mockdock/requests`, `DELETE /__mockdock/requests`, `GET /__mockdock/health`)
  - Chaos fault injection (`--chaos-rate`, `--chaos-status`, `--delay-ms`)
  - CORS toggle (`--cors` / `--no-cors`)
  - Optional `--strict` mode returning `400` on request contract violations
  - Graceful `SIGINT` / `SIGTERM` shutdown

## Quick Start

Requires Node.js `>=22.18` (verified on Node v24.22.1). No `npm install` needed to run or test.

```bash
# Run all TypeScript tests directly with Node
node --test tests/*.test.ts

# Validate an OpenAPI JSON spec
node ./bin/mockdock.ts validate ./examples/petstore.openapi.json

# Inspect compiled routes
node ./bin/mockdock.ts routes ./examples/petstore.openapi.json

# Check recorded HTTP traffic against the contract
node ./bin/mockdock.ts check ./examples/petstore.openapi.json ./examples/traffic.json

# Start local mock server on an ephemeral port with chaos injection
node ./bin/mockdock.ts serve ./examples/petstore.openapi.json --port 0 --chaos-rate 0.1 --delay-ms 40
```

Add `--json` to `validate`, `routes`, or `check` for machine-readable CI output.

### CLI Exit Codes

| Code | Meaning |
| ---- | ------- |
| `0` | Success / spec valid / all traffic exchanges conform |
| `1` | Spec error, traffic contract failure, or file read/parse error |
| `2` | Usage error (missing arguments or invalid flag values) |

## Library API

```ts
import {
  loadOpenApiSpec,
  validateOpenApiSpec,
  checkTrafficAgainstSpec,
  startMockServer,
} from './src/index.ts';

const spec = loadOpenApiSpec('./examples/petstore.openapi.json');
console.log(validateOpenApiSpec(spec));

const server = await startMockServer(spec, { port: 0, strict: true });
console.log(`Mock server listening at ${server.url}`);
// ... run integration tests ...
await server.close();
```

## License

MIT © 2026 S. M. Mohiuddin Khan Shiam. See [LICENSE](LICENSE).
