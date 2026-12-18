import express from 'express';
import QRCode from 'qrcode';
import pino from 'pino';
import fs from 'node:fs';
import path from 'node:path';
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
} from 'baileys';
import { aiReply, aiFacts, aiErrors, aiState } from './ai.js';
import { downloadAuth, uploadAuth, getHistory, pushHistory, clearAuth, getProfile, saveProfile } from './store.js';
import { handleCommand, moderateGroup, sendOwnerCard, sendMenu, sendChannel, startFeatures, botAdmin, moderationOff, stats as featureStats } from './features.js';

const PORT = process.env.PORT || 3000;
const AUTH_DIR = process.env.AUTH_DIR || path.join(process.cwd(), 'auth');
const PHONE = (process.env.WA_PHONE || '').replace(/\D/g, '');
const PAIR_SECRET = process.env.PAIR_SECRET || '';
const OWNER_PHONE = (process.env.OWNER_PHONE || '50935196415').replace(/\D/g, '');
const OWNER_NAME = process.env.OWNER_NAME || 'Kenny';
const EMOJIS = ['', '', '', '', 'a', '', ''];
const contactIds = new Set();
const knownJids = new Set();
const statuses = new Map();
const groupIntro = [];
let lastStatusPosted = '';
let lastStatusTry = 0;

const recent = [];
let sock = null;
let lastQr = null;
let starting = false;
let pairingCode = null;

fs.mkdirSync(AUTH_DIR, { recursive: true });

async function backupAuth() {
  try {
    const files = {};
    for (const name of fs.readdirSync(AUTH_DIR)) {
      const p = path.join(AUTH_DIR, name);
      if (fs.statSync(p).isFile()) files[name] = fs.readFileSync(p, 'utf8');
    }
    await uploadAuth(files);
  } catch (e) {
    console.error('backup auth failed', e.message);
  }
}

async function restoreAuth() {
  if (fs.existsSync(path.join(AUTH_DIR, 'creds.json'))) return;
  const files = await downloadAuth();
  if (!files) return;
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(AUTH_DIR, name), content);
  }
  console.log('session restored from Supabase');
}

async function clearSession() {
  try {
    for (const name of fs.readdirSync(AUTH_DIR)) {
      fs.rmSync(path.join(AUTH_DIR, name), { force: true });
    }
  } catch (e) {}
  try {
    await clearAuth();
  } catch (e) {}
}

async function start() {
  if (starting) return;
  starting = true;
  try {
    if (sock) {
      try { sock.end(undefined); } catch (e) {}
      sock = null;
      await new Promise((r) => setTimeout(r, 1500));
    }
    await restoreAuth();
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const { version } = await fetchLatestBaileysVersion();
    console.log('wa version', version && version.join('.'));

    sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: 'silent' }),
      printQRInTerminal: false,
      markOnlineOnConnect: false,
      browser: ['Kybra', 'Chrome', '1.0.0'],
    });

    let backupTimer = null;
    const scheduleBackup = () => {
      if (backupTimer) clearTimeout(backupTimer);
      backupTimer = setTimeout(() => { backupAuth(); }, 1500);
    };

    sock.ev.on('creds.update', async () => {
      await saveCreds();
      scheduleBackup();
    });

    sock.ev.on('connection.update', async (u) => {
      const { connection, lastDisconnect, qr } = u;
      if (qr) {
        lastQr = qr;
        const registered = sock && sock.authState && sock.authState.creds && sock.authState.creds.registered;
        if (!registered && PHONE && !pairingCode) {
          try {
            pairingCode = await sock.requestPairingCode(PHONE);
            console.log('PAIRING CODE:', String(pairingCode).match(/.{1,4}/g).join('-'));
          } catch (e) {
            console.error('auto pair failed', e.message);
          }
        }
      }
      if (connection === 'open') {
        console.log('connected as', sock.user && sock.user.id);
        lastQr = null;
        pairingCode = null;
        await saveCreds();
        setTimeout(() => { backupAuth(); }, 2000);
        startFeatures(() => sock, aiReply);
      }
      if (connection === 'close') {
        const code =
          lastDisconnect && lastDisconnect.error && lastDisconnect.error.output
            ? lastDisconnect.error.output.statusCode
            : undefined;
        console.log('connection closed, code', code);
        if (code === DisconnectReason.loggedOut || code === DisconnectReason.connectionReplaced) {
          clearSession().finally(() => {
            starting = false;
            setTimeout(() => start().catch((e) => console.error('restart failed', e.message)), 3000);
          });
          return;
        }
        starting = false;
        setTimeout(() => start().catch((e) => console.error('restart failed', e.message)), 3000);
        return;
      }
    });

    sock.ev.on('call', async (calls) => {
      for (const c of calls || []) {
        if (c.status !== 'offer') continue;
        try {
          await sock.rejectCall(c.id, c.from);
          note('call rejected ' + c.from);
        } catch (e) { note('call reject failed ' + e.message); }
      }
    });

    sock.ev.on('contacts.upsert', (cs) => {
      for (const c of cs || []) if (c && c.id && c.id.endsWith('@s.whatsapp.net')) contactIds.add(c.id);
    });
    sock.ev.on('contacts.update', (cs) => {
      for (const c of cs || []) if (c && c.id && c.id.endsWith('@s.whatsapp.net')) contactIds.add(c.id);
    });

    sock.ev.on('groups.upsert', async (groups) => {
      for (const g of groups || []) {
        try {
          const text = 'Salut la team, Kybra au rapport. Taguez-moi avec @ quand vous avez besoin de moi.';
          await sock.sendMessage(g.id, { text });
          groupIntro.push(g.id);
          note('group intro ' + g.id);
        } catch (e) { note('group intro failed ' + e.message); }
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      console.log('upsert', type, messages.length);
      if (type !== 'notify' && type !== 'append') return;
      for (const msg of messages) {
        if (type === 'append') {
          const ts = Number(msg.messageTimestamp || 0) * 1000;
          if (!ts || Date.now() - ts > 180000) continue;
        }
        try {
          await handleMessage(msg);
        } catch (e) {
          console.error('message error', e.message);
        }
      }
    });
  } finally {
    setTimeout(() => { starting = false; }, 1000);
  }
}

