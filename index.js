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
import { aiReply, aiFacts, aiExtractAction, aiErrors, aiState, respectGuard } from './ai.js';
import { downloadAuth, uploadAuth, getHistory, pushHistory, clearAuth, getProfile, saveProfile, getKV, setKV, getUsage, bumpUsage } from './store.js';
import {
  handleCommand, moderateGroup, startFeatures, botAdmin, moderationOff, confirmPending, hasPending,
  saveIncomingSticker, replyWithSticker, stats as featureStats, applyGroupConfig, proposePoll, proposeEvent, stampPending,
  resolveGroup, getGroupConfig, sendAnnouncement, rememberMessage, onParticipantsUpdate,
  adminStatusMap, generateAndSendImage, imageDiag, publishStatusVideo,
} from './features.js';
import { generateAndSendVoice, transcribeVoice, voiceDiag } from './voice.js';
import { VERSION, OWNER_NAME, OWNER_PHONE, OWNER_PHONES, WEBNOTE_URL, DAILY_TOKEN_LIMIT } from './config.js';
import { sendCarouselForQuery, richStats } from './rich.js';
import { maybeContextSticker, sendEmotionStickerNow, stickerStats } from './stickers.js';
import { tsMsOf, fmtShort, fmtFull, relLong, whenLabel } from './chrono.js';

const PORT = process.env.PORT || 3000;
const AUTH_DIR = process.env.AUTH_DIR || path.join(process.cwd(), 'auth');
const PHONE = (process.env.WA_PHONE || '').replace(/\D/g, '');
const PAIR_SECRET = process.env.PAIR_SECRET || '';
const EMOJIS = ['🔥', '👌', '😄', '💯', '🙌', '✨', '👀'];
const idOf = (j) => String(j || '').split('@')[0].split(':')[0];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LATE_TEMPLATES = ['ah tu dors pas 😅', 'ah, tu dors pas ? 😅', 'encore réveillé à cette heure ? 😅', 'ah tu dors pas toi 😅'];
const lateNightMap = new Map();
const contactsAdded = new Set();
let contactsLoaded = false;

const contactIds = new Set();
const knownJids = new Set();
// Numeros PN (@s.whatsapp.net) vus ou ajoutes : seuls ceux-la recoivent les statuts.
const statusPns = new Set();
let statusPnsLoaded = false;
let statusPnsTimer = null;
const statuses = new Map();
const groupIntro = [];
const announced = new Map();
const lastReply = new Map();
const msgCount = new Map();
const groupCache = new Map();
const handledIds = new Set();
const lastApologyAt = new Map();
const lastBotSend = new Map();

// ---------- pseudos WhatsApp (pour personnaliser les messages) ----------
const pushNames = new Map();
let namesLoaded = false;
let namesTimer = null;
function cleanPseudo(raw) {
  let s = String(raw || '').replace(/\s+/g, ' ').trim().replace(/^~+/, '').trim();
  if (!s) return '';
  if (/^[+\d][\d\s().-]{5,}$/.test(s)) return '';
  if (/^contact kybra \d+$/i.test(s)) return '';
  return s.slice(0, 28);
}
async function loadPushNames() {
  if (namesLoaded) return;
  namesLoaded = true;
  try {
    const obj = JSON.parse((await getKV('pushnames')) || '{}');
    if (obj && typeof obj === 'object') for (const [k, v] of Object.entries(obj)) { const n = cleanPseudo(v); if (n) pushNames.set(k, n); }
  } catch (e) {}
}
function persistPushNamesSoon() {
  if (namesTimer) return;
  namesTimer = setTimeout(async () => {
    namesTimer = null;
    try { await setKV('pushnames', JSON.stringify(Object.fromEntries(Array.from(pushNames.entries()).slice(-1500)))); } catch (e) {}
  }, 4000);
}
function rememberPushName(rawJid, rawName) {
  const n = cleanPseudo(rawName);
  if (!n) return;
  let j = String(rawJid || '').trim();
  if (!j) return;
  if (!j.includes('@')) { if (!/^\d{6,}$/.test(j)) return; j += '@s.whatsapp.net'; }
  if (pushNames.get(j) === n) return;
  pushNames.set(j, n);
  persistPushNamesSoon();
}
let lastSeenAt = 0;
let lastSeenWrite = 0;
let heartbeatTimer = null;
const APOLOGY_MIN_MS = 2 * 60 * 1000;
const CATCHUP_MAX_MS = 72 * 3600 * 1000;
const APOLOGY_LINES = [
  'Désolé pour le petit contretemps 🙏',
  'Pardon pour le petit retard 🙏',
  'Désolé pour ce petit retard 🙏',
  'Désolé, j ai mis un peu de temps à répondre 🙏',
];

const recent = [];
const inbound = [];
const waLogs = [];
function pushInbound(m) {
  inbound.push(new Date().toISOString() + ' ' + m);
  if (inbound.length > 80) inbound.shift();
}
let sock = null;
let lastQr = null;
let starting = false;
let pairingCode = null;

// Auto-ping interne pour aider Render a ne pas endormir le service.
const SELF_HEALTH_URL = (process.env.RENDER_EXTERNAL_URL || 'https://kybra-baileys.onrender.com').replace(/\/$/, '') + '/health?self=1';
setInterval(() => { try { fetch(SELF_HEALTH_URL, { signal: AbortSignal.timeout(15000) }).catch(() => {}); } catch (e) {} }, 8 * 60 * 1000);

fs.mkdirSync(AUTH_DIR, { recursive: true });

function note(m) {
  recent.push(new Date().toISOString() + ' ' + m);
  if (recent.length > 30) recent.shift();
}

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

function haitiHourNow() { return new Date(Date.now() - 5 * 3600 * 1000).getUTCHours(); }
function nightKeyNow() {
  const d = new Date(Date.now() - 5 * 3600 * 1000);
  const h = d.getUTCHours();
  const base = h < 4 ? new Date(d.getTime() - 24 * 3600 * 1000) : d;
  return base.toISOString().slice(0, 10);
}

async function loadAddedContacts() {
  if (contactsLoaded) return;
  contactsLoaded = true;
  try {
    const raw = await getKV('contacts:added');
    const arr = JSON.parse(raw || '[]');
    if (Array.isArray(arr)) { for (const x of arr) contactsAdded.add(String(x)); rememberStatusPn(arr); }
  } catch (e) {}
}
async function persistAddedContacts() {
  try { await setKV('contacts:added', JSON.stringify(Array.from(contactsAdded).slice(-900))); } catch (e) {}
}

const isPnJid = (j) => /^\d{6,}@s\.whatsapp\.net$/.test(String(j || ''));
async function loadStatusPns() {
  if (statusPnsLoaded) return;
  statusPnsLoaded = true;
  try {
    const arr = JSON.parse((await getKV('contacts:pns')) || '[]');
    if (Array.isArray(arr)) for (const x of arr) if (isPnJid(x)) statusPns.add(x);
  } catch (e) {}
}
async function persistStatusPns() {
  statusPnsTimer = null;
  try { await setKV('contacts:pns', JSON.stringify(Array.from(statusPns).slice(-2000))); } catch (e) {}
}
// Garde le numero PN derriere chaque interlocuteur (y compris quand WhatsApp presente un @lid).
function rememberStatusPn(...cands) {
  let changed = false;
  for (const raw of cands.flat()) {
    const s = String(raw || '').trim();
    if (!s || /@g\.us|@newsletter|@broadcast|@lid/i.test(s)) continue;
    const base = s.split('@')[0].split(':')[0];
    if (!/^\d{6,}$/.test(base)) continue;
    const j = base + '@s.whatsapp.net';
    if (!statusPns.has(j)) { statusPns.add(j); changed = true; }
  }
  if (changed) {
    if (statusPnsTimer) clearTimeout(statusPnsTimer);
    statusPnsTimer = setTimeout(() => { persistStatusPns(); }, 2000);
  }
  return changed;
}

// Traduit les identifiants @lid en vrais numeros PN (ceux que WhatsApp accepte pour les statuts).
async function resolveLidTargets() {
  try {
    const map = sock && sock.signalRepository && sock.signalRepository.lidMapping;
    if (!map || typeof map.getPNForLID !== 'function') return 0;
    await loadAddedContacts();
    const lids = new Set();
    for (const j of [...knownJids, ...contactsAdded]) if (String(j).endsWith('@lid')) lids.add(String(j));
    let n = 0;
    for (const lid of lids) {
      try {
        const pn = await map.getPNForLID(lid);
        if (pn && rememberStatusPn(pn)) n++;
      } catch (e) {}
    }
    if (n) note('statuts: ' + n + ' lid -> pn');
    return n;
  } catch (e) { return 0; }
}

