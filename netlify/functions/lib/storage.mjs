import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STORAGE_DIR = path.dirname(fileURLToPath(import.meta.url));

// Dual storage adapter:
// 1. Production (Netlify) or when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set -> Supabase Postgres REST API
// 2. Local dev fallback (when Supabase env vars are not set yet) -> local JSON file store (zero native deps)

function hasSupabaseConfig() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

async function supabaseFetch(endpoint, options = {}) {
  const baseUrl = new URL(process.env.SUPABASE_URL.trim()).origin;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY.trim();
  const headers = {
    apikey: key,
    'Content-Type': 'application/json',
    ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}),
    ...(options.headers || {}),
  };
  const res = await fetch(`${baseUrl}/rest/v1/${endpoint}`, {
    ...options,
    headers,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Supabase error (${res.status}): ${text}`);
  }
  return text ? JSON.parse(text) : null;
}

// Local JSON fallback for instant offline preview before pasting Supabase keys
const LOCAL_DB_PATH = path.resolve(STORAGE_DIR, '..', '..', '..', 'data', 'local-db.json');

function readLocalDb() {
  try {
    if (!fs.existsSync(LOCAL_DB_PATH)) {
      return { attempts: [], violations: [] };
    }
    return JSON.parse(fs.readFileSync(LOCAL_DB_PATH, 'utf8'));
  } catch {
    return { attempts: [], violations: [] };
  }
}

function writeLocalDb(data) {
  fs.mkdirSync(path.dirname(LOCAL_DB_PATH), { recursive: true });
  fs.writeFileSync(LOCAL_DB_PATH, JSON.stringify(data, null, 2));
}

export function getStorageMode() {
  return hasSupabaseConfig() ? 'supabase' : 'local-json';
}

export async function getPaperCompletionStats() {
  if (hasSupabaseConfig()) {
    const rows = await supabaseFetch('attempts?select=paper_id,score&status=eq.submitted');
    const map = {};
    for (const r of rows || []) {
      if (!map[r.paper_id]) map[r.paper_id] = { attemptsCount: 0, bestScore: null };
      map[r.paper_id].attemptsCount += 1;
      const sc = Number(r.score);
      if (map[r.paper_id].bestScore === null || sc > map[r.paper_id].bestScore) {
        map[r.paper_id].bestScore = sc;
      }
    }
    return map;
  }

  const db = readLocalDb();
  const map = {};
  for (const r of db.attempts) {
    if (r.status !== 'submitted') continue;
    if (!map[r.paper_id]) map[r.paper_id] = { attemptsCount: 0, bestScore: null };
    map[r.paper_id].attemptsCount += 1;
    const sc = Number(r.score);
    if (map[r.paper_id].bestScore === null || sc > map[r.paper_id].bestScore) {
      map[r.paper_id].bestScore = sc;
    }
  }
  return map;
}

export async function createAttempt(record) {
  if (hasSupabaseConfig()) {
    await supabaseFetch('attempts', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify(record),
    });
    return record;
  }
  const db = readLocalDb();
  db.attempts.push(record);
  writeLocalDb(db);
  return record;
}

export async function getAttemptById(id) {
  if (hasSupabaseConfig()) {
    const rows = await supabaseFetch(`attempts?id=eq.${encodeURIComponent(id)}&limit=1`);
    return rows?.[0] || null;
  }
  const db = readLocalDb();
  return db.attempts.find((a) => a.id === id) || null;
}

export async function updateAttempt(id, patch) {
  if (hasSupabaseConfig()) {
    await supabaseFetch(`attempts?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify(patch),
    });
    return;
  }
  const db = readLocalDb();
  const idx = db.attempts.findIndex((a) => a.id === id);
  if (idx !== -1) {
    db.attempts[idx] = { ...db.attempts[idx], ...patch };
    writeLocalDb(db);
  }
}

export async function deleteAttempt(id) {
  if (hasSupabaseConfig()) {
    await supabaseFetch(`attempts?id=eq.${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Prefer: 'return=minimal' },
    });
    return;
  }
  const db = readLocalDb();
  db.attempts = db.attempts.filter((a) => a.id !== id);
  db.violations = db.violations.filter((v) => v.attempt_id !== id);
  writeLocalDb(db);
}

export async function listAttemptsSummary() {
  if (hasSupabaseConfig()) {
    const cols = [
      'id', 'paper_id', 'paper_title', 'day_number', 'exam_type',
      'student_name', 'shift_label', 'started_at', 'submitted_at',
      'duration_minutes', 'time_taken_sec', 'status', 'auto_submit_reason',
      'score', 'max_score', 'right_count', 'wrong_count', 'unattempted_count',
      'true_score', 'lucky_score', 'simulated_mains_score', 'violation_count',
    ].join(',');
    return (await supabaseFetch(`attempts?select=${cols}&order=started_at.desc`)) || [];
  }
  const db = readLocalDb();
  return [...db.attempts]
    .sort((a, b) => new Date(b.started_at) - new Date(a.started_at))
    .map(({ answers_json, analytics_json, ...rest }) => rest);
}

export async function addViolation(record) {
  if (hasSupabaseConfig()) {
    await supabaseFetch('violations', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify(record),
    });
    return;
  }
  const db = readLocalDb();
  db.violations.push({ id: db.violations.length + 1, ...record });
  writeLocalDb(db);
}

export async function getViolationsForAttempt(attemptId) {
  if (hasSupabaseConfig()) {
    return (
      (await supabaseFetch(
        `violations?attempt_id=eq.${encodeURIComponent(attemptId)}&order=occurred_at.asc`
      )) || []
    );
  }
  const db = readLocalDb();
  return db.violations
    .filter((v) => v.attempt_id === attemptId)
    .sort((a, b) => new Date(a.occurred_at) - new Date(b.occurred_at));
}