const lastReply = new Map();
const msgCount = new Map();
const groupCache = new Map();

async function groupInfo(jid) {
  const hit = groupCache.get(jid);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit;
  try {
    const md = await sock.groupMetadata(jid);
    const info = { name: md.subject || '', members: (md.participants || []).length, at: Date.now() };
    groupCache.set(jid, info);
    return info;
  } catch (e) {
    note('group metadata failed ' + e.message);
    return hit || { name: '', members: 0, at: Date.now() };
  }
}

function extractQuoted(msg) {
  const m = msg.message || {};
  const ext = m.extendedTextMessage || m.imageMessage || m.videoMessage || m.documentMessage || {};
  const ci = ext.contextInfo;
  if (!ci || !ci.quotedMessage) return null;
  const q = ci.quotedMessage;
  const t =
    q.conversation ||
    (q.extendedTextMessage && q.extendedTextMessage.text) ||
    (q.imageMessage && q.imageMessage.caption) ||
    (q.videoMessage && q.videoMessage.caption) ||
    '';
  const author = ci.participant ? String(ci.participant).split('@')[0].split(':')[0] : '';
  return { text: String(t).slice(0, 700), author };
}

function extractText(msg) {
  const m = msg.message || {};
  return (
    m.conversation ||
    (m.extendedTextMessage && m.extendedTextMessage.text) ||
    (m.imageMessage && m.imageMessage.caption) ||
    (m.videoMessage && m.videoMessage.caption) ||
    ''
  );
}

function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

function humanDelay(text, reply) {
  const n = (text || '').length + Math.floor((reply || '').length / 2);
  let base = 1800;
  if (n > 140) base = 3800;
  else if (n > 60) base = 2900;
  else if (n > 25) base = 2200;
  return base + Math.floor(Math.random() * 700);
}
function note(m) { recent.push(new Date().toISOString() + ' ' + m); if (recent.length > 25) recent.shift(); }

async function reactTo(jid, key, emoji) {
  try {
    await sock.sendMessage(jid, { react: { text: emoji, key } });
  } catch (e) {
    note('react failed ' + e.message);
  }
}

