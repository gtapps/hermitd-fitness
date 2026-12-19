import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeReporter } from '../tests/lib/skill-lint';

const { ok, summary } = makeReporter();
const gate = path.resolve(import.meta.dir, '../state-templates/bin/fitness-weekly-patterns-gate');
const project = fs.mkdtempSync(path.join(os.tmpdir(), 'fitness-gate-'));
const hermitDir = path.join(project, '.hermit');
fs.mkdirSync(path.join(hermitDir, 'bin'), { recursive: true });
const bin = path.join(hermitDir, 'bin');
const shim = path.join(bin, 'bun');
const env = { ...process.env, HERMIT_DIR: hermitDir, PATH: bin + ':' + process.env.PATH };
const installed = path.join(project, 'standalone');
const rows = [
  { enabled: false, id: 'hermitd-fitness@hermitd', projectPath: project, installPath: project },
  { enabled: true, id: 'hermitd-fitness@hermitd-fitness', projectPath: project, installPath: installed },
];

try {
  const claude = path.join(bin, 'claude');
  fs.writeFileSync(claude, '#!/bin/sh\necho "[]"\n', { mode: 0o755 });
  ok('missing installation fails', Bun.spawnSync([gate], { cwd: project, env }).exitCode !== 0);
  fs.writeFileSync(claude, `#!/bin/sh\necho '${JSON.stringify(rows)}'\n`);
  for (const [output, code, expected] of [
    ['{"trend":"upward"}', 0, 'WAKE'],
    ['{"trend":"none"}', 0, 'SKIP'],
    ['{"trend":"insufficient_data"}', 0, 'SKIP'],
    ['garbage', 0, null],
    ['{"trend":"unknown"}', 0, null],
    ['{"trend":"none"}', 2, null],
    ['{"error":"no_sibling:hermitd-fitness"}', 1, null],
  ] as const) {
    fs.writeFileSync(shim, `#!/usr/bin/env bash\nif [ "$1" = -e ]; then exec "${process.execPath}" "$@"; fi\nprintf '%s\\n' "$@" > "$HERMIT_DIR/args.txt"\nprintf '%s\\n' '${output}'\nexit ${code}\n`, { mode: 0o755 });
    const child = Bun.spawn([gate], {
      cwd: project,
      env,
      stdout: 'pipe', stderr: 'pipe',
    });
    const [stdout, , exitCode] = await Promise.all([
      new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
    ]);
    ok(`${output} exit ${code}`, expected === null ? exitCode !== 0 && stdout === '' : exitCode === 0 && stdout === `${expected}\n`);
  }
  ok('standalone command receives the consumer root', fs.readFileSync(path.join(hermitDir, 'args.txt'), 'utf-8') === [
    path.join(installed, 'scripts/fitness-lab.ts'), 'weekly-patterns', '--project-root', project, '',
  ].join('\n'));
} finally {
  fs.rmSync(project, { recursive: true, force: true });
}
process.exit(summary() === 0 ? 0 : 1);