// Ajoute a l adresse de Kybra toute personne qui lui ecrit en prive (pour les statuts et le repertoire).
async function ensureContact(jidA, jidB, pushName) {
  try {
    await loadAddedContacts();
    const u = (sock && sock.user) || {};
    const meIds = new Set([idOf(u.id), idOf(u.lid)].filter(Boolean));
    const targets = [];
    for (const raw of [jidA, jidB]) {
      const src = String(raw || '');
      if (!src || /@g\.us|@newsletter|@broadcast/.test(src)) continue;
      const uid = idOf(src);
      if (!uid || meIds.has(uid)) continue;
      const full = src.includes('@') ? src : (src + '@s.whatsapp.net');
      if (!targets.includes(full)) targets.push(full);
      if (full.endsWith('@s.whatsapp.net')) rememberStatusPn(full);
    }
    if (!targets.length) return false;
    const name = String(pushName || '').trim().replace(/\s+/g, ' ').slice(0, 50) || ('Contact Kybra ' + idOf(targets[0]).slice(-4));
    const firstName = name.split(' ')[0];
    let did = false;
    for (const t of targets) {
      if (contactsAdded.has(t)) continue;
      if (typeof sock.addOrEditContact !== 'function') { note('addOrEditContact indisponible'); return false; }
      try {
        await sock.addOrEditContact(t, { fullName: name, firstName, displayName: name, saveOnPrimaryAddressbook: true });
        contactsAdded.add(t);
        did = true;
        note('contact ajoute ' + t);
      } catch (e) { note('contact echec ' + t + ' ' + e.message); }
    }
    if (did) await persistAddedContacts();
    return did;
  } catch (e) { note('contact err ' + e.message); return false; }
}

async function start() {
  if (starting) return;
  starting = true;
  try {
    if (sock) {
      try { sock.end(undefined); } catch (e) {}
      sock = null;
      await sleep(1500);
    }
    await restoreAuth();
    await loadStatusPns();
    await loadAddedContacts();
    await loadPushNames();
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const { version } = await fetchLatestBaileysVersion();
    console.log('wa version', version && version.join('.'));

    sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: 'warn' }, { write(chunk) {
        try {
          const j = JSON.parse(String(chunk));
          const m = String(j.msg || '') + (j.attrs && j.attrs.error ? ' code=' + j.attrs.error : '') + (j.err && j.err.message ? ' | ' + j.err.message : '');
          if (m) { waLogs.push(new Date().toISOString() + ' ' + m.slice(0, 300)); if (waLogs.length > 60) waLogs.shift(); }
        } catch (e) {}
      } }),
      printQRInTerminal: false,
      markOnlineOnConnect: false,
      browser: ['Kybra', 'Chrome', '1.0.0'],
    });

    // Trace chaque envoi pour detecter les conversations restees sans reponse.
    const rawSendMessage = sock.sendMessage.bind(sock);
    sock.sendMessage = async function (jid, content, opts) {
      const res = await rawSendMessage(jid, content, opts);
      try { lastBotSend.set(String(jid), Date.now()); } catch (e) {}
      return res;
    };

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
        startFeatures(
          () => sock,
          aiReply,
          () => Array.from(new Set([...contactIds, ...knownJids, ...statusPns, ...contactsAdded])).filter((j) => String(j).endsWith('@s.whatsapp.net'))
        );
        note('connected ' + VERSION);
        setTimeout(() => { nyAutoStart().catch(() => {}); }, 25000);
        setTimeout(() => { statusVideoAuto().catch(() => {}); }, 20000);
        try {
          const saved = Number(await getKV('lastSeen').catch(() => null)) || 0;
          lastSeenAt = saved || (Date.now() - 45 * 60 * 1000);
          if (!saved) await setKV('lastSeen', lastSeenAt).catch(() => {});
          if (heartbeatTimer) clearInterval(heartbeatTimer);
          heartbeatTimer = setInterval(() => { setKV('lastSeen', Date.now()).catch(() => {}); }, 15000);
          note('catchup floor ' + new Date(lastSeenAt).toISOString());
        } catch (e) { note('lastSeen load failed ' + e.message); }
      }
      if (connection === 'close') {
        if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
        setKV('lastSeen', Date.now()).catch(() => {});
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
      for (const c of cs || []) {
        if (!c || !c.id) continue;
        const nm = c.notify || c.name || c.verifiedName || '';
        if (nm) { rememberPushName(c.id, nm); rememberPushName(c.phoneNumber, nm); rememberPushName(c.lid, nm); }
        if (c.id.endsWith('@s.whatsapp.net')) { contactIds.add(c.id); rememberStatusPn(c.id); }
        else rememberStatusPn(c.phoneNumber);
      }
    });
    sock.ev.on('contacts.update', (cs) => {
      for (const c of cs || []) {
        if (!c || !c.id) continue;
        const nm = c.notify || c.name || c.verifiedName || '';
        if (nm) { rememberPushName(c.id, nm); rememberPushName(c.phoneNumber, nm); rememberPushName(c.lid, nm); }
        if (c.id.endsWith('@s.whatsapp.net')) { contactIds.add(c.id); rememberStatusPn(c.id); }
        else rememberStatusPn(c.phoneNumber, c.notify);
      }
    });

    sock.ev.on('contacts.set', (payload) => {
      try {
        const list = (payload && payload.contacts) || payload || [];
        for (const c of (Array.isArray(list) ? list : Object.values(list))) {
          if (!c || !c.id) continue;
          const nm = c.notify || c.name || c.verifiedName || '';
          if (nm) { rememberPushName(c.id, nm); rememberPushName(c.phoneNumber, nm); rememberPushName(c.lid, nm); }
        }
      } catch (e) {}
    });

    sock.ev.on('group-participants.update', async (upd) => {
      try { await onParticipantsUpdate(sock, upd); } catch (e) { note('welcome failed ' + e.message); }
    });

    sock.ev.on('groups.upsert', async (groups) => {
      for (const g of groups || []) {
        try {
          await sock.sendMessage(g.id, { text: 'Salut 👋 Kybra au rapport. Ajoutez-moi admin et je gere le groupe. Tapez `/menu` pour mes commandes.' });
          groupIntro.push(g.id);
          note('group intro ' + g.id);
        } catch (e) { note('group intro failed ' + e.message); }
      }
    });

    // Messages manques / synchronises hors ligne (WhatsApp peut les livrer ici au lieu de messages.upsert).
    sock.ev.on('messaging-history.set', async (ev) => {
      try {
        const msgs = (ev && ev.messages) || [];
        for (const c of (ev && ev.contacts) || []) {
          if (!c || !c.id) continue;
          const nm = c.notify || c.name || c.verifiedName || '';
          if (nm) { rememberPushName(c.id, nm); rememberPushName(c.phoneNumber, nm); rememberPushName(c.lid, nm); }
        }
        pushInbound('history set n=' + msgs.length + ' type=' + ((ev && ev.syncType) || '-'));
        if (!msgs.length) return;
        const floor = Math.max(Date.now() - 24 * 3600 * 1000, (lastSeenAt || Date.now() - 6 * 3600 * 1000) - 60000);
        let count = 0;
        for (const msg of msgs) {
          try {
            const jid = (msg.key && msg.key.remoteJid) || '';
            if (!jid || jid.endsWith('@g.us') || jid === 'status@broadcast' || jid.endsWith('@newsletter')) continue;
            if (msg.key && msg.key.fromMe) continue;
            const mts = Number(msg.messageTimestamp || 0) * 1000;
            if (!mts || mts < floor) continue;
            const mid = msg.key && msg.key.id;
            if (mid && handledIds.has(mid)) continue;
            if (mid) handledIds.add(mid);
            await handleMessage(msg, { upsertType: 'history', ts: mts });
            count++;
            if (count >= 20) break;
          } catch (e) { pushInbound('  history err ' + e.message); }
        }
      } catch (e) { note('history handler failed ' + e.message); }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify' && type !== 'append') {
        pushInbound('ignored upsert type=' + type + ' n=' + ((messages || []).length));
        return;
      }
      const nowMs = Date.now();
      const floor = Math.max(nowMs - CATCHUP_MAX_MS, (lastSeenAt || nowMs - 180000) - 30000);
      for (const msg of messages) {
        const ts = Number(msg.messageTimestamp || 0) * 1000;
        const jid = (msg.key && msg.key.remoteJid) || '';
        const id = msg.key && msg.key.id;
        const shape = Object.keys(msg.message || {});
        const preview = extractText(msg).slice(0, 40);
        pushInbound(type + ' ' + jid + ' ' + (id || '-') + ' ts=' + (ts ? new Date(ts).toISOString() : '-') + ' fromMe=' + Boolean(msg.key && msg.key.fromMe) + ' text=' + JSON.stringify(preview) + ' shape=' + shape.join(','));
        if (type === 'append') {
          if (!ts || ts < floor) { pushInbound('  skip: append too old, floor=' + new Date(floor).toISOString()); continue; }
          if (jid.endsWith('@g.us')) {
            const t = extractText(msg);
            if (!/kybra/i.test(t) && !/^\//.test(t)) { pushInbound('  skip: append group not called'); continue; }
          }
        }
        if (!msg.message || !Object.keys(msg.message).length) {
          pushInbound('  skip: empty/undecrypted, waiting for retry');
          continue;
        }
        if (id) {
          if (handledIds.has(id)) { pushInbound('  skip: duplicate id'); continue; }
          handledIds.add(id);
          if (handledIds.size > 4000) {
            const it = handledIds.values();
            for (let i = 0; i < 1000; i++) handledIds.delete(it.next().value);
          }
        }
        try {
          await handleMessage(msg, { upsertType: type, ts });
          lastSeenAt = Date.now();
          if (lastSeenAt - lastSeenWrite > 1500) {
            lastSeenWrite = lastSeenAt;
            setKV('lastSeen', lastSeenAt).catch(() => {});
          }
        } catch (e) {
          if (id) handledIds.delete(id);
          pushInbound('  error: ' + e.message);
          console.error('message error', e.message);
        }
      }
    });
  } finally {
    setTimeout(() => { starting = false; }, 1000);
  }
}

