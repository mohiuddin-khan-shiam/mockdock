# Security Policy

## Supported Versions

| Version | Supported |
| ------- | --------- |
| `1.0.x` | Yes |

## Reporting a Vulnerability

Please report vulnerabilities privately via GitHub's **Security** tab (**Report a vulnerability**) rather than opening a public issue.

## Local Server Safety Notes

- `mockdock serve` binds to `127.0.0.1` by default — it is intended strictly for local development and automated CI contract testing, not public internet exposure.
- `$ref` resolution is restricted strictly to local JSON pointers (`#/...`); external file or HTTP `$ref` fetching is intentionally disabled to prevent SSRF and path traversal.
- Avoid untrusted pathological regular expressions in schema `pattern` fields.
