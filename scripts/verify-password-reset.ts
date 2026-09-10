/**
 * Verifies the two ways back into a locked-out account.
 *
 *   1. The normal route: Supabase's recovery email, then updateUser({password}).
 *   2. The break-glass route: resetting the bcrypt hash directly in SQL, for
 *      when nobody can receive the email at all.
 *
 * Written because (2) is the thing you reach for at the worst possible moment,
 * and "documented somewhere" is not the same as "known to work".
 *
 *   npm run verify:reset
 */
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';

import { createClient } from '@supabase/supabase-js';

function localCredentials() {
  const raw = execSync('npx --yes supabase status -o json', { encoding: 'utf8' });
  const json = JSON.parse(raw.slice(raw.indexOf('{')));
  return { url: json.API_URL, anonKey: json.ANON_KEY, serviceKey: json.SERVICE_ROLE_KEY };
}

function psql(sql: string): string {
  const container = execSync('docker ps --format "{{.Names}}"', { encoding: 'utf8' })
    .split('\n')
    .map((s) => s.trim())
    .find((n) => n.startsWith('supabase_db_'));
  if (!container) throw new Error('no supabase_db_* container running');

  return execSync(
    `docker exec -i ${container} psql -U postgres -d postgres -v ON_ERROR_STOP=1 --no-psqlrc -t -A -c "${sql.replace(/"/g, '\\"')}"`,
    { encoding: 'utf8' },
  ).trim();
}

const { url, anonKey, serviceKey } = localCredentials();
const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

let passed = 0;
const check = (cond: unknown, label: string) => {
  assert.ok(cond, `FAILED: ${label}`);
  passed++;
  console.log(`  ok  ${label}`);
};

const client = () => createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });

async function signIn(email: string, password: string) {
  const { data, error } = await client().auth.signInWithPassword({ email, password });
  return { ok: !error && !!data.session, error: error?.message };
}

const tag = Math.floor(Math.random() * 1e9).toString(36);
const email = `locked-${tag}@example.com`;

async function main() {
  console.log('\nverify: creating an account');
  const { error: signUpError } = await client().auth.signUp({
    email,
    password: 'original-password',
    options: { data: { name: 'Locked Out' } },
  });
  check(!signUpError, `account created (${signUpError?.message ?? 'ok'})`);
  check((await signIn(email, 'original-password')).ok, 'can sign in with the original password');

  console.log('\nverify: route 1 — admin-issued recovery, then updateUser');
  // generateLink is what the recovery email wraps; using it directly proves the
  // token half works without needing an inbox.
  const link = await admin.auth.admin.generateLink({ type: 'recovery', email });
  check(!link.error, `a recovery link can be generated (${link.error?.message ?? 'ok'})`);
  check(!!link.data?.properties?.hashed_token, 'the link carries a recovery token');

  const recoverClient = client();
  const verified = await recoverClient.auth.verifyOtp({
    type: 'recovery',
    token_hash: link.data!.properties!.hashed_token,
  });
  check(!verified.error, `the recovery token signs the user in (${verified.error?.message ?? 'ok'})`);

  const updated = await recoverClient.auth.updateUser({ password: 'new-password-via-email' });
  check(!updated.error, `updateUser sets the new password (${updated.error?.message ?? 'ok'})`);
  check((await signIn(email, 'new-password-via-email')).ok, 'the new password works');
  check(!(await signIn(email, 'original-password')).ok, 'the old password no longer works');

  console.log('\nverify: route 2 — break glass, reset the hash in SQL');
  psql(
    `update auth.users set encrypted_password = crypt('set-by-sql', gen_salt('bf')) where email = '${email}'`,
  );
  check((await signIn(email, 'set-by-sql')).ok, 'a password set directly in SQL signs in');
  check(!(await signIn(email, 'new-password-via-email')).ok, 'the previous password stopped working');

  console.log(`\n${passed} checks passed — both routes back in are real.\n`);
}

main().catch((err) => {
  console.error('\nVERIFY FAILED:', err.message);
  process.exit(1);
});
