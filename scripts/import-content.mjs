#!/usr/bin/env node
/**
 * Import owner-supplied content (BUILD_DIRECTIVE §13: the sample pack uses only
 * real content supplied by the owner).
 *
 * Usage:
 *   node scripts/import-content.mjs --kind sample_pack --file path/to/sample.json
 *   node scripts/import-content.mjs --kind admin_pack  --file path/to/pack.json
 *
 * Reads SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY
 * from the environment (or .env.local).
 *
 * JSON shape:
 *   {
 *     "key": "sample",                // sample_pack only; [a-z0-9-]{2,60}
 *     "title": "...",
 *     "course": "...",
 *     "description": "...",
 *     "cards": [
 *       { "question": "...", "answer": "...", "alternatives": ["..."],
 *         "source": "...", "topic": "...", "reversible": false }
 *     ]
 *   }
 */

import { readFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

function loadEnvLocal() {
  const file = path.resolve(process.cwd(), ".env.local");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    const value = m[2].replace(/^["']|["']$/g, "");
    if (!(m[1] in process.env)) process.env[m[1]] = value;
  }
}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

loadEnvLocal();
const kind = arg("kind");
const file = arg("file");
if (!["sample_pack", "admin_pack"].includes(kind)) fail("--kind must be sample_pack or admin_pack");
if (!file) fail("--file is required");

const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) fail("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not set");

let doc;
try {
  doc = JSON.parse(readFileSync(file, "utf8"));
} catch (err) {
  fail(`could not read JSON: ${err.message}`);
}

// ---- validation (mirrors server rules) ----
const problems = [];
const str = (v) => (typeof v === "string" ? v.trim() : "");
const title = str(doc.title);
const course = str(doc.course);
const description = str(doc.description);
const sampleKey = str(doc.key) || "sample";
if (!title || title.length > 120) problems.push("title must be 1–120 characters");
if (course.length > 120) problems.push("course must be at most 120 characters");
if (description.length > 500) problems.push("description must be at most 500 characters");
if (!Array.isArray(doc.cards) || doc.cards.length === 0) problems.push("cards must be a non-empty array");
if (doc.cards && doc.cards.length > 500) problems.push("at most 500 cards");
if (kind === "sample_pack" && !/^[a-z0-9-]{2,60}$/.test(sampleKey)) problems.push("key must match [a-z0-9-]{2,60}");

const cards = (Array.isArray(doc.cards) ? doc.cards : []).map((raw, i) => {
  const c = {
    question: str(raw?.question),
    answer: str(raw?.answer),
    alternatives: Array.isArray(raw?.alternatives) ? raw.alternatives.map(str).filter(Boolean) : [],
    source: str(raw?.source),
    topic: str(raw?.topic),
    reversible: raw?.reversible === true,
  };
  if (!c.question || c.question.length > 500) problems.push(`card ${i + 1}: question must be 1–500 characters`);
  if (!c.answer || c.answer.length > 120) problems.push(`card ${i + 1}: answer must be 1–120 characters`);
  if (c.alternatives.length > 10) problems.push(`card ${i + 1}: at most 10 alternatives`);
  if (c.source.length > 200) problems.push(`card ${i + 1}: source too long`);
  if (c.topic.length > 80) problems.push(`card ${i + 1}: topic too long`);
  for (const value of [c.question, c.answer, c.source, c.topic, ...c.alternatives]) {
    if (value.includes("|")) problems.push(`card ${i + 1}: fields must not contain "|"`);
  }
  return c;
});
if (problems.length > 0) fail(`invalid content:\n  - ${problems.join("\n  - ")}`);

const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

if (kind === "sample_pack") {
  const { error } = await supabase
    .from("sample_contents")
    .upsert({ key: sampleKey, title, course, description, cards }, { onConflict: "key" });
  if (error) fail(`import failed: ${error.message}`);
  console.log(`sample pack "${sampleKey}" imported: ${cards.length} cards`);
  process.exit(0);
}

// admin_pack: create a library pack with an approved version.
const libraryId = randomUUID();
const versionId = randomUUID();
const snapshot = {
  version: 1,
  pack: { title, course, description },
  cards: cards.map((c, i) => ({
    id: `${libraryId}:${i + 1}`,
    pack_ref: `lib:${libraryId}`,
    type: "text",
    question: c.question,
    answer: c.answer,
    alternatives: c.alternatives,
    source: c.source,
    topic: c.topic,
    reversible: c.reversible,
    image_id: null,
    image_path: null,
  })),
  image_paths: {},
};
const now = new Date().toISOString();
let res = await supabase.from("library_packs").insert({ id: libraryId, hidden: false, updated_at: now });
if (res.error) fail(`creating library pack failed: ${res.error.message}`);
res = await supabase.from("library_versions").insert({ id: versionId, library_pack_id: libraryId, snapshot });
if (res.error) fail(`creating library version failed: ${res.error.message}`);
res = await supabase.from("library_packs").update({ current_version_id: versionId }).eq("id", libraryId);
if (res.error) fail(`publishing library pack failed: ${res.error.message}`);
console.log(`library pack "${title}" published: id=${libraryId} cards=${cards.length}`);
