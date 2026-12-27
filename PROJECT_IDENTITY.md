# Project Identity — `mockdock`

- **Name:** `mockdock`
- **Language:** TypeScript (native Node.js type-stripping, zero runtime dependencies)
- **Category:** API Tooling / Contract Testing / Local Mock Infrastructure
- **License:** MIT (`2026 S. M. Mohiuddin Khan Shiam`)
- **Primary Maintainer:** S. M. Mohiuddin Khan Shiam
- **Core Capabilities:**
  - OpenAPI 3.0 / 3.1 subset JSON spec loader & structural validator (`$ref` resolution, path-param checks)
  - Schema validator (`type`, `required`, `enum`, `const`, `minimum`/`maximum`, `minLength`/`maxLength`, `pattern`, `nullable`, `oneOf`/`anyOf`/`allOf`, nested objects/arrays)
  - Deterministic mock response generator honoring `example`, `examples`, `default`, `enum`, and formats
  - Local HTTP mock/replay server with path-param routing, stateful request recording, chaos injection (`--chaos-rate`, `--delay-ms`), CORS toggle, `--strict` validation, and graceful shutdown
  - Contract checker CLI (`validate`, `routes`, `check`, `serve`)
- **Test Framework:** Built-in `node:test` + `node:assert/strict` running `.ts` files natively with zero build step
- **Supported Runtime:** Node.js `>=22.18.0` (verified on Node v24.22.1)
