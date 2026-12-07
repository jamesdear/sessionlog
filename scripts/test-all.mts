// Every test that runs on its own: no personal files, no network. CI runs this before deploying
// (npm test in app/). A test whose file isn't here is skipped. Left out: test-screens, which
// needs the app running (npm run test:screens), and any that read personal files.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

const dir = dirname(new URL(import.meta.url).pathname);
// (a test whose file isn't here is skipped: some aren't in SessionLog as published)
const ALL = ['training', 'gestures', 'hangboard', 'sessions', 'sheets', 'server-rows', 'server-sync', 'read-database', 'imports', 'gym-app', 'old-names', 'moonboard', 'bleau', 'topo', 'eighta'];
const TESTS = ALL.filter((t) => existsSync(join(dir, `test-${t}.mts`)));

const failed: string[] = [];
for (const t of TESTS) {
  const r = spawnSync(process.execPath, ['--no-warnings', join(dir, `test-${t}.mts`)], { encoding: 'utf8' });
  const ok = r.status === 0;
  console.log(`${ok ? '✓' : '✗'} ${t}`);
  if (!ok) {
    failed.push(t);
    console.log((r.stdout + r.stderr).split('\n').filter((l) => !l.startsWith('[server]')).slice(-25).join('\n'));
  }
}
if (failed.length) {
  console.log(`\n${failed.length} of ${TESTS.length} failed: ${failed.join(', ')}`);
  process.exit(1);
}
console.log(`\nall ${TESTS.length} passed`);