async function handleMessage(msg) {
  const jid = msg.key.remoteJid || '';
  console.log('incoming', jid, 'fromMe=' + msg.key.fromMe, 'type=' + Object.keys(msg.message || {}).join(','));
  if (!jid) return;
  if (jid.endsWith('@newsletter')) return;

  if (jid === 'status@broadcast') {
    const who = msg.key.participant || '';
    if (who) {
      const list = statuses.get(who) || [];
      list.unshift({ id: msg.key.id, ts: Date.now() });
      statuses.set(who, list.slice(0, 10));

    }
    return;
  }

  if (msg.key.fromMe) return;

  const isGroup = jid.endsWith('@g.us');
  const quoted = extractQuoted(msg);
  const meNum = String((sock.user && sock.user.id) || '').split('@')[0].split(':')[0];
  const meLid = String((sock.user && sock.user.lid) || '').split('@')[0].split(':')[0];
  const text = extractText(msg).trim();
  if (!text) return;
  const sender = msg.key.participant || jid;
  const pushName = msg.pushName || '';

  if (isGroup) {
    try {
      const moderated = await moderateGroup({ sock, msg, jid, text, sender, pushName });
      if (moderated) return;
    } catch (e) { note('moderation failed ' + e.message); }
  }

  if (isGroup) {
    const ext =
      (msg.message || {}).extendedTextMessage ||
      (msg.message || {}).imageMessage ||
      (msg.message || {}).videoMessage ||
      {};
    const mentioned = (ext.contextInfo && ext.contextInfo.mentionedJid) || [];
    const called = mentioned.some((j) => {
      const id = String(j).split('@')[0].split(':')[0];
      return id === meNum || (meLid && id === meLid);
    }) || /\bkybra\b/i.test(text);
    const quotedMe = quoted && quoted.author && (quoted.author === meNum || (meLid && quoted.author === meLid));
    if (!called && !quotedMe) {
      if (Math.random() < 0.03) await reactTo(jid, msg.key, pick(EMOJIS));
      return;
    }
  } else {
    knownJids.add(jid);
  }

  try {
    const handled = await handleCommand({ sock, msg, jid, isGroup, text, sender, pushName });
    if (handled) return;
  } catch (e) { note('command failed ' + e.message); }

  const now = Date.now();
  if (now - (lastReply.get(jid) || 0) < 2000) return;
  lastReply.set(jid, now);

  try {
    try { await sock.readMessages([msg.key]); } catch (e) { note('read receipt failed ' + e.message); }

    if (/statut|status/i.test(text)) {
      const mine = statuses.get(jid) || [];
      if (mine.length) {
        for (const st of mine.slice(0, 3)) {
          try {
            await sock.sendMessage('status@broadcast', { react: { text: pick(EMOJIS), key: { remoteJid: 'status@broadcast', id: st.id, participant: jid } } }, { statusJidList: [jid] });
          } catch (e) { note('status react failed ' + e.message); }
        }
        note('status reacted for ' + jid);
      }
    }

    await sock.sendPresenceUpdate('composing', jid);
    const history = await getHistory(jid, 16);
    console.log('ai call', jid, text.slice(0, 40));
    const facts = await getProfile(jid);
    const ginfo = isGroup ? await groupInfo(jid) : { name: '', members: 0 };
    const meta = {
      userName: msg.pushName || '',
      isGroup,
      groupName: ginfo.name,
      members: ginfo.members,
      quoted,
      facts,
      now: new Date().toLocaleString('fr-FR', { timeZone: 'America/Port-au-Prince', dateStyle: 'full', timeStyle: 'short' }),
      admin: isGroup ? await botAdmin(sock, jid) : false,
      modOff: isGroup ? moderationOff(jid) : false,
    };
    let reply = await aiReply(history, text, meta);
    if (!reply) {
      recent.push(new Date().toISOString() + ' ai null for ' + jid);
      if (recent.length > 15) recent.shift();
      return;
    }
    const tokens = {
      card: /\[\[CARD\]\]/i.test(reply),
      menu: /\[\[MENU\]\]/i.test(reply),
      channel: /\[\[CHANNEL\]\]/i.test(reply),
    };
    reply = String(reply).replace(/\[\[(CARD|MENU|CHANNEL)\]\]/gi, '').replace(/\n{2,}/g, '\n').trim();
    const wait = humanDelay(text, reply);
    await new Promise((r) => setTimeout(r, wait));
    if (reply) await sock.sendMessage(jid, { text: reply }, isGroup ? { quoted: msg } : undefined);
    if (tokens.card) await sendOwnerCard(sock, jid, isGroup ? msg : null).catch((e) => note('card failed ' + e.message));
    if (tokens.menu) await sendMenu(sock, jid, isGroup ? msg : null).catch((e) => note('menu failed ' + e.message));
    if (tokens.channel) await sendChannel(sock, jid, isGroup ? msg : null).catch((e) => note('channel failed ' + e.message));
    if (!reply && !tokens.card && !tokens.menu && !tokens.channel) return;
    if (!isGroup && Math.random() < 0.15) await reactTo(jid, msg.key, pick(EMOJIS));
    console.log('replied', jid, reply.length);
    recent.push(new Date().toISOString() + ' replied ' + jid + ' ' + reply.length);
    await pushHistory(jid, 'user', text);
    if (reply) await pushHistory(jid, 'assistant', reply);
    const seen = (msgCount.get(jid) || 0) + 1;
    msgCount.set(jid, seen);
    if (seen % 4 === 0) {
      try {
        const fresh = await aiFacts(facts, history, text);
        if (fresh && fresh.length) {
          const merged = Array.from(new Set((facts || []).concat(fresh))).slice(-25);
          await saveProfile(jid, merged);
          note('memory saved ' + jid + ' +' + fresh.length);
        }
      } catch (e) { note('memory failed ' + e.message); }
    }
  } catch (e) {
    recent.push(new Date().toISOString() + ' reply failed ' + e.message);
    if (recent.length > 15) recent.shift();
    console.error('reply failed', e.message);
  }
}

