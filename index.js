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
import { aiReply, aiErrors, aiState } from './ai.js';
import { downloadAuth, uploadAuth, getHistory, pushHistory, clearAuth } from './store.js';

const PORT = process.env.PORT || 3000;
const AUTH_DIR = process.env.AUTH_DIR || path.join(process.cwd(), 'auth');
const PHONE = (process.env.WA_PHONE || '').replace(/\D/g, '');
const PAIR_SECRET = process.env.PAIR_SECRET || '';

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

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      console.log('upsert', type, messages.length);
      if (type !== 'notify') return;
      for (const msg of messages) {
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

async function handleMessage(msg) {
  const jid = msg.key.remoteJid || '';
  console.log('incoming', jid, 'fromMe=' + msg.key.fromMe, 'type=' + Object.keys(msg.message || {}).join(','));
  if (msg.key.fromMe) return;
  if (!jid) return;
  if (jid === 'status@broadcast' || jid.endsWith('@g.us') || jid.endsWith('@newsletter')) return;
  const text = extractText(msg).trim();
  if (!text) return;
  const now = Date.now();
  if (now - (lastReply.get(jid) || 0) < 2000) return;
  lastReply.set(jid, now);

  try {
    await sock.sendPresenceUpdate('composing', jid);
    const history = await getHistory(jid, 8);
    console.log('ai call', jid, text.slice(0, 40));
    const reply = await aiReply(history, text);
    if (!reply) {
      recent.push(new Date().toISOString() + ' ai null for ' + jid);
      if (recent.length > 15) recent.shift();
      return;
    }
    await sock.sendMessage(jid, { text: reply });
    console.log('replied', jid, reply.length);
    recent.push(new Date().toISOString() + ' replied ' + jid + ' ' + reply.length);
    await pushHistory(jid, 'user', text);
    await pushHistory(jid, 'assistant', reply);
  } catch (e) {
    recent.push(new Date().toISOString() + ' reply failed ' + e.message);
    if (recent.length > 15) recent.shift();
    console.error('reply failed', e.message);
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
    recent,
    uptime: Math.round(process.uptime()),
  });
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