async function groupInfo(jid) {
  const hit = groupCache.get(jid);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit;
  try {
    const md = await sock.groupMetadata(jid);
    const info = { name: md.subject || '', members: (md.participants || []).length, at: Date.now() };
    groupCache.set(jid, info);
    return info;
  } catch (e) {
    return hit || { name: '', members: 0, at: Date.now() };
  }
}

// Index local des messages recents : id du message -> { ts, from, name, text }.
// Permet de retrouver l auteur et l heure exacte d un message cite (contextInfo.stanzaId).
const msgIndex = new Map();
function rememberMsgId(id, rec) {
  if (!id) return;
  try {
    msgIndex.set(String(id), rec);
    if (msgIndex.size > 800) { const first = msgIndex.keys().next().value; msgIndex.delete(first); }
  } catch (e) {}
}

function quotedTypeOf(q) {
  if (q.imageMessage) return 'image';
  if (q.videoMessage) return q.videoMessage.gifPlayback ? 'gif' : 'video';
  if (q.audioMessage) return 'audio';
  if (q.stickerMessage) return 'sticker';
  if (q.documentMessage) return 'document';
  if (q.contactMessage || q.contactsArrayMessage) return 'contact';
  if (q.locationMessage || q.liveLocationMessage) return 'location';
  if (q.reactionMessage) return 'reaction';
  if (q.pollCreationMessage || q.pollCreationMessageV2 || q.pollCreationMessageV3) return 'poll';
  return 'text';
}

function extractQuoted(msg) {
  const m = unwrapMessage(msg.message || {});
  const ext = m.extendedTextMessage || m.imageMessage || m.videoMessage || m.documentMessage || m.audioMessage || m.stickerMessage || {};
  const ci = (ext && ext.contextInfo) || m.contextInfo;
  if (!ci || !ci.quotedMessage) return null;
  const q = unwrapMessage(ci.quotedMessage || {});
  const kind = quotedTypeOf(q);
  const t =
    q.conversation ||
    (q.extendedTextMessage && q.extendedTextMessage.text) ||
    (q.imageMessage && q.imageMessage.caption) ||
    (q.videoMessage && q.videoMessage.caption) ||
    (q.documentMessage && q.documentMessage.caption) ||
    (q.audioMessage && q.audioMessage.caption) ||
    '';
  let hintTs = 0;
  for (const cand of [ci.quotedMessageTimestamp, ci.messageTimestamp, q.messageTimestamp]) {
    const v = tsMsOf(cand);
    if (v) { hintTs = v; break; }
  }
  return { text: String(t || '').slice(0, 700), participant: ci.participant || '', stanzaId: ci.stanzaId || '', kind, hintTs, author: '' };
}

// Complete la citation : nom lisible de l auteur, heure reelle et type de message.
function decorateQuoted(q, ctx) {
  if (!q) return null;
  const out = Object.assign({}, q);
  ctx = ctx || {};
  const pid = idOf(q.participant);
  const fromBot = Boolean(pid && (pid === ctx.meNum || (ctx.meLid && pid === ctx.meLid)));
  const fromMe = Boolean(pid && ctx.sender && (pid === idOf(ctx.sender) || pid === idOf(ctx.senderPn)));
  if (fromBot) out.author = 'Toi (Kybra)';
  else if (fromMe) out.author = ctx.pushName || 'Ton interlocuteur';
  else {
    let nm = '';
    try { nm = nyNameForJid(q.participant) || ''; } catch (e) {}
    out.author = nm || 'un membre du groupe';
  }
  let at = tsMsOf(q.hintTs) || 0;
  if (!at && q.stanzaId) {
    const rec = msgIndex.get(String(q.stanzaId));
    if (rec && rec.ts) at = rec.ts;
  }
  if (!at && q.text && Array.isArray(ctx.history)) {
    const needle = String(q.text).replace(/\s+/g, ' ').trim().slice(0, 40);
    if (needle.length >= 4) {
      for (let i = ctx.history.length - 1; i >= 0; i--) {
        const h = ctx.history[i];
        if (!h) continue;
        if (fromBot ? h.role !== 'assistant' : h.role !== 'user') continue;
        const hay = String(h.content || '').replace(/\s+/g, ' ').trim();
        if (hay.includes(needle)) { const t = tsMsOf(h.at); if (t) { at = t; break; } }
      }
    }
  }
  out.at = at || 0;
  out.fromBot = fromBot;
  return out;
}

function unwrapMessage(m) {
  let cur = m || {};
  for (let i = 0; i < 4; i++) {
    const inner =
      (cur.ephemeralMessage && cur.ephemeralMessage.message) ||
      (cur.viewOnceMessage && cur.viewOnceMessage.message) ||
      (cur.viewOnceMessageV2 && cur.viewOnceMessageV2.message) ||
      (cur.viewOnceMessageV2Extension && cur.viewOnceMessageV2Extension.message) ||
      (cur.documentWithCaptionMessage && cur.documentWithCaptionMessage.message) ||
      (cur.editedMessage && cur.editedMessage.message);
    if (!inner) break;
    cur = inner;
  }
  return cur;
}