async function dailyStatus() {
  try {
    if (!sock || !sock.user) return;
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    if (lastStatusPosted === today) return;
    if (now.getTime() - lastStatusTry < 30 * 60 * 1000) return;
    lastStatusTry = now.getTime();
    const targets = Array.from(contactIds).concat(Array.from(knownJids)).slice(0, 300);
    if (!targets.length) { note('status skipped: no contacts yet'); return; }
    let text = null;
    let imageUrl = null;
    try {
      const page = 1 + Math.floor(Math.random() * 60);
      const r = await fetch('https://api.artic.edu/api/v1/artworks/search?q=painting&fields=title,artist_display,image_id&limit=1&page=' + page);
      if (r.ok) {
        const j = await r.json();
        const d = j.data && j.data[0];
        if (d && d.image_id) {
          imageUrl = 'https://www.artic.edu/iiif/2/' + d.image_id + '/full/843,/0/default.jpg';
          text = (d.title || 'Oeuvre du jour') + ' - ' + String(d.artist_display || '').split('\n')[0] + ' ';
        }
      }
    } catch (e) { note('art fetch failed ' + e.message); }
    if (!text) {
      text = await aiReply([], 'Donne une seule citation courte et inspirante, sans guillemets, avec son auteur sur la meme ligne.');
      if (text) text = text.slice(0, 300);
    }
    if (!text) { note('status skipped: no content'); return; }
    if (imageUrl) {
      await sock.sendMessage('status@broadcast', { image: { url: imageUrl }, caption: text }, { statusJidList: targets });
    } else {
      await sock.sendMessage('status@broadcast', { text }, { statusJidList: targets });
    }
    lastStatusPosted = today;
    note('status posted ' + today);
  } catch (e) {
    note('status failed ' + e.message);
  }
}

const app = express();

app.get('/', (req, res) => res.json({ service: 'kybra-baileys', ok: true }));

app.get('/diag', (req, res) => {
  if (PAIR_SECRET && req.query.secret !== PAIR_SECRET) return res.status(401).json({ error: 'unauthorized' });
  res.json({
    connected: Boolean(sock && sock.user),
    userId: sock && sock.user ? sock.user.id : null,
    aiErrors,
    aiState,
    owner: 'configured',
    contacts: contactIds.size,
    groupIntro: groupIntro.length,
    lastStatusPosted,
    features: featureStats,
    recent,
    uptime: Math.round(process.uptime()),
  });
});

app.get('/dbcheck', async (req, res) => {
  const raw = String(process.env.SUPABASE_URL || '').trim();
  const key = process.env.SUPABASE_SERVICE_KEY || '';
  const base = raw.replace(/\/(rest|auth)\/v1\/?$/i, '').replace(/\/+$/, '');
  const out = {
    rawLength: raw.length,
    trailingSlash: /\/$/.test(raw),
    hasRestV1: /\/rest\/v1/i.test(raw),
    keySet: Boolean(key),
    keyKind: key.startsWith('sb_secret') ? 'secret-new' : key.startsWith('eyJ') ? 'legacy-jwt' : key ? 'other' : 'none',
    base: base,
  };
  const h = { apikey: key, Authorization: 'Bearer ' + key };
  if (base && key) {
    try {
      const root = await fetch(base + '/rest/v1/', { headers: h });
      out.openapi = root.status;
      if (root.ok) {
        const j = await root.json();
        out.tables = Object.keys(j.paths || {}).slice(0, 12);
      }
    } catch (e) { out.openapi = 'error:' + e.message; }
    for (const t of ['wa_auth', 'wa_profiles']) {
      try {
        const r = await fetch(base + '/rest/v1/' + t + '?select=*&limit=1', { headers: h });
        out[t] = r.status;
        if (!r.ok) out[t + 'Body'] = (await r.text()).slice(0, 160);
      } catch (e) { out[t] = 'error:' + e.message; }
    }
  }
  res.json(out);
});
app.get('/health', (req, res) => {
  res.json({
    ok: true,
    connected: Boolean(sock && sock.user),
    pairingPending: Boolean(lastQr),
    uptime: Math.round(process.uptime()),
    registered: Boolean(sock && sock.authState && sock.authState.creds && sock.authState.creds.registered),
    ts: Date.now(),
  });
});

