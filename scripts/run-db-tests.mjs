#!/usr/bin/env node
/**
 * Database test runner: applies the Supabase-compatible harness, every
 * migration in supabase/migrations (in order), then every *.test.sql file in
 * supabase/tests (in order) and reports pass/fail.
 *
 * Usage:
 *   DATABASE_URL=postgres://postgres@127.0.0.1:55432/crudd_test node scripts/run-db-tests.mjs
 *
 * Each migration / test file runs inside its own transaction except migrations
 * (which run as a script, committed part by part is NOT desired — each file is
 * wrapped in BEGIN/COMMIT so a failure rolls the whole file back).
 *
 * Optional env:
 *   RESET_DB=1  drop and recreate the public/auth/storage schemas first
 *               (recommended for repeatable local runs).
 */

import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

let pg;
try {
  pg = createRequire(import.meta.url)("pg");
} catch {
  // Fall back to a copy available in the scratch dir used during development.
  const fallback = path.resolve(process.env.CRUDD_PG_MODULES ?? "", "pg");
  if (!process.env.CRUDD_PG_MODULES || !existsSync(fallback)) {
    console.error("The 'pg' package is required: npm install --no-save pg");
    process.exit(2);
  }
  pg = createRequire(fallback)("pg");
}
const { Client } = pg;

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is required, e.g. postgres://postgres@127.0.0.1:5432/crudd_test");
  process.exit(2);
}

const sqlDir = (sub) => path.join(root, sub);
const migrations = readdirSync(sqlDir("supabase/migrations")).filter((f) => f.endsWith(".sql")).sort();
const tests = readdirSync(sqlDir("supabase/tests")).filter((f) => f.endsWith(".test.sql")).sort();
const harness = path.join(root, "supabase/tests/00_harness.sql");

function stripTestBlocks(sql) {
  // Remove a leading "-- @no-transaction" marker block if present.
  return sql.replace(/^--\s*@no-transaction[^\n]*\n/, "");
}

async function runFile(client, label, file, { wrapInTransaction = true, rollbackOnSuccess = false } = {}) {
  let sql = stripTestBlocks(readFileSync(file, "utf8"));
  const started = Date.now();
  try {
    if (wrapInTransaction) {
      await client.query("begin");
      await client.query(sql);
      // Test files always roll back: each file is self-contained and repeatable.
      await client.query(rollbackOnSuccess ? "rollback" : "commit");
    } else {
      await client.query(sql);
    }
    console.log(`  ok   ${label} (${Date.now() - started}ms)`);
    return true;
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {
      // ignore
    }
    console.error(`  FAIL ${label}\n       ${err.message}`);
    if (err.position) {
      const pos = Number(err.position);
      const upTo = sql.slice(0, pos).split("\n").length;
      console.error(`       at line ${upTo} of ${path.basename(file)}`);
    }
    if (err.detail) console.error(`       detail: ${err.detail}`);
    if (err.where) console.error(`       where: ${err.where.split("\n")[0]}`);
    return false;
  }
}

const client = new Client({ connectionString: url });
await client.connect();

try {
  if (process.env.RESET_DB === "1") {
    console.log("Resetting schemas (RESET_DB=1)...");
    await client.query(`
      drop schema if exists public cascade; create schema public;
      drop schema if exists auth cascade;
      drop schema if exists storage cascade;
      drop role if exists anon; drop role if exists authenticated;
      drop role if exists service_role; drop role if exists authenticator;
    `);
    await client.query("grant usage on schema public to public; grant create on schema public to public;");
    await client.query("alter schema public owner to current_user;");
  }

  let failed = 0;
  console.log("Harness:");
  if (!(await runFile(client, "00_harness.sql", harness, { wrapInTransaction: false }))) failed += 1;

  console.log("Migrations:");
  // migrations run each in their own transaction; pgcrypto lives in "extensions"
  await client.query("create schema if not exists extensions");
  for (const file of migrations) {
    if (!(await runFile(client, file, sqlDir(`supabase/migrations/${file}`)))) failed += 1;
  }

  console.log("Database tests:");
  for (const file of tests) {
    if (!(await runFile(client, file, sqlDir(`supabase/tests/${file}`), { rollbackOnSuccess: true }))) failed += 1;
  }

  console.log(failed === 0 ? "\nAll database checks passed." : `\n${failed} file(s) failed.`);
  process.exitCode = failed === 0 ? 0 : 1;
} finally {
  await client.end();
}