function extractText(msg) {
  const m = unwrapMessage(msg.message || {});
  if (m.interactiveResponseMessage) {
    const ir = m.interactiveResponseMessage;
    try {
      const params = JSON.parse((ir.nativeFlowResponseMessage && ir.nativeFlowResponseMessage.paramsJson) || '{}');
      const bodyText = (ir.body && ir.body.text) || '';
      return String(params.id || params.selectedId || params.display_text || bodyText || '');
    } catch (e) { return String((ir.body && ir.body.text) || ''); }
  }
  if (m.buttonsResponseMessage) return String(m.buttonsResponseMessage.selectedButtonId || m.buttonsResponseMessage.selectedDisplayText || '');
  if (m.templateButtonReplyMessage) return String(m.templateButtonReplyMessage.selectedId || m.templateButtonReplyMessage.selectedDisplayText || '');
  if (m.listResponseMessage) return String((m.listResponseMessage.singleSelectReply && m.listResponseMessage.singleSelectReply.selectedRowId) || m.listResponseMessage.title || '');
  return (
    m.conversation ||
    (m.extendedTextMessage && m.extendedTextMessage.text) ||
    (m.imageMessage && m.imageMessage.caption) ||
    (m.videoMessage && m.videoMessage.caption) ||
    (m.documentMessage && m.documentMessage.caption) ||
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

async function reactTo(jid, key, emoji) {
  try {
    await sock.sendMessage(jid, { react: { text: emoji, key } });
  } catch (e) {
    note('react failed ' + e.message);
  }
}

function isCalled(msg, text, meNum, meLid) {
  const m = msg.message || {};
  const ext = m.extendedTextMessage || m.imageMessage || m.videoMessage || m.documentMessage || m.audioMessage || {};
  const mentioned = (ext.contextInfo && ext.contextInfo.mentionedJid) || [];
  const tagged = mentioned.some((j) => {
    const id = idOf(j);
    return id === meNum || (meLid && id === meLid);
  });
  if (tagged) return true;
  if (/\bkybra\b/i.test(text)) return true;
  const q = ext.contextInfo;
  if (q && q.participant) {
    const aid = idOf(q.participant);
    if (aid === meNum || (meLid && aid === meLid)) return true;
  }
  return false;
}

async function maybeAnnounce(jid) {
  if (announced.get(jid) === VERSION) return;
  const key = 'ann:' + idOf(jid);
  let seen = announced.get(jid);
  if (seen === undefined) {
    seen = await getKV(key).catch(() => null);
    if (seen === VERSION) { announced.set(jid, VERSION); return; }
  }
  announced.set(jid, VERSION);
  await setKV(key, VERSION).catch(() => {});
  await sleep(1200);
  await sendAnnouncement(sock, jid).catch((e) => note('announce failed ' + e.message));
  note('announced ' + VERSION + ' to ' + jid);
}

async function handleMessage(msg, opts) {
  const jid = msg.key.remoteJid || '';
  const tsMs = Number(msg.messageTimestamp || 0) * 1000;
  const delayMs = tsMs ? Math.max(0, Date.now() - tsMs) : 0;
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

  if (msg.key.fromMe) { pushInbound('  drop: fromMe ' + jid); return; }

  const isGroup = jid.endsWith('@g.us');
  const u = (sock && sock.user) || {};
  const meNum = idOf(u.id);
  const meLid = idOf(u.lid);
  const sender = msg.key.participant || jid;
  const senderPn = msg.key.senderPn || msg.key.participantPn || (isGroup ? '' : jid);
  const pushName = msg.pushName || '';
  if (pushName) {
    rememberPushName(jid, pushName);
    rememberPushName(msg.key.remoteJidAlt, pushName);
    rememberPushName(msg.key.senderPn, pushName);
    rememberPushName(msg.key.participantPn, pushName);
    rememberPushName(msg.key.remoteJidAuth, pushName);
    if (isGroup) { rememberPushName(sender, pushName); rememberPushName(senderPn, pushName); }
  }
  let text = extractText(msg).trim();
  const sentTs = tsMsOf(msg.messageTimestamp) || Date.now();
  rememberMsgId(msg.key && msg.key.id, { ts: sentTs, from: sender, name: pushName || '', text: String(text || '').slice(0, 500) });

  // stickers entrants : on les garde et on repond avec un sticker
  if ((msg.message || {}).stickerMessage) {
    const incomingSticker = await saveIncomingSticker(sock, msg).catch(() => null);
    const calledSticker = isGroup ? isCalled(msg, text, meNum, meLid) || /^\//.test(text) : true;
    if (calledSticker) await replyWithSticker(sock, jid, incomingSticker).catch(() => false);
    if (!text) return;
  }

  // notes vocales entrantes : transcription gratuite (Groq Whisper)
  if (!text) {
    const innerV = unwrapMessage(msg.message || {});
    if (innerV && innerV.audioMessage) {
      const calledVoice = isGroup ? isCalled(msg, '', meNum, meLid) : true;
      if (calledVoice) {
        const tr = await transcribeVoice(sock, msg).catch((e) => ({ error: e.message }));
        if (tr && tr.text) {
          text = tr.text;
          pushInbound('  voice transcribed (' + tr.ms + 'ms): ' + text.slice(0, 140));
        } else {
          pushInbound('  voice transcription failed ' + ((tr && tr.error) || ''));
          if (!isGroup) await sock.sendMessage(jid, { text: '🎙️ Je n\'ai pas réussi à écouter ce vocal. Réessaie ou écris-moi le message.' }).catch(() => {});
          return;
        }
      }
    }
  }

  if (!text) { pushInbound('  drop: no text ' + jid + ' shape=' + Object.keys(msg.message || {}).join(',')); return; }

  if (isGroup) rememberMessage(jid, msg, text, senderPn || sender);

  if (isGroup) {
    try {
      const moderated = await moderateGroup({ sock, msg, jid, text, sender, senderPn, pushName });
      if (moderated) return;
    } catch (e) { note('moderation failed ' + e.message); }
  }

  const isCmd = /^\//.test(text) || text.trim() === '/';
  const called = isGroup ? isCalled(msg, text, meNum, meLid) : true;
  if (isGroup && !called && !isCmd && !hasPending(jid)) {
    if (Math.random() < 0.03) await reactTo(jid, msg.key, pick(EMOJIS));
    return;
  }

  if (!isGroup) {
    knownJids.add(jid);
    rememberStatusPn(jid, msg.key.remoteJidAlt, msg.key.senderPn, msg.key.participantPn, msg.key.remoteJidAuth);
    await ensureContact(msg.key.remoteJidAlt || '', msg.key.senderPn || msg.key.remoteJidAuth || jid, pushName).catch(() => false);
    if (String(jid).endsWith('@lid')) resolveLidTargets().catch(() => {});
  }

  // confirmation d un sondage / evenement en attente
  if (hasPending(jid)) {
    const done = await confirmPending(sock, jid, text, senderPn || sender).catch(() => false);
    if (done) {
      await pushHistory(jid, 'user', text).catch(() => {});
      return;
    }
  }

  // note vocale generee : /vocal <texte>
  if (/^\/(vocal|voix|voice|audio)\s*$/i.test(text.trim())) {
    await sock.sendMessage(jid, { text: '🎙️ Format : `/vocal ton texte` — je te le dis en note vocale.' }, { quoted: msg }).catch(() => {});
    return;
  }
  const vocalCmd = text.match(/^\/(?:vocal|voix|voice|audio)\s+([\s\S]+)$/i);
  if (vocalCmd) {
    try { await sock.readMessages([msg.key]); } catch (e) {}
    const okVoice = await generateAndSendVoice(sock, jid, vocalCmd[1], msg).catch(() => false);
    if (!okVoice) await sock.sendMessage(jid, { text: '🎙️ Génération vocale impossible là, réessaie dans un instant.' }, { quoted: msg }).catch(() => {});
    if (!isGroup) await pushHistory(jid, 'user', text).catch(() => {});
    return;
  }

  try {
    const handled = await handleCommand({ sock, msg, jid, isGroup, text, sender, senderPn, pushName });
    if (handled) {
      if (!isGroup) await pushHistory(jid, 'user', text).catch(() => {});
      return;
    }
  } catch (e) { note('command failed ' + e.message); }

  // ---------- demandes naturelles de sondage / evenement : vrais messages natifs ----------
  if (!isCmd) {
    try {
      const plain = String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const verb = /\b(cree|creer|fais|faire|lance|lancer|organise|organiser|prepare|preparer|monte|genere|generer|besoin|veux|fe|kreye|ranje|met|mets)\b/.test(plain);
      const wantsPoll = verb && /\b(sondage|sondages|sondaj|poll|vote)\b/.test(plain);
      const wantsEvent = verb && /\b(evenement|evenements|evenman|event|soiree|fete|anniversaire|sortie|activite|rencontre|rdv|rendez-vous)\b/.test(plain);
      if (wantsPoll || wantsEvent) {
        const hist = await getHistory(jid, 8).catch(() => []);
        const recent = (hist || []).slice(-6).map((h) => (h.role === 'assistant' ? 'Kybra' : 'User') + ': ' + String(h.content || '').slice(0, 300)).join(' | ');
        const nowStr = new Date().toLocaleString('fr-FR', { timeZone: 'America/Port-au-Prince', dateStyle: 'full', timeStyle: 'short' });
        const act = await aiExtractAction(text, recent, nowStr).catch(() => null);
        if (act && act.action === 'poll') {
          const opts = (Array.isArray(act.options) ? act.options : []).map((o) => String(o).trim()).filter(Boolean).slice(0, 12);
          if (act.question && opts.length >= 2) {
            await sleep(humanDelay(text, ''));
            await proposePoll(sock, jid, String(act.question), opts, msg, false);
            stampPending(jid, senderPn || sender);
            note('poll proposal ' + idOf(jid));
            await pushHistory(jid, 'user', text).catch(() => {});
            return;
          }
        }
        if (act && act.action === 'event') {
          const st = new Date(act.start);
          if (act.name && !isNaN(st.getTime())) {
            const en = act.end ? new Date(act.end) : new Date(st.getTime() + 2 * 3600 * 1000);
            const pe = { name: String(act.name).slice(0, 120), start: st, end: isNaN(en.getTime()) ? new Date(st.getTime() + 2 * 3600 * 1000) : en, location: String(act.location || '').slice(0, 120), description: String(act.description || '').slice(0, 300) };
            await sleep(humanDelay(text, ''));
            await proposeEvent(sock, jid, pe, msg, false);
            stampPending(jid, senderPn || sender);
            note('event proposal ' + idOf(jid));
            await pushHistory(jid, 'user', text).catch(() => {});
            return;
          }
        }
        note('intent non aboutie ' + (act ? act.action : 'null'));
      }
    } catch (e) { note('natural poll/event failed ' + e.message); }
  }

  // ---------- barème de respect : silence radio après 4-5 insultes ----------
  const respectKey = jid + '|' + idOf(senderPn || sender);
  const respect = respectGuard({ respectKey, isGroup }, text);
  if (respect && respect.silenced) {
    note('respect silence ' + respectKey + ' ' + respect.remainingMin + 'min');
    const sKey = 'silence:' + jid;
    if (Date.now() - (lastBotSend.get(sKey) || 0) > 5 * 60 * 1000) {
      try {
        await sock.sendMessage(jid, { text: 'Je te laisse te calmer, on reprend dans ' + respect.remainingMin + ' min.' }, isGroup ? { quoted: msg } : undefined);
        lastBotSend.set(sKey, Date.now());
        note('respect closure sent ' + jid);
      } catch (e) { note('respect closure failed ' + e.message); }
    }
    return;
  }

  // ---------- quota quotidien de tokens IA par utilisateur ----------
  const dayKey = new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
  try {
    const usage = await getUsage(dayKey, jid);
    if (Number(usage.tokens || 0) >= DAILY_TOKEN_LIMIT) {
      await sock.sendMessage(jid, { text: '🧠 Tu as atteint ta limite de messages IA pour aujourd\'hui. Elle se remet à zéro à minuit, on continue demain.' }, { quoted: msg }).catch(() => {});
      note('token quota hit ' + jid + ' ' + usage.tokens);
      return;
    }
  } catch (e) { note('usage read failed ' + e.message); }

  const now = Date.now();
  const sinceLast = now - (lastReply.get(jid) || 0);
  lastReply.set(jid, now);
  if (sinceLast < 2000) pushInbound('  burst ' + sinceLast + 'ms after previous, answering anyway');

  // ---------- mode nocturne : une seule fois par nuit, quand la conversation reprend entre 23h et 4h ----------
  let lateNight = false;
  if (!isGroup) {
    const hh = haitiHourNow();
    if (hh >= 23 || hh < 4) {
      const nk = 'late:' + nightKeyNow() + ':' + idOf(jid);
      if (!lateNightMap.has(nk)) {
        const already = await getKV(nk).catch(() => null);
        if (already) lateNightMap.set(nk, true);
        else if (sinceLast > 12 * 60 * 1000) {
          lateNight = true;
          lateNightMap.set(nk, true);
          await setKV(nk, '1').catch(() => {});
        }
      }
    }
  }

  try {
    try { await sock.readMessages([msg.key]); } catch (e) { note('read receipt failed ' + e.message); }

    await sock.sendPresenceUpdate('composing', jid);
    const history = await getHistory(jid, 16);
    const facts = await getProfile(jid);
    const ginfo = isGroup ? await groupInfo(jid) : { name: '', members: 0 };
    const meta = {
      userName: pushName,
      isGroup,
      groupName: ginfo.name,
      members: ginfo.members,
      quoted: decorateQuoted(extractQuoted(msg), { history, meNum, meLid, sender, senderPn, pushName }),
      facts,
      nowTs: Date.now(),
      msgTs: sentTs,
      now: fmtFull(Date.now()),
      admin: isGroup ? await botAdmin(sock, jid) : false,
      modOff: isGroup ? moderationOff(jid) : false,
      version: VERSION,
      firstContact: !history || !history.length,
      delayedMinutes: delayMs >= APOLOGY_MIN_MS ? Math.round(delayMs / 60000) : 0,
      respectKey,
      respect,
    };
    let reply = await aiReply(history, text, meta);
    if (!reply) {
      note('ai null for ' + jid);
      const retryDelays = [15000, 30000, 60000];
      let attempt = 0;
      const tryAgain = async () => {
        try {
          const later = await aiReply(history, text, meta);
          if (later) {
            await sleep(humanDelay(text, later));
            const sentLater = await sock.sendMessage(jid, { text: later }, isGroup ? { quoted: msg } : undefined);
            if (sentLater && sentLater.key && sentLater.key.id) rememberMsgId(sentLater.key.id, { ts: Date.now(), from: 'bot', name: 'Kybra', text: String(later).slice(0, 500) });
            await pushHistory(jid, 'user', text).catch(() => {});
            await pushHistory(jid, 'assistant', later).catch(() => {});
            note('late ai reply ' + jid + ' ' + later.length);
            try { await bumpUsage(dayKey, jid, 'tokens', Math.ceil((String(text || '').length + String(later || '').length) / 4) + 400); } catch (e) {}
            return;
          }
        } catch (e) { note('late retry failed ' + e.message); }
        attempt++;
        if (attempt < retryDelays.length) {
          setTimeout(tryAgain, retryDelays[attempt]);
        } else {
          await sock.sendMessage(jid, { text: 'Je suis un peu chargé là 🙏 Réessaie dans une minute.' }, isGroup ? { quoted: msg } : undefined).catch(() => {});
          note('ai null after retry ' + jid);
        }
      };
      setTimeout(tryAgain, retryDelays[0]);
      return;
    }
    if (delayMs >= APOLOGY_MIN_MS) {
      const lastA = lastApologyAt.get(jid) || 0;
      if (Date.now() - lastA > 10 * 60 * 1000) {
        lastApologyAt.set(jid, Date.now());
        reply = pick(APOLOGY_LINES) + ' ' + reply;
        note('late reply ' + jid + ' ' + Math.round(delayMs / 60000) + 'min');
      }
    }
    if (lateNight && reply) { reply = pick(LATE_TEMPLATES) + ' ' + reply; note('clin d oeil nuit ' + idOf(jid)); }
    const imgMatch = reply.match(/\[\[IMG:([^\]]+)\]\]/i);
    const voiceMatch = reply.match(/\[\[VOICE:([^\]]+)\]\]/i);
    const stickerMatch = reply.match(/\[\[STICKER:([^\]]+)\]\]/i);
    const carouselMatch = reply.match(/\[\[CAROUSEL:([^\]]+)\]\]/i);
    const tokens = {
      menu: /\[\[MENU\]\]/i.test(reply),
      channel: /\[\[CHANNEL\]\]/i.test(reply),
      image: imgMatch ? imgMatch[1].trim() : null,
      voice: voiceMatch ? voiceMatch[1].trim() : null,
      sticker: stickerMatch ? stickerMatch[1].trim() : null,
      carousel: carouselMatch ? carouselMatch[1].trim() : null,
    };
    reply = String(reply).replace(/\[\[(CARD|MENU|CHANNEL|IMG:[^\]]*|VOICE:[^\]]*|STICKER:[^\]]*|CAROUSEL:[^\]]*)\]\]/gi, '').replace(/\n{2,}/g, '\n').trim();
    const wait = humanDelay(text, reply);
    await sleep(wait);
    if (reply && !isGroup && Math.random() < 0.06 && !/whatsapp\.com\/channel/.test(reply)) {
      reply = reply + '\n\nau fait, j ai une chaine whatsapp si ca te dit : https://whatsapp.com/channel/0029VbEqmgRKmCPPk7HNz332';
    }
    if (reply) {
      try {
        const sentMsg = await sock.sendMessage(jid, { text: reply }, isGroup ? { quoted: msg } : undefined);
        if (sentMsg && sentMsg.key && sentMsg.key.id) rememberMsgId(sentMsg.key.id, { ts: Date.now(), from: 'bot', name: 'Kybra', text: String(reply).slice(0, 500) });
      } catch (sendErr) { note('send reply failed ' + sendErr.message); }
    }
    if (tokens.menu) await handleCommand({ sock, msg, jid, isGroup, text: '/menu', sender, senderPn, pushName }).catch(() => {});
    if (tokens.image) await generateAndSendImage(sock, jid, tokens.image, msg).catch(() => false);
    if (tokens.voice) await generateAndSendVoice(sock, jid, tokens.voice, msg).catch(() => false);
    if (tokens.carousel) await sendCarouselForQuery(sock, jid, tokens.carousel, msg).catch(() => false);
    if (tokens.sticker) await sendEmotionStickerNow(sock, jid, tokens.sticker, text, reply, { isGroup }).catch(() => false);
    else if (!tokens.carousel && !tokens.image && !tokens.voice && reply) await Promise.resolve(maybeContextSticker(sock, jid, text, reply, { isGroup })).catch(() => false);
    if (tokens.channel) await sock.sendMessage(jid, {
      text: '📣 Ma chaine : https://whatsapp.com/channel/0029VbEqmgRKmCPPk7HNz332',
    }, isGroup ? { quoted: msg } : undefined).catch(() => {});
    if (!isGroup && Math.random() < 0.15) await reactTo(jid, msg.key, pick(EMOJIS));
    note('replied ' + jid + ' ' + reply.length);
    try { await bumpUsage(dayKey, jid, 'tokens', Math.ceil((String(text || '').length + String(reply || '').length) / 4) + 400); } catch (e) {}
    await pushHistory(jid, 'user', text).catch(() => {});
    if (reply) await pushHistory(jid, 'assistant', reply).catch(() => {});

    if (!isGroup) await maybeAnnounce(jid).catch(() => {});

    const seen = (msgCount.get(jid) || 0) + 1;
    msgCount.set(jid, seen);
    if (seen % 4 === 0) {
      try {
        const fresh = await aiFacts(facts, history, text);
        if (fresh && fresh.length) {
          const merged = Array.from(new Set((facts || []).concat(fresh))).slice(-25);
          await saveProfile(jid, merged);
        }
      } catch (e) { note('memory failed ' + e.message); }
    }
  } catch (e) {
    note('reply failed ' + e.message);
    console.error('reply failed', e.message);
    try {
      await sock.sendMessage(jid, { text: 'Petit souci technique de mon côté, renvoie ton message dans un instant 🙏' }, isGroup ? { quoted: msg } : undefined);
      note('fallback sent ' + jid);
    } catch (e2) { note('fallback failed ' + e2.message); }
  }
}

