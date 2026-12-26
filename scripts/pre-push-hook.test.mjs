// pre-push 挑直譯器：WindowsApps 的假 python3 找得到卻跑不起來，要跳過它。
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const hasSh = spawnSync('sh', ['-c', 'exit 0']).status === 0;

describe('.githooks/pre-push', () => {
  it.skipIf(!hasSh)('python3 找得到但跑不起來時改用 python', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sfh-hook-'));
    try {
      for (const [name, body] of [['python3', 'exit 49'], ['python', 'echo ran "$@"'], ['py', 'exit 49']]) {
        writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`);
        chmodSync(join(dir, name), 0o755);
      }
      // hook 裡會跑 git；清掉 GIT_* 免得操作到別的 repo
      const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_') && k.toUpperCase() !== 'PATH'));
      env.PATH = `${dir}${delimiter}${process.env.PATH}`;
      const r = spawnSync('sh', ['.githooks/pre-push'], { env, encoding: 'utf8' });
      expect(r.stdout).toContain('ci-runner.py pre-push');
      expect(r.status).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
