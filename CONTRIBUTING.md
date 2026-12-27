# Contributing to mockdock

Thank you for contributing! `mockdock` stays fast, zero-dependency, and natively runnable on Node.js TypeScript type-stripping.

## Erasable TypeScript Rules

To preserve zero-build execution under Node.js 24:

- Always use `import type` / `export type` for type-only imports and exports.
- Include explicit `.ts` extensions on relative imports.
- Do **not** use TypeScript `enum`, `namespace`, or constructor parameter properties.
- Keep `tsconfig.json` strict with `erasableSyntaxOnly: true` and `verbatimModuleSyntax: true`.

## Verification

```bash
node --test tests/*.test.ts
node ./bin/mockdock.ts validate ./examples/petstore.openapi.json
node ./bin/mockdock.ts check ./examples/petstore.openapi.json ./examples/traffic.json
```

If you have `tsc` installed globally or in dev tooling, also run `tsc --noEmit`.
