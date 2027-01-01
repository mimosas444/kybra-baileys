import fs from 'node:fs';
import path from 'node:path';

const AUTH_DIR = process.env.AUTH_DIR || path.join(process.cwd(), 'auth');
let RAW_URL = String(process.env.SUPABASE_URL || '').trim();
RAW_URL = RAW_URL.replace(/\/(rest|auth)\/v1\/?$/i, '').replace(/\/+$/, '');
const URL = RAW_URL;
const KEY = process.env.SUPABASE_SERVICE_KEY || '';
const enabled = Boolean(URL && KEY);

function headers(extra) {
  return Object.assign(
    { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' },
    extra || {}
  );
}

export async function downloadAuth() {
  if (!enabled) { console.log('supabase disabled: missing URL or KEY'); return null; }
  try {
    const r = await fetch(URL + '/rest/v1/wa_auth?k=eq.auth&select=v', { headers: headers() });
    if (!r.ok) {
      console.log('downloadAuth http', r.status, (await r.text()).slice(0, 200));
      return null;
    }
    const rows = await r.json();
    return rows && rows[0] ? rows[0].v : null;
  } catch (e) {
    console.error('downloadAuth failed', e.message);
    return null;
  }
}

export async function uploadAuth(files) {
  if (!enabled) return;
  try {
    const r = await fetch(URL + '/rest/v1/wa_auth?on_conflict=k', {
      method: 'POST',
      headers: headers({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify([{ k: 'auth', v: files, updated_at: new Date().toISOString() }]),
    });
    if (!r.ok) console.log('uploadAuth http', r.status, (await r.text()).slice(0, 200));
    else console.log('auth saved to supabase', Object.keys(files).length, 'files');
  } catch (e) {
    console.error('uploadAuth failed', e.message);
  }
}

const mem = new Map();

export async function getHistory(jid, n) {
  n = n || 8;
  if (!enabled) return (mem.get(jid) || []).slice(-n);
  try {
    const base = URL + '/rest/v1/wa_memory?jid=eq.' + encodeURIComponent(jid);
    let r = await fetch(base + '&select=role,content,created_at&order=created_at.desc&limit=' + n, { headers: headers() });
    if (r.ok) {
      const rows = await r.json();
      return (rows || []).reverse().map((row) => ({ role: row.role, content: row.content, at: Date.parse(row.created_at) || 0 }));
    }
    // ancienne table sans created_at : on retombe sur role,content
    r = await fetch(base + '&select=role,content&order=created_at.desc&limit=' + n, { headers: headers() });
    if (!r.ok) return [];
    const rows = await r.json();
    return (rows || []).reverse();
  } catch (e) {
    return [];
  }
}

export async function pushHistory(jid, role, content) {
  if (!enabled) {
    const list = mem.get(jid) || [];
    list.push({ role, content, at: Date.now() });
    mem.set(jid, list.slice(-20));
    return;
  }
  try {
    await fetch(URL + '/rest/v1/wa_memory', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify([{ jid, role, content, created_at: new Date().toISOString() }]),
    });
  } catch (e) {
    console.error('pushHistory failed', e.message);
  }
}

export async function clearHistory(jid) {
  if (!enabled) { mem.delete(jid); return true; }
  try {
    const r = await fetch(URL + '/rest/v1/wa_memory?jid=eq.' + encodeURIComponent(jid), { method: 'DELETE', headers: headers() });
    return r.ok;
  } catch (e) { console.error('clearHistory failed', e.message); return false; }
}

export async function clearProfile(jid) {
  if (!enabled) return true;
  try {
    const r = await fetch(URL + '/rest/v1/wa_profiles?jid=eq.' + encodeURIComponent(jid), { method: 'DELETE', headers: headers() });
    return r.ok;
  } catch (e) { console.error('clearProfile failed', e.message); return false; }
}

export async function clearAuth() {
  try {
    for (const name of fs.readdirSync(AUTH_DIR)) {
      fs.rmSync(path.join(AUTH_DIR, name), { force: true });
    }
  } catch (e) {}
  if (!enabled) return;
  try {
    await fetch(URL + '/rest/v1/wa_auth?k=eq.auth', { method: 'DELETE', headers: headers() });
  } catch (e) {
    console.error('clearAuth failed', e.message);
  }
}

export async function getProfile(jid) {
  if (!enabled) return [];
  try {
    const r = await fetch(URL + '/rest/v1/wa_profiles?jid=eq.' + encodeURIComponent(jid) + '&select=facts', { headers: headers() });
    if (!r.ok) { console.log('getProfile http', r.status); return []; }
    const rows = await r.json();
    return rows && rows[0] && Array.isArray(rows[0].facts) ? rows[0].facts : [];
  } catch (e) { console.error('getProfile failed', e.message); return []; }
}

export async function saveProfile(jid, facts) {
  if (!enabled || !Array.isArray(facts) || !facts.length) return;
  try {
    const r = await fetch(URL + '/rest/v1/wa_profiles?on_conflict=jid', {
      method: 'POST',
      headers: headers({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify([{ jid, facts: facts.slice(-25), updated_at: new Date().toISOString() }]),
    });
    if (!r.ok) console.log('saveProfile http', r.status, (await r.text()).slice(0, 200));
  } catch (e) { console.error('saveProfile failed', e.message); }
}

// --- taches planifiees (rappels, marqueurs de publication) stockees dans wa_memory ---
const localTasks = new Map();

export async function saveTask(task) {
  if (!task || !task.id) return false;
  localTasks.set(task.id, task);
  if (!enabled) return true;
  try {
    await fetch(URL + '/rest/v1/wa_memory?jid=eq.' + encodeURIComponent('task:' + task.id), { method: 'DELETE', headers: headers() });
    const r = await fetch(URL + '/rest/v1/wa_memory', {
      method: 'POST',
      headers: headers({ Prefer: 'return=minimal' }),
      body: JSON.stringify([{ jid: 'task:' + task.id, role: 'task', content: JSON.stringify(task) }]),
    });
    if (!r.ok) { console.log('saveTask http', r.status, (await r.text()).slice(0, 160)); return false; }
    return true;
  } catch (e) { console.error('saveTask failed', e.message); return false; }
}

export async function listTasks() {
  if (!enabled) return Array.from(localTasks.values());
  try {
    const r = await fetch(URL + '/rest/v1/wa_memory?role=eq.task&select=jid,content&limit=500', { headers: headers() });
    if (!r.ok) return Array.from(localTasks.values());
    const rows = await r.json();
    const dbRows = (rows || []).map((row) => { try { return JSON.parse(row.content); } catch (e) { return null; } }).filter(Boolean);
    const seen = new Set(dbRows.map((t) => t && t.id));
    for (const t of localTasks.values()) if (t && !seen.has(t.id)) dbRows.push(t);
    return dbRows;
  } catch (e) { return Array.from(localTasks.values()); }
}

export async function removeTask(id) {
  localTasks.delete(id);
  if (!enabled) return;
  try {
    await fetch(URL + '/rest/v1/wa_memory?jid=eq.' + encodeURIComponent('task:' + id), { method: 'DELETE', headers: headers() });
  } catch (e) { console.error('removeTask failed', e.message); }
}

// --- petit magasin cle/valeur (version annoncee, drapeaux) ---
const kvMem = new Map();

export async function getKV(key) {
  if (!enabled) return kvMem.has(key) ? kvMem.get(key) : null;
  try {
    const r = await fetch(URL + '/rest/v1/wa_memory?jid=eq.' + encodeURIComponent('kv:' + key) + '&select=content&limit=1', { headers: headers() });
    if (!r.ok) return kvMem.has(key) ? kvMem.get(key) : null;
    const rows = await r.json();
    if (!rows || !rows[0]) return null;
    try { return JSON.parse(rows[0].content).v; } catch (e) { return rows[0].content; }
  } catch (e) { return kvMem.has(key) ? kvMem.get(key) : null; }
}

export async function setKV(key, value) {
  kvMem.set(key, value);
  if (!enabled) return;
  try {
    await fetch(URL + '/rest/v1/wa_memory?jid=eq.' + encodeURIComponent('kv:' + key), { method: 'DELETE', headers: headers() });
    await fetch(URL + '/rest/v1/wa_memory', {
      method: 'POST',
      headers: headers({ Prefer: 'return=minimal' }),
      body: JSON.stringify([{ jid: 'kv:' + key, role: 'kv', content: JSON.stringify({ v: value }) }]),
    });
  } catch (e) { console.error('setKV failed', e.message); }
}

// --- quotas quotidiens par utilisateur (images, tokens, notes vocales) ---
export async function getUsage(day, id) {
  try {
    const v = await getKV('usage:' + day + ':' + id);
    if (v && typeof v === 'object') return { tokens: Number(v.tokens) || 0, images: Number(v.images) || 0, voices: Number(v.voices) || 0 };
  } catch (e) {}
  return { tokens: 0, images: 0, voices: 0 };
}

export async function bumpUsage(day, id, field, n) {
  const u = await getUsage(day, id);
  u[field] = (Number(u[field]) || 0) + (Number(n) || 0);
  await setKV('usage:' + day + ':' + id, u);
  return u;
}