// ---------- voeux 2027 : message personnalise a tous ceux qui ont deja ecrit ----------
const NY_SENT_KEY = 'ny2027:sent';
const nySent = new Set();
let nySentLoaded = false;
const nyJob = { running: false, phase: 'idle', total: 0, named: 0, sent: 0, failed: 0, skipped: 0, perso: 0, startedAt: null, finishedAt: null, current: null, errors: [] };
let nyTargets = [];
const NY_TEXTS = [
  (n) => 'Bonne année 2027 ' + n + ' 🎉 Que cette nouvelle année te réserve santé, réussite et que du bon. Profite bien de ta journée 🙏',
  (n) => 'Hé ' + n + ', bonne année 2027 ! 🥂 Que 2027 te garde en pleine forme et te donne ce que tu mérites. On se reparle vite 😄',
  (n) => n + ' 🎉 Bonne et heureuse année 2027 ! Que du bonheur, de la santé et des projets qui se réalisent. Prends soin de toi 🙌',
  (n) => '2027 commence, ' + n + ' : bonne année ! 🥂 Que cette année te réserve que de bonnes choses. À très vite 😄',
];
const NY_TEXTS_NONAME = [
  'Bonne année 2027 🎉 Que cette nouvelle année te réserve santé, réussite et que du bon. Prends soin de toi 🙏',
  'Hé, bonne année 2027 ! 🥂 Que 2027 te garde en pleine forme et te donne ce que tu mérites. On se reparle vite 😄',
  'Bonne et heureuse année 2027 🎉 Que du bonheur, de la santé et des projets qui se réalisent. Prends soin de toi 🙌',
];
function nyTextFor(name, i) {
  const n = cleanPseudo(name);
  const body = n ? NY_TEXTS[i % NY_TEXTS.length](n) : NY_TEXTS_NONAME[i % NY_TEXTS_NONAME.length];
  return body + '\n\n— K Y B R Λ 🍷';
}
async function nyLoadSent() {
  if (nySentLoaded) return;
  nySentLoaded = true;
  try { const arr = JSON.parse((await getKV(NY_SENT_KEY)) || '[]'); if (Array.isArray(arr)) for (const v of arr) nySent.add(String(v)); } catch (e) {}
}
async function nyPersistSent() {
  try { await setKV(NY_SENT_KEY, JSON.stringify(Array.from(nySent))); } catch (e) {}
}
const NY_PERSO_KEY = 'ny2027:perso';
const nyPerso = new Set();
let nyPersoLoaded = false;
async function nyLoadPerso() {
  if (nyPersoLoaded) return;
  nyPersoLoaded = true;
  try { const arr = JSON.parse((await getKV(NY_PERSO_KEY)) || '[]'); if (Array.isArray(arr)) for (const v of arr) nyPerso.add(String(v)); } catch (e) {}
}
async function nyPersistPerso() {
  try { await setKV(NY_PERSO_KEY, JSON.stringify(Array.from(nyPerso))); } catch (e) {}
}
const NY_PERSO_TEXTS = [
  (n) => 'Bonne année 2027 ' + n + ' 🎉 (oui, je t\'avais écrit sans ton prénom, rattrapage 😅) Que cette année te réserve santé, réussite et que du bon. Prends soin de toi 🙏',
  (n) => n + ' 🎉 Je me rattrape : bonne année 2027 ! Que du bonheur, de la santé et des projets qui se réalisent pour toi. Prends soin de toi 🙌',
];
function nyPersoTextFor(name, i) {
  const n = cleanPseudo(name);
  if (!n) return '';
  return NY_PERSO_TEXTS[i % NY_PERSO_TEXTS.length](n) + '\n\n— K Y B R Λ 🍷';
}
async function nyMemoryUsers() {
  const raw = String(process.env.SUPABASE_URL || '').trim().replace(/\/(rest|auth)\/v1\/?$/i, '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_KEY || '';
  if (!raw || !key) return [];
  const out = new Set();
  const page = 1000;
  for (let offset = 0; offset < 50000; offset += page) {
    try {
      const r = await fetch(raw + '/rest/v1/wa_memory?role=eq.user&select=jid&order=jid.asc&limit=' + page + '&offset=' + offset, { headers: { apikey: key, Authorization: 'Bearer ' + key } });
      if (!r.ok) break;
      const rows = await r.json();
      if (!Array.isArray(rows) || !rows.length) break;
      for (const row of rows) {
        const j = String((row && row.jid) || '');
        if (j && !j.startsWith('task:') && !j.startsWith('kv:')) out.add(j);
      }
      if (rows.length < page) break;
    } catch (e) { break; }
  }
  return Array.from(out);
}
function nyContactName(raw) {
  try {
    const cs = sock && (sock.contacts || (sock.store && sock.store.contacts));
    if (!cs) return '';
    const base = String(raw || '').split('@')[0];
    const c = cs[raw] || cs[base + '@s.whatsapp.net'] || cs[base + '@lid'];
    if (!c) return '';
    return cleanPseudo(c.notify || c.name || c.verifiedName || '');
  } catch (e) { return ''; }
}
async function nyLidToPn(jid) {
  try {
    const map = sock && sock.signalRepository && sock.signalRepository.lidMapping;
    if (!map || typeof map.getPNForLID !== 'function') return '';
    const pn = await Promise.race([map.getPNForLID(jid), new Promise((res) => setTimeout(() => res(null), 4000))]);
    if (!pn) return '';
    const s = String(typeof pn === 'string' ? pn : (pn.id || pn.jid || ''));
    if (!s) return '';
    return s.includes('@') ? s : s + '@s.whatsapp.net';
  } catch (e) { return ''; }
}
function nyNameForJid(jid) {
  const j = String(jid || '');
  if (!j) return '';
  const base = j.split('@')[0];
  for (const k of [j, base + '@s.whatsapp.net', base + '@lid']) { const n = pushNames.get(k); if (n) return n; }
  return '';
}
async function nyResolveName(jid) {
  let n = nyNameForJid(jid) || nyContactName(jid);
  if (n) return { name: n, source: 'contacts' };
  let pn = '';
  if (String(jid).endsWith('@lid')) {
    pn = await nyLidToPn(jid);
    if (pn) {
      n = nyNameForJid(pn) || nyContactName(pn);
      if (n) return { name: n, source: 'alias' };
    }
  }
  for (const cand of [jid, pn].filter(Boolean)) {
    try {
      if (sock && typeof sock.onWhatsApp === 'function') {
        const r = await Promise.race([sock.onWhatsApp(cand), new Promise((res) => setTimeout(() => res(null), 8000))]);
        const first = Array.isArray(r) ? r[0] : r;
        n = cleanPseudo(first && (first.notify || first.name || first.verifiedName));
        if (n) { rememberPushName(cand, n); return { name: n, source: 'whatsapp' }; }
      }
    } catch (e) {}
  }
  for (const prof of [jid, pn].filter(Boolean)) {
    try {
      const facts = await getProfile(prof).catch(() => []);
      for (const f of facts || []) {
        const m = String(f).match(/(?:pr[ée]nom|prenom|s['’]?appelle|s appelle|se nomme)[^A-Za-zÀ-ÿ]{0,14}([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’-]{1,20})/i);
        if (m) { n = cleanPseudo(m[1]); if (n) return { name: n, source: 'fiche' }; }
      }
    } catch (e) {}
  }
  return { name: '', source: '' };
}
async function nyBuildTargetList() {
  await nyLoadSent();
  const meIds = new Set([idOf(sock && sock.user && sock.user.id), idOf(sock && sock.user && sock.user.lid)].filter(Boolean));
  const jids = await nyMemoryUsers();
  const out = [];
  const seen = new Set();
  for (const j of jids) {
    const s = String(j || '');
    if (!s) continue;
    if (s.endsWith('@g.us') || s.endsWith('@newsletter') || s.endsWith('@broadcast')) continue;
    const uid = idOf(s);
    if (!uid || meIds.has(uid)) continue;
    let canon = s;
    if (s.endsWith('@lid')) { const pn = await nyLidToPn(s); if (pn) canon = pn; }
    if (seen.has(canon)) continue;
    seen.add(canon);
    const known = nyNameForJid(s) || nyContactName(s);
    out.push({ jid: s, name: known, source: known ? 'contacts' : '', canon });
  }
  nyTargets = out;
  return nyTargets;
}
async function nyRun() {
  try {
    nyJob.running = true; nyJob.phase = 'noms'; nyJob.startedAt = new Date().toISOString(); nyJob.finishedAt = null; nyJob.sent = 0; nyJob.failed = 0; nyJob.errors = []; nyJob.current = null; nyJob.skipped = 0; nyJob.perso = 0;
    await nyLoadSent();
    if (!nyTargets.length) await nyBuildTargetList();
    for (const t of nyTargets) {
      if (!t.name) {
        try {
          const got = await nyResolveName(t.jid);
          if (got && got.name) { t.name = got.name; t.source = got.source || ''; rememberPushName(t.jid, got.name); if (t.canon && t.canon !== t.jid) rememberPushName(t.canon, got.name); }
        } catch (e) {}
        await sleep(250);
      } else if (!t.source) { t.source = nyNameForJid(t.jid) ? 'memoire' : 'contacts'; }
    }
    nyJob.named = nyTargets.filter((t) => t.name).length;
    nyJob.total = nyTargets.length;
    nyJob.phase = 'envoi';
    await nyLoadPerso();
    let i = 0;
    for (const t of nyTargets) {
      i++;
      if (!t.name) { nyJob.skipped++; continue; }
      const deja = nySent.has(t.jid);
      if (deja && nyPerso.has(t.jid)) continue;
      if (!sock || !sock.user) { nyJob.errors.push('bot hors ligne'); break; }
      nyJob.current = idOf(t.jid).slice(-4) + (t.name ? ' (' + t.name + ')' : '');
      try {
        if (deja) {
          await sock.sendMessage(t.jid, { text: nyPersoTextFor(t.name, i) });
          nyPerso.add(t.jid);
          nyJob.perso++;
          await nyPersistPerso();
          note('voeux 2027 perso ' + idOf(t.jid).slice(-4) + ' ' + t.name);
        } else {
          await sock.sendMessage(t.jid, { text: nyTextFor(t.name, i) });
          nySent.add(t.jid);
          nyJob.sent++;
          await nyPersistSent();
          note('voeux 2027 ' + idOf(t.jid).slice(-4) + ' ' + t.name);
        }
      } catch (e) {
        nyJob.failed++;
        nyJob.errors.push(idOf(t.jid).slice(-4) + ': ' + String((e && e.message) || e).slice(0, 80));
      }
      await sleep(5000 + Math.floor(Math.random() * 5000));
    }
    nyJob.current = null;
    nyJob.phase = 'termine';
    nyJob.finishedAt = new Date().toISOString();
  } catch (e) {
    nyJob.phase = 'erreur';
    nyJob.errors.push(String((e && e.message) || e));
  } finally {
    nyJob.running = false;
  }
}
let nyAutoKicked = false;
async function nyAutoStart() {
  if (nyAutoKicked) return;
  nyAutoKicked = true;
  try {
    await nyLoadSent();
    await nyLoadPerso();
    const jids = await nyMemoryUsers();
    if (!jids.length) { note('voeux 2027: aucune cible'); return; }
    await nyBuildTargetList();
    note('voeux 2027: ' + nyTargets.length + ' contacts prives');
    if (nyTargets.length) nyRun().catch(() => {});
  } catch (e) { note('voeux 2027 erreur ' + e.message); }
}
function nySnapshot() {
  return { running: nyJob.running, phase: nyJob.phase, total: nyJob.total, named: nyJob.named, sent: nyJob.sent, failed: nyJob.failed, skipped: nyJob.skipped, perso: nyJob.perso, dejaEnvoyes: nySent.size, persoEnvoyes: nyPerso.size, startedAt: nyJob.startedAt, finishedAt: nyJob.finishedAt, current: nyJob.current, errors: nyJob.errors.slice(-10) };
}

// ---------- statut video de voeux 2027 (une seule fois) ----------
const STATUS_VIDEO_FILE = path.join(process.cwd(), 'assets', 'voeux_kybra_2027.mp4');
// Le statut video a ete publie le 1er janvier 2027 et vu par l utilisateur : on ne le repostera pas.
const STATUS_VIDEO_ALREADY_SENT = true;
const STATUS_VIDEO_CAPTION = '\uD83C\uDF77\uD83C\uDF89';
async function statusVideoAuto() {
  try {
    const done = await getKV('status:voeux2027');
    if (done) return;
    if (STATUS_VIDEO_ALREADY_SENT) { await setKV('status:voeux2027', 'envoye-2027-01-01').catch(() => {}); return; }
    if (!sock || !sock.user) return;
    await loadStatusPns().catch(() => {});
    const r = await publishStatusVideo(sock, STATUS_VIDEO_FILE, STATUS_VIDEO_CAPTION, Array.from(statusPns));
    if (r && r.ok) {
      await setKV('status:voeux2027', String(Date.now())).catch(() => {});
      note('statut video voeux envoye (' + r.viewers + ' destinataires)');
    } else {
      note('statut video voeux echec ' + ((r && r.error) || ''));
    }
  } catch (e) { note('statut video voeux err ' + e.message); }
}

// ---------- API web (site / admin) ----------
const app = express();
app.use(express.json({ limit: '200kb' }));

app.get('/', (req, res) => res.json({ service: 'kybra-baileys', ok: true, version: VERSION, cardUrl: WEBNOTE_URL }));

function secretOk(req) {
  if (!PAIR_SECRET) return false;
  return req.get('x-kybra-secret') === PAIR_SECRET || req.query.secret === PAIR_SECRET;
}

app.post('/api/admin', async (req, res) => {
  if (!secretOk(req)) return res.status(401).json({ error: 'unauthorized' });
  if (!sock || !sock.user) return res.status(503).json({ error: 'bot hors ligne' });
  const body = req.body || {};
  const action = String(body.action || '').trim();
  try {
    if (action === 'ping') return res.json({ ok: true, version: VERSION, user: sock.user.id });
    if (action === 'set_image_engine') {
      const key = String(body.key || '').trim();
      if (!key || key.length < 20) return res.status(400).json({ error: 'cle invalide' });
      await setKV('img:agnes_key', key);
      process.env.AGNES_API_KEY = key;
      return res.json({ ok: true, saved: true, engine: 'agnes' });
    }
    if (action === 'image_engine_status') {
      const key = process.env.AGNES_API_KEY || (await getKV('img:agnes_key').catch(() => null));
      return res.json({ ok: true, configured: Boolean(key) });
    }
    if (action === 'groups') {
      const all = await sock.groupFetchAllParticipating();
      const list = Object.values(all || {}).map((g) => ({ id: g.id, name: g.subject, members: (g.participants || []).length }));
      return res.json({ ok: true, groups: list });
    }
    if (action === 'config') {
      const out = await applyGroupConfig(body.group, body.patch || body.config || {});
      return res.json(out);
    }
    if (action === 'send') {
      const jid = await resolveGroup(sock, body.group);
      if (!jid) return res.status(404).json({ error: 'groupe introuvable' });
      await sock.sendMessage(jid, { text: String(body.text || '').slice(0, 3000) });
      return res.json({ ok: true, jid });
    }
    if (action === 'newyear_preview') {
      await nyLoadSent();
      await nyBuildTargetList();
      return res.json({ ok: true, total: nyTargets.length, dejaEnvoyes: nySent.size, nommes: nyTargets.filter((t) => t.name).length, destinataires: nyTargets.map((t) => ({ jid: idOf(t.jid).slice(0, 4) + '...' + idOf(t.jid).slice(-4), name: t.name || null, sent: nySent.has(t.jid) })) });
    }
    if (action === 'newyear_start') {
      await nyLoadSent();
      if (nyJob.running) return res.json(Object.assign({ ok: true, dejaEnCours: true }, nySnapshot()));
      if (!nyTargets.length) await nyBuildTargetList();
      nyRun().catch(() => {});
      return res.json({ ok: true, started: true });
    }
    if (action === 'newyear_status') {
      await nyLoadSent();
      return res.json(Object.assign({ ok: true, restants: Math.max(0, nyTargets.length - nySent.size) }, nySnapshot()));
    }
    if (action === 'kick') {
      const jid = await resolveGroup(sock, body.group);
      if (!jid) return res.status(404).json({ error: 'groupe introuvable' });
      const num = String(body.number || '').replace(/\D/g, '');
      if (!num) return res.status(400).json({ error: 'numero manquant' });
      await sock.groupParticipantsUpdate(jid, [num + '@s.whatsapp.net'], 'remove');
      return res.json({ ok: true, jid, number: num });
    }
    if (action === 'mute' || action === 'unmute') {
      const jid = await resolveGroup(sock, body.group);
      if (!jid) return res.status(404).json({ error: 'groupe introuvable' });
      await sock.groupSettingUpdate(jid, action === 'mute' ? 'announcement' : 'not_announcement');
      return res.json({ ok: true, jid });
    }
    if (action === 'status_video') {
      await loadStatusPns().catch(() => {});
      const r = await publishStatusVideo(sock, STATUS_VIDEO_FILE, String(body.caption || STATUS_VIDEO_CAPTION), Array.from(statusPns));
      if (r && r.ok) await setKV('status:voeux2027', String(Date.now())).catch(() => {});
      return res.json(r);
    }
    return res.status(400).json({ error: 'action inconnue' });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

app.get('/diag', (req, res) => {
  if (PAIR_SECRET && req.query.secret !== PAIR_SECRET) return res.status(401).json({ error: 'unauthorized' });
  res.json({
    connected: Boolean(sock && sock.user),
    version: VERSION,
    cardUrl: WEBNOTE_URL,
    lastSeen: lastSeenAt ? new Date(lastSeenAt).toISOString() : null,
    handled: handledIds.size,
    userId: sock && sock.user ? sock.user.id : null,
    aiErrors,
    aiState,
    contacts: contactIds.size,
    statusTargets: { pns: statusPns.size, known: knownJids.size, contacts: contactIds.size, lids: [...knownJids, ...contactsAdded].filter((j) => String(j).endsWith('@lid')).length, pnTails: Array.from(statusPns).map((j) => String(j).split('@')[0].slice(-4)), lidTails: [...knownJids, ...contactsAdded].filter((j) => String(j).endsWith('@lid')).map((j) => String(j).split('@')[0].slice(-4)) },
    groupIntro: groupIntro.length,
    features: featureStats,
    voices: voiceDiag(),
    rich: richStats,
    stickers: stickerStats,
    contactsAdded: contactsAdded.size,
    pseudos: pushNames.size,
    pseudosList: Array.from(pushNames.entries()).slice(-40).map(([k, v]) => ({ id: idOf(k).slice(-4), name: v })),
    voeux2027: nySnapshot(),
    voeuxDetails: nyTargets.map((t) => ({ id: idOf(t.jid).slice(0, 4) + '...' + idOf(t.jid).slice(-4), type: t.jid.endsWith('@lid') ? 'lid' : 'pn', name: t.name || null, source: t.source || '', sent: nySent.has(t.jid), perso: nyPerso.has(t.jid), canon: t.canon ? idOf(t.canon).slice(-4) : '' })),
    waContacts: sock && sock.contacts ? Object.keys(sock.contacts).length : -1,
    recent,
    inbound: inbound.slice(-40),
    waLogs: waLogs.slice(-30),
    uptime: Math.round(process.uptime()),
  });
});

app.get('/dbcheck', async (req, res) => {
  if (PAIR_SECRET && req.query.secret !== PAIR_SECRET) return res.status(401).json({ error: 'unauthorized' });
  const raw = String(process.env.SUPABASE_URL || '').trim();
  const key = process.env.SUPABASE_SERVICE_KEY || '';
  const base = raw.replace(/\/(rest|auth)\/v1\/?$/i, '').replace(/\/+$/, '');
  const out = { rawLength: raw.length, keySet: Boolean(key), base };
  const h = { apikey: key, Authorization: 'Bearer ' + key };
  if (base && key) {
    for (const t of ['wa_auth', 'wa_profiles', 'wa_memory']) {
      try {
        const r = await fetch(base + '/rest/v1/' + t + '?select=*&limit=1', { headers: h });
        out[t] = r.status;
        if (!r.ok) out[t + 'Body'] = (await r.text()).slice(0, 160);
      } catch (e) { out[t] = 'error:' + e.message; }
    }
  }
  res.json(out);
});

app.get('/debug', async (req, res) => {
  let admins = {};
  try { if (sock && sock.user) admins = await adminStatusMap(sock); } catch (e) { admins = { error: e.message }; }
  res.json({
    version: VERSION,
    connected: Boolean(sock && sock.user),
    uptime: Math.round(process.uptime()),
    features: featureStats,
    admins,
    notes: recent.slice(-20),
    pseudos: pushNames.size,
    pseudosList: Array.from(pushNames.entries()).slice(-40).map(([k, v]) => ({ id: idOf(k).slice(-4), name: v })),
    voeux2027: nySnapshot(),
    voeuxDetails: nyTargets.map((t) => ({ id: idOf(t.jid).slice(0, 4) + '...' + idOf(t.jid).slice(-4), type: t.jid.endsWith('@lid') ? 'lid' : 'pn', name: t.name || null, source: t.source || '', sent: nySent.has(t.jid), perso: nyPerso.has(t.jid), canon: t.canon ? idOf(t.canon).slice(-4) : '' })),
    waContacts: sock && sock.contacts ? Object.keys(sock.contacts).length : -1,
    inbound: inbound.slice(-40),
    waLogs: waLogs.slice(-30),
    images: imageDiag(),
    voices: voiceDiag(),
    rich: richStats,
    stickers: stickerStats,
    contactsAdded: contactsAdded.size,
  });
});

app.get('/health', (req, res) => {
  res.json({
    ok: true,
    connected: Boolean(sock && sock.user),
    version: VERSION,
    pairingPending: Boolean(lastQr),
    uptime: Math.round(process.uptime()),
    registered: Boolean(sock && sock.authState && sock.authState.creds && sock.authState.creds.registered),
    ts: Date.now(),
  });
});

app.get('/pair', async (req, res) => {
  if (PAIR_SECRET && req.query.secret !== PAIR_SECRET) return res.status(401).json({ error: 'unauthorized' });
  if (!sock) return res.status(503).json({ error: 'socket not ready, retry in 10s' });
  if (sock.authState && sock.authState.creds && sock.authState.creds.registered) {
    return res.json({ registered: true, connected: Boolean(sock.user) });
  }
  if (!PHONE) return res.status(400).json({ error: 'WA_PHONE missing' });
  if (!pairingCode && !lastQr) return res.status(503).json({ error: 'socket not ready for pairing, retry in 10s' });
  try {
    if (!pairingCode) pairingCode = await sock.requestPairingCode(PHONE);
    const formatted = String(pairingCode).match(/.{1,4}/g).join('-');
    res.json({ code: formatted, phone: PHONE, ready: Boolean(lastQr) });
  } catch (e) {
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
    res.status(500).end();
  }
}

app.get('/qr.png', qrPng);

app.get('/qrjson', (req, res) => {
  if (PAIR_SECRET && req.query.secret !== PAIR_SECRET) return res.status(401).json({ error: 'unauthorized' });
  const registered = Boolean(sock && sock.authState && sock.authState.creds && sock.authState.creds.registered);
  res.json({ qr: lastQr, registered, connected: Boolean(sock.user) });
});

app.get('/qr', (req, res) => {
  if (PAIR_SECRET && req.query.secret !== PAIR_SECRET) return res.status(401).send('unauthorized');
  res.type('html').send(QR_PAGE(req.query.secret || ''));
});

app.get('/code', (req, res) => {
  if (PAIR_SECRET && req.query.secret !== PAIR_SECRET) return res.status(401).json({ error: 'unauthorized' });
  if (!pairingCode) return res.status(404).json({ error: 'no code yet' });
  res.json({ code: String(pairingCode).match(/.{1,4}/g).join('-'), phone: PHONE });
});

app.get('/reset', async (req, res) => {
  if (PAIR_SECRET && req.query.secret !== PAIR_SECRET) return res.status(401).json({ error: 'unauthorized' });
  pairingCode = null;
  lastQr = null;
  await clearSession();
  res.json({ ok: true, cleared: true });
});

app.listen(PORT, () => console.log('listening on', PORT, 'version', VERSION));

start().catch((e) => {
  console.error('start failed', e);
});
