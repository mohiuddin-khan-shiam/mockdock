# Roadmap

Planned improvements for future releases:

- **Stateful CRUD collections** (opt-in in-memory `POST` -> `GET` -> `PATCH` -> `DELETE` store per resource path).
- **HAR and curl trace importers** for `mockdock check`.
- **Content-type negotiation** (`text/plain`, `application/problem+json`, XML stub fallback).
- **Query/header response selector** (choose named `examples` via `Prefer: example=...`).
- **Optional YAML OpenAPI parser** via pluggable loader without adding mandatory runtime dependencies.