app.get('/pair', async (req, res) => {
  if (PAIR_SECRET && req.query.secret !== PAIR_SECRET) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  if (!sock) return res.status(503).json({ error: 'socket not ready, retry in 10s' });
  if (sock.authState && sock.authState.creds && sock.authState.creds.registered) {
    return res.json({ registered: true, connected: Boolean(sock.user) });
  }
  if (!PHONE) return res.status(400).json({ error: 'WA_PHONE missing' });
  if (!pairingCode && !lastQr) {
    return res.status(503).json({ error: 'socket not ready for pairing, retry in 10s' });
  }
  try {
    if (!pairingCode) {
      pairingCode = await sock.requestPairingCode(PHONE);
    }
    const formatted = String(pairingCode).match(/.{1,4}/g).join('-');
    res.json({ code: formatted, phone: PHONE, ready: Boolean(lastQr) });
  } catch (e) {
    console.error('pairing failed', e.message);
    res.status(500).json({ error: e.message });
  }
});


const QR_PAGE = (secret) => `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kybra appairage</title>
<style>body{background:#0b0b0b;color:#eee;font-family:system-ui;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;margin:0}
#box{background:#fff;padding:12px;border-radius:12px;width:300px;height:300px;display:flex;align-items:center;justify-content:center}
img{width:276px;height:276px;image-rendering:pixelated}
h1{font-size:18px;font-weight:500;margin:0 0 14px}p{font-size:13px;opacity:.6;margin:12px 0 0;text-align:center}</style></head>
<body><h1>Scan WhatsApp</h1><div id="box"><img id="i" alt="QR"></div><p id="st">chargement...</p>
<script>
var S = ${JSON.stringify(String(secret || ''))};
var base = '/qr.png?secret=' + encodeURIComponent(S);
function tick(){
  var img = document.getElementById('i');
  img.onload = function(){ document.getElementById('st').textContent = 'a jour ' + new Date().toLocaleTimeString(); };
  img.onerror = function(){ document.getElementById('st').textContent = 'QR indisponible, nouvelle tentative...'; };
  img.src = base + '&t=' + Date.now();
}
tick(); setInterval(tick, 3000);
</script></body></html>`;

async function qrPng(req, res) {
  if (PAIR_SECRET && req.query.secret !== PAIR_SECRET) return res.status(401).end();
  if (!lastQr) return res.status(404).end();
  try {
    const buf = await QRCode.toBuffer(lastQr, { type: 'png', width: 552, margin: 1 });
    res.type('png').set('Cache-Control', 'no-store').send(buf);
  } catch (e) {
    console.error('qr render failed', e.message);
    res.status(500).end();
  }
}

app.get('/qr.png', qrPng);

app.get('/qrjson', (req, res) => {
  if (PAIR_SECRET && req.query.secret !== PAIR_SECRET) return res.status(401).json({ error: 'unauthorized' });
  const registered = Boolean(sock && sock.authState && sock.authState.creds && sock.authState.creds.registered);
  res.json({ qr: lastQr, registered, connected: Boolean(sock && sock.user) });
});

app.get('/qr', (req, res) => {
  if (PAIR_SECRET && req.query.secret !== PAIR_SECRET) return res.status(401).send('unauthorized');
  res.type('html').send(QR_PAGE(req.query.secret || ''));
});

app.get('/code', (req, res) => {
  if (PAIR_SECRET && req.query.secret !== PAIR_SECRET) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  if (!pairingCode) return res.status(404).json({ error: 'no code yet' });
  res.json({ code: String(pairingCode).match(/.{1,4}/g).join('-'), phone: PHONE });
});

app.get('/reset', async (req, res) => {
  if (PAIR_SECRET && req.query.secret !== PAIR_SECRET) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  pairingCode = null;
  lastQr = null;
  await clearSession();
  res.json({ ok: true, cleared: true });
});

app.listen(PORT, () => console.log('listening on', PORT));

start().catch((e) => {
  console.error('start failed', e);
});
