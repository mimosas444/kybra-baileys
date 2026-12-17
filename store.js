const fs = require('fs');
const path = require('path');
const AUTH_DIR = process.env.AUTH_DIR || path.join(process.cwd(), 'auth');

const URL = process.env.SUPABASE_URL || '';
const KEY = process.env.SUPABASE_SERVICE_KEY || '';
const enabled = Boolean(URL && KEY);

function headers(extra) {
  return Object.assign(
    { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' },
    extra || {}
  );
}

async function downloadAuth() {
  if (!enabled) return null;
  try {
    const r = await fetch(URL + '/rest/v1/wa_auth?k=eq.auth&select=v', { headers: headers() });
    if (!r.ok) return null;
    const rows = await r.json();
    return rows && rows[0] ? rows[0].v : null;
  } catch (e) {
    console.error('downloadAuth failed', e.message);
    return null;
  }
}

async function uploadAuth(files) {
  if (!enabled) return;
  try {
    await fetch(URL + '/rest/v1/wa_auth', {
      method: 'POST',
      headers: headers({ Prefer: 'resolution=merge-duplicates' }),
      body: JSON.stringify([{ k: 'auth', v: files, updated_at: new Date().toISOString() }]),
    });
  } catch (e) {
    console.error('uploadAuth failed', e.message);
  }
}

const mem = new Map();

async function getHistory(jid, n) {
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

async function pushHistory(jid, role, content) {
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

async function clearAuth() {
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

module.exports = { downloadAuth, uploadAuth, getHistory, pushHistory, clearAuth };
