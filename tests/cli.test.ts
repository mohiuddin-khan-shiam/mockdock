import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const CLI = path.join(root, 'bin', 'mockdock.ts');
const petstore = path.join(root, 'examples', 'petstore.openapi.json');
const traffic = path.join(root, 'examples', 'traffic.json');

function runCli(args: string[]) {
  return spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
}

describe('mockdock CLI', () => {
  it('supports --help, --version, validate, routes, and check', () => {
    assert.equal(runCli(['--help']).status, 0);
    assert.match(runCli(['--version']).stdout.trim(), /^\d+\.\d+\.\d+$/);

    const val = runCli(['validate', petstore, '--json']);
    assert.equal(val.status, 0);
    assert.equal((JSON.parse(val.stdout) as { valid: boolean }).valid, true);

    const routes = runCli(['routes', petstore, '--json']);
    assert.equal(routes.status, 0);
    assert.ok((JSON.parse(routes.stdout) as unknown[]).length >= 4);

    const check = runCli(['check', petstore, traffic, '--json']);
    assert.equal(check.status, 0);
    assert.equal((JSON.parse(check.stdout) as { failed: number }).failed, 0);
  });

  it('returns non-zero exit codes for failing traffic and usage errors', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mockdock-cli-'));
    try {
      const badTraffic = path.join(tmpDir, 'bad.json');
      fs.writeFileSync(
        badTraffic,
        JSON.stringify([
          { request: { method: 'GET', path: '/nope' }, response: { status: 200, body: {} } },
        ]),
      );
      assert.equal(runCli(['check', petstore, badTraffic]).status, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    assert.equal(runCli([]).status, 2);
    assert.equal(runCli(['unknown', petstore]).status, 2);
    assert.equal(runCli(['validate']).status, 2);
    assert.equal(runCli(['serve', petstore, '--chaos-rate', '2']).status, 2);
  });
});
