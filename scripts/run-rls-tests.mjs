// Runs supabase/tests/rls.sql against the local Supabase Postgres.
//
// psql is not installed on most dev machines, but it is inside the database
// container, so the script pipes the file in through docker exec.
//
//   npm run test:db
import { execFileSync, execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sqlPath = join(root, 'supabase', 'tests', 'rls.sql');

function findDbContainer() {
  const names = execSync('docker ps --format "{{.Names}}"', { encoding: 'utf8' })
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

  const db = names.find((n) => n.startsWith('supabase_db_'));
  if (!db) {
    console.error('No running supabase_db_* container. Start it with: npm run db:start');
    process.exit(1);
  }
  return db;
}

const container = findDbContainer();
const sql = readFileSync(sqlPath, 'utf8');

let output;
try {
  output = execFileSync(
    'docker',
    [
      'exec',
      '-i',
      container,
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      // Stop at the first failed statement and return non-zero, otherwise psql
      // reports success even though an assertion raised.
      '-v',
      'ON_ERROR_STOP=1',
      '--no-psqlrc',
      '-f',
      '-',
    ],
    { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] },
  );
} catch (err) {
  console.error(err.stdout ?? '');
  console.error(err.stderr ?? '');
  console.error('\nRLS TESTS FAILED');
  process.exit(1);
}

const passed = output.includes('ALL RLS TESTS PASSED');
console.log(output.trim());

if (!passed) {
  console.error('\nRLS TESTS DID NOT REACH THE END — an assertion must have aborted the script.');
  process.exit(1);
}

console.log('\nRLS tests passed.');
