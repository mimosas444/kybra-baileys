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
    const q =
      URL +
      '/rest/v1/wa_memory?jid=eq.' +
      encodeURIComponent(jid) +
      '&select=role,content&order=created_at.desc&limit=' +
      n;
    const r = await fetch(q, { headers: headers() });
    if (!r.ok) return [];
    const rows = await r.json();
    return rows.reverse();
  } catch (e) {
    return [];
  }
}

export async function pushHistory(jid, role, content) {
  if (!enabled) {
    const list = mem.get(jid) || [];
    list.push({ role, content });
    mem.set(jid, list.slice(-20));
    return;
  }
  try {
    await fetch(URL + '/rest/v1/wa_memory', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify([{ jid, role, content }]),
    });
  } catch (e) {
    console.error('pushHistory failed', e.message);
  }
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
