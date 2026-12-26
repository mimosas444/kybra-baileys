// Commandes, moderation, rappels, sondages, evenements, statuts et stickers.
import fs from 'node:fs';
import path from 'node:path';
import { downloadMediaMessage } from 'baileys';
import { listTasks, saveTask, removeTask, getUsage, bumpUsage, getKV, setKV } from './store.js';
import {
  MENU_TEXT, ANNOUNCE_TEXT, ANNOUNCE_DETAILS, OWNER_NAME, OWNER_PHONE, OWNER_PHONES, CHANNEL_URL, CHANNEL_JID,
  TZ_OFFSET_H, INSULT_WORDS, LINK_WORDS, VERSION, WEBNOTE_URL, CREATOR_TITLE, DEFAULT_RULES, DAILY_IMAGE_LIMIT,
} from './config.js';
import { sendButtons, sendCarouselForQuery } from './rich.js';
import { pickBuiltinSticker } from './stickers.js';

const idOf = (j) => String(j || '').split('@')[0].split(':')[0];
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’`]/g, "'");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STICKER_DIR = path.join(process.cwd(), 'stickers');

let tasks = [];
const groupCfg = new Map();
const warnings = new Map();
const groupCache = new Map();
const pending = new Map();
const spamWatch = new Map();
const rateWatch = new Map();
const recentMsgs = new Map();
const notAdminWarn = new Map();
const webnotePending = new Map();

let getSock = () => null;
let generate = async () => null;
let getTargets = () => [];

export const stats = {
  reminders: 0, moderated: 0, kicked: 0, warned: 0, polls: 0, events: 0,
  statuses: 0, channel: 0, groups: 0, stickers: 0, commands: 0, statusError: null, statusStage: null, statusAt: null, lastPollError: null, lastEventError: null,
  purged: 0, delFailed: 0, images: 0, lists: 0, welcomes: 0,
};

function note() {}

// ---------- identite ----------
export function ownerVcard() {
  return [
    'BEGIN:VCARD',
    'VERSION:3.0',
    'N:;' + OWNER_NAME + ';;;',
    'FN:' + OWNER_NAME + ' · WebNote',
    'ORG:WebNote',
    'TITLE:' + CREATOR_TITLE,
    'TEL;type=CELL;type=VOICE;waid=' + OWNER_PHONE + ':+' + OWNER_PHONE,
    'URL:' + 'https://webnote-gold.vercel.app/u/kenny',
    'NOTE:' + CREATOR_TITLE + ' · WebNote · webnote-gold.vercel.app/u/kenny',
    'END:VCARD',
  ].join('\n');
}

export async function sendOwnerCard(sock, jid, quoted) {
  await sock.sendMessage(
    jid,
    { contacts: { displayName: OWNER_NAME + ' · WebNote', contacts: [{ vcard: ownerVcard() }] } },
    quoted ? { quoted } : undefined
  );
  await new Promise((r) => setTimeout(r, 700));
  await sock.sendMessage(
    jid,
    { text: OWNER_CARD_TEXT },
    quoted ? { quoted } : undefined
  );
}

const OWNER_CARD_TEXT = [
  '🌐 *WebNote.*',
  '_Messages anonymes_',
  'https://webnote-gold.vercel.app',
  '',
  '👤 Mon créateur : Kenny',
  'https://webnote-gold.vercel.app/u/kenny',
].join('\n');
const OWNER_PINGS = [
  'Voilà sa fiche 👇',
  'C est Kenny, le boss 😎 tu peux le joindre ici : https://wa.me/50935196415',
  'Kenny, le goat en automatisation 🐐 sa carte est juste en dessous 👇',
  'Lui, c est Kenny, celui qui m a créé. Tiens, sa fiche 👇',
  'Pour le joindre direct : https://wa.me/50935196415 (sa fiche suit 👇)',
  'Kenny ? le boss derrière moi 😌 regarde en dessous 👇',
  'sa fiche est là 👇',
  'Tiens, la carte de Kenny 👇',
  'C est lui qui m a fait 😏 https://wa.me/50935196415',
];

export async function sendMenu(sock, jid, quoted) {
  await sock.sendMessage(jid, { text: MENU_TEXT }, quoted ? { quoted } : undefined);
}

export async function sendChannel(sock, jid, quoted) {
  const text = [
    '📣 *Ma chaine WhatsApp*',
    CHANNEL_URL,
    '',
    '_Une actu utile ou un sondage par semaine, sans spam._',
  ].join('\n');
  await sock.sendMessage(jid, { text }, quoted ? { quoted } : undefined);
}

export async function sendAnnouncementDetails(sock, jid, quoted) {
  await sock.sendMessage(jid, { text: ANNOUNCE_DETAILS }, quoted ? { quoted } : undefined);
}

export async function sendAnnouncement(sock, jid) {
  const ok = await sendButtons(sock, jid, {
    body: ANNOUNCE_TEXT,
    footer: '© KYBRA IA',
    buttons: [
      { id: 'kybra_update_more', text: 'Voir les nouveautés' },
      { id: 'kybra_update_ok', text: 'OK' },
    ],
    fallbackText: ANNOUNCE_TEXT,
  }).catch(() => false);
  if (!ok) note('announce fallback ' + jid);
}

// ---------- temps (Haiti, UTC-5) ----------
function parts(d) {
  const x = new Date(d.getTime() - TZ_OFFSET_H * 3600 * 1000);
  return { y: x.getUTCFullYear(), mo: x.getUTCMonth(), d: x.getUTCDate(), h: x.getUTCHours(), mi: x.getUTCMinutes(), dow: x.getUTCDay() };
}
function fromLocal(y, mo, d, h, mi) {
  return new Date(Date.UTC(y, mo, d, h + TZ_OFFSET_H, mi, 0, 0));
}
export function fmt(d) {
  const p = parts(d);
  return String(p.h).padStart(2, '0') + 'h' + String(p.mi).padStart(2, '0');
}
export function fmtFull(d) {
  const p = parts(d);
  const today = parts(new Date());
  const sameDay = p.y === today.y && p.mo === today.mo && p.d === today.d;
  const t = fmt(d);
  if (sameDay) return "aujourd'hui a " + t;
  return String(p.d).padStart(2, '0') + '/' + String(p.mo + 1).padStart(2, '0') + ' a ' + t;
}

const MONTHS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

// Analyse une expression de temps et renvoie { at, matched } (matched = texte exact a retirer).
export function parseWhen(raw, now) {
  const base = now || new Date();
  const s = String(raw || '');
  const t = norm(s);
  let m;

  m = /^\s*(\d{1,4})\s*(minutes?|mins?|mn|m)\b/i.exec(s);
  if (m) {
    const mins = +m[1];
    if (mins > 0 && mins <= 60 * 24 * 14) return { at: new Date(base.getTime() + mins * 60000), matched: m[0].trim() };
  }

    m = /dans\s+(\d{1,3})\s*(?:h|heures?|hrs?)\s*(\d{1,2})?\s*(?:min|minutes?)?/i.exec(s);
  if (m) return { at: new Date(base.getTime() + (+m[1] * 60 + (m[2] ? +m[2] : 0)) * 60000), matched: m[0] };

  m = /dans\s+(\d{1,4})\s*(secondes?|secs?|minutes?|mins?|mn|m)\b/i.exec(s);
  if (m) return { at: new Date(base.getTime() + (+m[1]) * (/^s/i.test(m[2]) ? 1000 : 60000)), matched: m[0] };

  m = /dans\s+(un\s+quart\s+d'?heure|une?\s+demi[- ]?heure|une?\s+heure|deux\s+heures)/i.exec(s);
  if (m) {
    const k = norm(m[1]);
    const mins = k.includes('quart') ? 15 : k.includes('demi') ? 30 : k.includes('deux') ? 120 : 60;
    return { at: new Date(base.getTime() + mins * 60000), matched: m[0] };
  }

  const p = parts(base);
  let dayShift = null;
  if (/apres[- ]demain/.test(t)) dayShift = 2;
  else if (/\bdemain\b/.test(t)) dayShift = 1;
  else if (/aujourd'?hui/.test(t)) dayShift = 0;

  let hh = null;
  let mi = null;
  m = /(?:^|[^\d])(\d{1,2})\s*(?:h|:)\s*(\d{2})?/.exec(s);
  if (m) {
    const h = +m[1];
    const mn = m[2] ? +m[2] : 0;
    if (h <= 24 && mn < 60) { hh = h; mi = mn; }
  }
  if (hh === null && /(matin)/.test(t)) { hh = 8; mi = 0; }
  if (hh === null && /(soir)/.test(t)) { hh = 20; mi = 0; }
  if (hh === null && /(apres[- ]midi)/.test(t)) { hh = 15; mi = 0; }

  let wd = -1;
  for (let i = 0; i < DAYS.length; i++) if (new RegExp('\\b' + DAYS[i] + '\\b').test(t)) wd = i;

  let day = null;
  let month = null;
  let year = null;
  m = /(?:^|[^\d])(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{2,4}))?/.exec(s);
  if (m) {
    day = +m[1];
    month = +m[2] - 1;
    if (m[3]) year = +m[3] < 100 ? 2000 + +m[3] : +m[3];
  } else {
    m = /(\d{1,2})\s+(janvier|fevrier|février|mars|avril|mai|juin|juillet|aout|août|septembre|octobre|novembre|decembre|décembre)/i.exec(s);
    if (m) {
      day = +m[1];
      month = MONTHS.indexOf(norm(m[2]));
    }
  }

  let matched = '';
  if (m) matched = m[0];

  if (hh !== null) {
    let y = p.y;
    let mo = p.mo;
    let d = p.d;
    if (day !== null && month !== null) {
      d = day; mo = month; y = year || p.y;
      if (new Date(y, mo, d) < new Date(p.y, p.mo, p.d)) y += 1;
    } else if (wd >= 0) {
      d = p.d + ((wd - p.dow + 7) % 7);
    } else if (dayShift !== null) {
      d = p.d + dayShift;
    }
    let at = fromLocal(y, mo, d, hh, mi);
    if (at.getTime() <= base.getTime() + 20000) {
      if (day !== null || wd >= 0 || dayShift !== null) at = fromLocal(y, mo, d + 1, hh, mi);
      else at = fromLocal(p.y, p.mo, p.d + 1, hh, mi);
    }
    if (!matched) matched = String(hh) + 'h';
    const extra = /demain|aujourd'?hui|matin|soir|apres[- ]midi/.exec(s);
    if (extra && !matched.includes(extra[0])) matched = extra[0] + ' ' + matched;
    return { at, matched };
  }

  if (dayShift !== null) {
    const at = fromLocal(p.y, p.mo, p.d + dayShift, 9, 0);
    return { at, matched: /apres[- ]demain/.test(t) ? 'apres-demain' : /\bdemain\b/.test(t) ? 'demain' : "aujourd'hui" };
  }

  if (wd >= 0) {
    const d = p.d + ((wd - p.dow + 7) % 7 || 7);
    return { at: fromLocal(p.y, p.mo, d, 9, 0), matched: DAYS[wd] };
  }

  if (day !== null && month !== null) {
    const y = year || p.y;
    return { at: fromLocal(y, month, day, 9, 0), matched: matched || day + '/' + (month + 1) };
  }

  return null;
}

function cleanBody(raw) {
  return String(raw || '')
    .replace(/^[\s,;:.-]+/, '')
    .replace(/^\s*(de|des|du|d'|d|que|qu'|pour|to|a|à)\s+/i, '')
    .replace(/\s+(de|d'|que|qu')\s*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .replace(/^[,;:.\-–—\s]+/, '');
}

// ---------- rappels ----------
const REMIND_VERB = /(rappelle[- ]?moi|rappelle|\brappel\b|remind(?:er)? me|\bremind\b|sonje|memoriz|rapel|fais[- ]moi penser|fais moi penser|pense a me rappeler|pa bliye|oublie pas de me)/i;
const REMIND_HINT = /(rappelle|rappel|remind|sonje|rapel|fais[- ]moi penser|fais moi penser|pense a me|pa bliye|oublie pas de me|n'?oublie pas de me|remember to)/i;

function stripTimeExpressions(raw) {
  let s = String(raw || '');
  const pats = [
    /dans\s+\d{1,3}\s*(?:h|heures?|hrs?)\s*\d{0,2}\s*(?:min(?:utes?)?)?/gi,
    /dans\s+\d{1,4}\s*(?:secondes?|secs?|minutes?|mins?|mn|m)\b/gi,
    /dans\s+(?:un\s+quart\s+d'?heure|une?\s+demi[- ]?heure|une?\s+heure|deux\s+heures)/gi,
    /\b(?:apr[èe]s[- ]demain|demain|aujourd'?hui)\b/gi,
    /\b(?:ce\s+matin|ce\s+soir|cet?\s+apr[èe]s[- ]midi)\b/gi,
    /\b(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/gi,
    /\b(?:le\s+)?\d{1,2}\s*[/.-]\s*\d{1,2}(?:\s*[/.-]\s*\d{2,4})?\b/g,
    /\b\d{1,2}\s+(?:janvier|fevrier|février|mars|avril|mai|juin|juillet|aout|août|septembre|octobre|novembre|decembre|décembre)\b/gi,
    /\b(?:[àa]|vers)\s*\d{1,2}\s*(?:h|:)\s*\d{0,2}\b/gi,
    /\b\d{1,2}\s*(?:h|:)\s*\d{0,2}\b/gi,
    /\b\d{1,4}\s*(?:minutes?|mins?|mn|m)\b/gi,
    /\b(?:matin|soir|apres[- ]midi|apr[èe]s[- ]midi)\b/gi,
  ];
  for (const pat of pats) s = s.replace(pat, ' ');
  return s.replace(/\s+/g, ' ').trim();
}

export function parseReminder(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const explicit = /^\/(?:rappel|remind|rappelmoi)\b/i.test(raw);
  const s = norm(raw);
  const hasVerb = REMIND_VERB.test(s) || explicit;
  if (!hasVerb) return null;
  let core = raw
    .replace(/^\s*\/(?:rappel|remind|rappelmoi)\b/i, ' ')
    .replace(/^\s*(?:kybra|bot)\b[\s,:;-]*/i, ' ')
    .replace(/\brappelle[\s-]?moi\b/gi, ' ')
    .replace(/\brappel[\s-]?moi\b/gi, ' ')
    .replace(/\brappelle\b/gi, ' ')
    .replace(/\brappel\b/gi, ' ')
    .replace(/\bremind(?:er)?\s+me\b/gi, ' ')
    .replace(/\bremind\b/gi, ' ')
    .replace(/\bsonje\b/gi, ' ')
    .replace(/\brapel\b/gi, ' ')
    .replace(/\b(s'?il te plait|stp|svp)\b/gi, ' ');
  const when = parseWhen(core.replace(/\bnan\b/gi, 'dans'));
  if (!when) return null;
  if (when.at.getTime() < Date.now() - 60000) return null;
  const rest = stripTimeExpressions(core);
  const body = cleanBody(rest);
  if (!body) return null;
  return { at: when.at, body: body.slice(0, 300) };
}

async function createReminder(jid, rem, author) {
  const id = Math.random().toString(36).slice(2, 8);
  const task = { id, kind: 'reminder', jid, author: author || null, text: rem.body, at: rem.at.toISOString() };
  await saveTask(task);
  tasks.push(task);
  stats.reminders++;
  return task;
}

function myReminders(jid, author) {
  return tasks.filter((x) => x.kind === 'reminder' && (x.jid === jid || (author && x.author === author)));
}


async function aiParseReminder(text) {
  try {
    const now = new Date();
    const p = parts(now);
    const localIso = p.y + '-' + String(p.mo + 1).padStart(2, '0') + '-' + String(p.d).padStart(2, '0') + ' ' + String(p.h).padStart(2, '0') + ':' + String(p.mi).padStart(2, '0');
    const prompt = [
      'Tu es un extracteur de rappels. Heure locale actuelle en Haiti (UTC-5) : ' + localIso + '.',
      'Message recu : "' + String(text || '').replace(/"/g, ' ').slice(0, 500) + '"',
      "Si ce message demande bien de creer un rappel (francais, creole haitien ou anglais), reponds UNIQUEMENT par un JSON valide : {\"task\":\"la chose a rappeler, courte, sans le verbe ni l heure\",\"minutes\":nombre entier de minutes a partir de maintenant}.",
      'Exemples : "dans 20 min" = 20 ; "dans 2h" = 120 ; "ce soir" sans heure = minutes jusqu a 20h ; "demain" sans heure = minutes jusqu a demain 9h ; une heure ou une date precise = minutes correspondantes. Maximum 43200.',
      'Si ce n est pas une demande de rappel, reponds UNIQUEMENT : {"task":"","minutes":0}',
    ].join('\n');
    const out = await generate([], prompt);
    const m = String(out || '').match(/\{[\s\S]*\}/);
    if (!m) return null;
    const j = JSON.parse(m[0]);
    const mins = Number(j.minutes);
    const task = String(j.task || '').trim();
    if (!task || !isFinite(mins) || mins <= 0 || mins > 43200) return null;
    return { at: new Date(Date.now() + mins * 60000), body: task.slice(0, 300) };
  } catch (e) { return null; }
}

// ---------- groupes ----------
async function meta(sock, jid, fresh) {
  const hit = groupCache.get(jid);
  if (!fresh && hit && Date.now() - hit.at < 2 * 60 * 1000) return hit.md;
  const md = await sock.groupMetadata(jid);
  groupCache.set(jid, { md, at: Date.now() });
  return md;
}

function myIds(sock) {
  const u = (sock && sock.user) || {};
  return [idOf(u.id), idOf(u.lid), idOf(u.phoneNumber)].filter(Boolean);
}

function participantOf(md, jid, pn) {
  const ids = [jid, pn].filter(Boolean).map(idOf);
  if (!ids.length) return null;
  return (md.participants || []).find((p) =>
    [p.id, p.lid, p.phoneNumber].filter(Boolean).some((x) => ids.includes(idOf(x)))
  ) || null;
}

function isBotAdmin(sock, md) {
  const ids = myIds(sock);
  const me = (md.participants || []).find((p) =>
    [p.id, p.lid, p.phoneNumber].filter(Boolean).some((x) => ids.includes(idOf(x)))
  );
  return !!(me && (me.admin === 'admin' || me.admin === 'superadmin'));
}

export async function botAdmin(sock, jid) {
  try { const md = await meta(sock, jid, true); return isBotAdmin(sock, md); } catch (e) { return false; }
}

export async function moderationOff(jid) {
  return !cfgFor(jid).mod;
}

function isOwnerPn(pn) {
  const id = idOf(pn);
  if (!id) return false;
  return OWNER_PHONES.includes(id);
}

// ---------- configuration de groupe ----------
function cfgFor(jid) {
  let c = groupCfg.get(jid);
  if (!c) {
    c = { mod: true, antilink: false, antispam: true, maxWarnings: 2, rules: DEFAULT_RULES, welcome: '', goodbye: '' };
    groupCfg.set(jid, c);
  }
  return c;
}

async function saveCfg(jid, c) {
  groupCfg.set(jid, c);
  await saveTask({ id: 'cfg-' + jid, kind: 'groupcfg', jid, cfg: c, at: new Date().toISOString() }).catch(() => {});
}

export function getGroupConfig(jid) { return cfgFor(jid); }

export async function applyGroupConfig(ref, patch) {
  const sock = getSock();
  if (!sock || !sock.user) return { ok: false, error: 'bot hors ligne' };
  const jid = await resolveGroup(sock, ref);
  if (!jid) return { ok: false, error: 'groupe introuvable' };
  const c = Object.assign({}, cfgFor(jid), patch || {});
  await saveCfg(jid, c);
  return { ok: true, jid, cfg: c };
}

export async function resolveGroup(sock, ref) {
  const raw = String(ref || '').trim();
  if (!raw) return null;
  if (raw.endsWith('@g.us')) return raw;
  try {
    const code = raw.match(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/);
    if (code) {
      const info = await sock.groupGetInviteInfo(code[1]);
      if (info && info.id) return info.id;
    }
    const all = await sock.groupFetchAllParticipating();
    const list = Object.values(all || {});
    const clean = norm(raw);
    const exact = list.find((g) => norm(g.subject) === clean);
    if (exact) return exact.id;
    const partial = list.find((g) => norm(g.subject).includes(clean));
    return partial ? partial.id : null;
  } catch (e) {
    return null;
  }
}

// ---------- moderation ----------
function mangle(s) {
  return norm(s)
    .replace(/[0]/g, 'o').replace(/[1|!]/g, 'i').replace(/[3]/g, 'e')
    .replace(/[4@]/g, 'a').replace(/[5$]/g, 's').replace(/[7]/g, 't')
    .replace(/(.)\1{2,}/g, '$1$1');
}

export function detectInsult(text) {
  const s = ' ' + mangle(text).replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ') + ' ';
  for (const w of INSULT_WORDS) {
    const t = mangle(w);
    if (t.includes(' ') ? s.includes(' ' + t + ' ') : new RegExp('(^|[^a-z])' + t + '([^a-z]|$)').test(s)) return w;
  }
  return null;
}

function detectLink(text) {
  const s = norm(text);
  for (const w of LINK_WORDS) if (s.includes(norm(w))) return w;
  if (/\b[a-z0-9-]+\.(com|ht|org|net|io|co|fr|ai|app|dev|me|info|link|xyz)\b/.test(s)) return 'lien';
  return null;
}

function detectSpam(jid, sender) {
  const key = jid + '|' + idOf(sender);
  const now = Date.now();
  const list = (spamWatch.get(key) || []).filter((t) => now - t < 12000);
  list.push(now);
  spamWatch.set(key, list);
  return list.length >= 6;
}

async function deleteMsg(sock, jid, msg) {
  try {
    await sock.sendMessage(jid, { delete: msg.key });
    return true;
  } catch (e) {
    return false;
  }
}

const GROUP_WARN_LINES = [
  '😌 @TAG, on se calme. REASON. Avertissement N/MAX. La prochaine, je te sors.',
  '🥱 @TAG, le respect c est pas optionnel. REASON. Avertissement N/MAX.',
  '😏 @TAG, t as testé ta modération. REASON. Avertissement N/MAX. Prochain écart = dehors.',
  '🧊 @TAG, ici on parle correctement. REASON. Avertissement N/MAX.',
];
const GROUP_KICK_LINES = [
  '🚪 @TAG est exclu : REASON. La porte était ouverte, fallait juste parler correctement.',
  '👋 @TAG prend la sortie : REASON. Pas de rancune.',
  '🧊 @TAG est exclu : REASON. Ici, le respect passe avant tout.',
];
async function sanction(sock, jid, targetJid, reason) {
  const cfg = cfgFor(jid);
  const key = jid + '|' + idOf(targetJid);
  const n = (warnings.get(key) || 0) + 1;
  warnings.set(key, n);
  stats.warned++;
  const tag = '@' + idOf(targetJid);
  if (n < cfg.maxWarnings) {
    const tpl = GROUP_WARN_LINES[Math.floor(Math.random() * GROUP_WARN_LINES.length)];
    const text = tpl.replace('@TAG', tag).replace('REASON', reason).replace('N', String(n)).replace('MAX', String(cfg.maxWarnings));
    await sock.sendMessage(jid, { text, mentions: [targetJid] }).catch(() => {});
  } else {
    warnings.delete(key);
    const tpl = GROUP_KICK_LINES[Math.floor(Math.random() * GROUP_KICK_LINES.length)];
    const text = tpl.replace('@TAG', tag).replace('REASON', reason);
    await sock.sendMessage(jid, { text, mentions: [targetJid] }).catch(() => {});
    try {
      await sock.groupParticipantsUpdate(jid, [targetJid], 'remove');
      stats.kicked++;
    } catch (e) {}
  }
}

export async function moderateGroup(ctx) {
  const { sock, msg, jid, text, sender, senderPn } = ctx;
  if (!jid || !jid.endsWith('@g.us')) return false;
  let md;
  try { md = await meta(sock, jid); } catch (e) { return false; }
  const cfg = cfgFor(jid);
  if (!cfg.mod) return false;
  if (!isBotAdmin(sock, md)) {
    if (detectInsult(text)) {
      const last = notAdminWarn.get(jid) || 0;
      if (Date.now() - last > 6 * 3600 * 1000) {
        notAdminWarn.set(jid, Date.now());
        await sock.sendMessage(jid, { text: 'Je vois du langage inapproprie, mais je ne suis pas admin ici. Nomme-moi admin et je nettoie tout seul.' }).catch(() => {});
      }
    }
    return false;
  }

  const who = senderPn || sender;
  if (isOwnerPn(who)) return false;
  const target = participantOf(md, sender, senderPn);
  if (target && (target.admin === 'admin' || target.admin === 'superadmin')) return false;

  const insult = detectInsult(text);
  const link = cfg.antilink ? detectLink(text) : null;
  const spam = cfg.antispam ? detectSpam(jid, who) : false;
  const reason = insult ? 'langage inapproprie' : link ? 'lien non autorise' : spam ? 'spam' : null;
  if (!reason) return false;

  const removed = await deleteMsg(sock, jid, msg);
  if (!removed) { stats.delFailed++; return false; }
  stats.moderated++;
  await sanction(sock, jid, who, reason);
  return true;
}

// ---------- actions d'administration ----------
function quotedKey(msg, jid) {
  const m = msg.message || {};
  const ext = m.extendedTextMessage || m.imageMessage || m.videoMessage || m.documentMessage || m.stickerMessage || m.audioMessage || {};
  const ci = ext.contextInfo;
  if (!ci || !ci.stanzaId) return null;
  return { remoteJid: jid, id: ci.stanzaId, participant: ci.participant || undefined, fromMe: false };
}

function targetOf(msg, text) {
  const m = msg.message || {};
  const ext = m.extendedTextMessage || m.imageMessage || m.videoMessage || m.documentMessage || m.stickerMessage || {};
  const ci = ext.contextInfo || {};
  if (ci.mentionedJid && ci.mentionedJid.length) return String(ci.mentionedJid[0]);
  if (ci.participant) return String(ci.participant);
  const num = String(text || '').match(/\+?(\d{8,15})/);
  return num ? num[1] + '@s.whatsapp.net' : null;
}

async function requesterInfo(sock, jid, sender, senderPn) {
  const md = await meta(sock, jid, true).catch(() => null);
  const p = md ? participantOf(md, sender, senderPn) : null;
  return { md, p, owner: isOwnerPn(senderPn || sender), creator: !!(p && p.admin === 'superadmin') };
}

export async function executiveAction(sock, jid, sender, msg, text, kind, senderPn) {
  const { md, p, owner, creator } = await requesterInfo(sock, jid, sender, senderPn);
  if (!md) return 'Je n arrive pas a lire ce groupe.';
  if (!isBotAdmin(sock, md)) return 'Je ne suis pas admin ici. Nomme-moi admin et redemande.';
  if (!owner && !creator) return 'Reserve au createur du groupe.';
  const target = targetOf(msg, text);
  if (!target) return 'Cite le membre (@nom) ou reponds a son message.';
  const tp = participantOf(md, target);
  if (!tp) return 'Cette personne n est pas dans le groupe.';
  const tid = tp.id || target;
  if (myIds(sock).includes(idOf(tid))) return 'Je ne vais pas m exclure moi-meme.';
  if (tp.admin === 'superadmin') return 'Le createur du groupe est intouchable.';
  if (tp.admin === 'admin' && !owner && !creator) return 'Seul le createur peut toucher a un admin.';
  if (tp.admin === 'admin' && kind !== 'demote') return 'C est un admin : retrograde-le d abord.';

  if (kind === 'kick') {
    await sock.groupParticipantsUpdate(jid, [tid], 'remove');
    stats.kicked++;
    await sock.sendMessage(jid, { text: '🚪 @' + idOf(tid) + ' a ete exclu par l admin.', mentions: [tid] });
    return null;
  }
  if (kind === 'warn') {
    await sanction(sock, jid, tid, 'avertissement manuel');
    return null;
  }
  if (kind === 'unwarn') {
    warnings.delete(jid + '|' + idOf(tid));
    await sock.sendMessage(jid, { text: '✅ Avertissements de @' + idOf(tid) + ' remis a zero.', mentions: [tid] });
    return null;
  }
  if (kind === 'promote') {
    await sock.groupParticipantsUpdate(jid, [tid], 'promote');
    await sock.sendMessage(jid, { text: '⭐ @' + idOf(tid) + ' est maintenant admin.', mentions: [tid] });
    return null;
  }
  if (kind === 'demote') {
    await sock.groupParticipantsUpdate(jid, [tid], 'demote');
    await sock.sendMessage(jid, { text: '⬇️ @' + idOf(tid) + ' n est plus admin.', mentions: [tid] });
    return null;
  }
  return null;
}

// ---------- sondages, evenements et confirmations ----------
function setPending(jid, kind, data, author) {
  pending.set(jid, { kind, data, author, at: Date.now() });
}
export function stampPending(jid, author) {
  const p = pending.get(jid);
  if (p) p.author = author;
}

export function hasPending(jid) {
  const p = pending.get(jid);
  if (!p) return false;
  if (Date.now() - p.at > 15 * 60 * 1000) { pending.delete(jid); return false; }
  return true;
}

export async function proposePoll(sock, jid, question, options, quoted, direct) {
  const opts = options.map((o) => String(o).trim()).filter(Boolean).slice(0, 12);
  if (!question || opts.length < 2) {
    await sock.sendMessage(jid, { text: 'Format : `/sondage Ta question | Choix 1 | Choix 2`' }, quoted ? { quoted } : undefined);
    return false;
  }
  setPending(jid, 'poll', { question: String(question).slice(0, 200), options: opts });
  if (direct) {
    const okDirect = await sendPollNative(sock, jid, question, opts);
    pending.delete(jid);
    if (!okDirect) await sock.sendMessage(jid, { text: 'Je n ai pas reussi a creer le sondage. Reessaie dans un instant.' }).catch(() => {});
    return okDirect;
  }
  const preview = [
    '*📊 Apercu du sondage*',
    '',
    '*' + String(question).slice(0, 200) + '*',
    ...opts.map((o) => '○ ' + o),
    '',
    '_Reponds *ok* pour publier, ou *annule*._',
  ].join('\n');
  await sock.sendMessage(jid, { text: preview }, quoted ? { quoted } : undefined);
  await sendButtons(sock, jid, {
    title: 'Sondage prêt',
    body: 'Je publie ce sondage ?',
    footer: 'Kybra',
    buttons: [{ id: 'ok', text: 'Oui, publier' }, { id: 'annule', text: 'Non, annuler' }],
    quoted,
  }).catch(() => false);
  return true;
}

export async function proposeEvent(sock, jid, ev, quoted, direct) {
  if (!ev || !ev.name || !ev.start) {
    await sock.sendMessage(jid, { text: 'Format : `/event Nom | 24/12 20h | Lieu | Description`' }, quoted ? { quoted } : undefined);
    return false;
  }
  setPending(jid, 'event', ev);
  if (direct) {
    const okD = await sendEvent(sock, jid, ev);
    if (!okD) {
      await sock.sendMessage(jid, { text: 'Je n ai pas reussi a creer l evenement. Reessaie dans un instant.' }).catch(() => {});
      pending.delete(jid);
      return false;
    }
    pending.delete(jid);
    return true;
  }
  const lines = [
    '*🗓️ Apercu de l evenement*',
    '',
    '*' + ev.name + '*',
    '🕒 ' + fmtFull(ev.start) + (ev.end ? ' → ' + fmt(ev.end) : ''),
  ];
  if (ev.location) lines.push('📍 ' + ev.location);
  if (ev.description) lines.push('', '_' + ev.description + '_');
  lines.push('', '_Reponds *ok* pour creer, ou *annule*._');
  await sock.sendMessage(jid, { text: lines.join('\n') }, quoted ? { quoted } : undefined);
  await sendButtons(sock, jid, {
    title: 'Événement prêt',
    body: 'Je crée cet événement ?',
    footer: 'Kybra',
    buttons: [{ id: 'ok', text: 'Oui, créer' }, { id: 'annule', text: 'Non, annuler' }],
    quoted,
  }).catch(() => false);
  return true;
}

async function sendEvent(sock, jid, ev) {
  try {
    const startDate = ev.start instanceof Date ? ev.start : new Date(ev.start);
    if (isNaN(startDate.getTime())) throw new Error('date de debut invalide');
    const endDate = ev.end ? (ev.end instanceof Date ? ev.end : new Date(ev.end)) : new Date(startDate.getTime() + 2 * 3600 * 1000);
    const content = { event: {
      name: String(ev.name || 'Evenement').slice(0, 120),
      description: String(ev.description || '').slice(0, 300),
      startDate,
      endDate: isNaN(endDate.getTime()) ? undefined : endDate,
      location: ev.location ? { name: String(ev.location).slice(0, 120), degreesLatitude: 0, degreesLongitude: 0 } : undefined,
      extraGuestsAllowed: true,
    } };
    const msg = await sock.sendMessage(jid, content);
    if (!msg) throw new Error('aucun message genere');
    stats.events++;
    stats.lastEventError = null;
    return true;
  } catch (e) {
    stats.lastEventError = (e && e.message) || String(e);
    return false;
  }
}

export async function confirmPending(sock, jid, text, author) {
  const p = pending.get(jid);
  if (!p) return false;
  if (p.author && author && idOf(p.author) !== idOf(author)) return false;
  if (Date.now() - p.at > 15 * 60 * 1000) { pending.delete(jid); return false; }
  const s = norm(text).trim();
  if (/^(annule|annuler|non|stop|laisse|pas maintenant|cancel)\b/.test(s)) {
    pending.delete(jid);
    await sock.sendMessage(jid, { text: 'Ok, j annule. Rien n a ete publie.' });
    return true;
  }
  if (!/^(ok+|okay|oui|yep|vas[- ]?y|go|c'?est bon|envoie|publie|valide|d'?accord|parfait|👍)\b/.test(s)) return false;
  pending.delete(jid);
  if (p.kind === 'poll') {
    const okPoll = await sendPollNative(sock, jid, p.data.question, p.data.options);
    if (!okPoll) await sock.sendMessage(jid, { text: 'Je n ai pas reussi a publier le sondage. Reessaie dans un instant.' }).catch(() => {});
    return true;
  }
  if (p.kind === 'event') {
    const okEv = await sendEvent(sock, jid, p.data);
    if (!okEv) await sock.sendMessage(jid, { text: 'Je n ai pas reussi a creer l evenement. Reessaie dans un instant.' }).catch(() => {});
    return true;
  }
  return true;
}

// ---------- stickers ----------
export async function saveIncomingSticker(sock, msg) {
  try {
    fs.mkdirSync(STICKER_DIR, { recursive: true });
    const buf = await downloadMediaMessage(msg, 'buffer', {}, { logger: undefined, reuploadRequest: sock.updateMediaMessage });
    if (!buf || !buf.length) return null;
    const files = fs.readdirSync(STICKER_DIR).filter((f) => f.endsWith('.webp')).sort();
    if (files.length >= 80) {
      for (const f of files.slice(0, files.length - 79)) fs.rmSync(path.join(STICKER_DIR, f), { force: true });
    }
    const name = Date.now() + '-' + Math.random().toString(36).slice(2, 6) + '.webp';
    fs.writeFileSync(path.join(STICKER_DIR, name), buf);
    return buf;
  } catch (e) {
    return null;
  }
}

export function pickSticker(excludeBuffer) {
  try {
    fs.mkdirSync(STICKER_DIR, { recursive: true });
    const files = fs.readdirSync(STICKER_DIR).filter((f) => f.endsWith('.webp'));
    if (!files.length) return null;
    const pick = files[Math.floor(Math.random() * files.length)];
    return fs.readFileSync(path.join(STICKER_DIR, pick));
  } catch (e) {
    return null;
  }
}

export async function replyWithSticker(sock, jid, own) {
  const buf = pickBuiltinSticker() || pickSticker();
  const chosen = buf || own;
  if (!chosen) return false;
  try {
    await sock.sendMessage(jid, { sticker: chosen });
    stats.stickers++;
    return true;
  } catch (e) {
    return false;
  }
}

// ---------- statuts ----------
export async function publishStatus(kind) {
  const sock = getSock();
  if (!sock || !sock.user) return { ok: false, error: 'bot hors ligne' };
  const targets = (getTargets() || []).slice(0, 500);
  if (!targets.length) return { ok: false, error: 'aucun contact connu' };
  stats.statusAt = new Date().toISOString();
  stats.statusStage = 'cibles:' + targets.length;
  const k = kind === 'art' || kind === 'humain' ? kind : Math.random() < 0.5 ? 'art' : 'humain';

  if (k === 'art') {
    try {
      const page = 1 + Math.floor(Math.random() * 60);
      const r = await fetch('https://api.artic.edu/api/v1/artworks/search?q=painting&fields=title,artist_display,image_id,date_display&limit=1&page=' + page);
      if (r.ok) {
        const j = await r.json();
        const d = j.data && j.data[0];
        if (d && d.image_id) {
          const url = 'https://www.artic.edu/iiif/2/' + d.image_id + '/full/1080,/0/default.jpg';
          const artist = String(d.artist_display || '').split('\n')[0].trim();
          const caption = [
            '🎨 ' + (d.title || 'Oeuvre du jour'),
            artist + (d.date_display ? ' · ' + d.date_display : ''),
            '',
            '_Un peu de beau dans le fil._',
          ].join('\n');
          stats.statusStage = 'envoi-art';
          await Promise.race([sock.sendMessage('status@broadcast', { image: { url }, caption }, { statusJidList: targets }), new Promise((_, rej) => setTimeout(() => rej(new Error('delai envoi statut depasse')), 20000))]);
          stats.statuses++;
          stats.statusStage = 'envoye-art';
          return { ok: true, kind: k };
        }
      }
    } catch (e) {}
  }

  stats.statusStage = 'generation';
  let text = null;
  try {
    text = await generate([], [
      'Ecris un statut WhatsApp tres court (2 phrases max) sur les humains : drole, vrai, un peu philosophique, jamais moralisateur.',
      'Ton chill, comme un pote, en francais. Pas de hashtag, pas de guillemets, pas de signature, pas plus d un emoji.',
    ].join(' '));
  } catch (e) {}
  if (!text) {
    text = 'Les humains passent leur vie a verifier que les autres vont bien, en oubliant de repondre a leur propre message.';
  }
  stats.statusStage = 'envoi';
  await Promise.race([sock.sendMessage('status@broadcast', { text: String(text).slice(0, 700) }, { statusJidList: targets }), new Promise((_, rej) => setTimeout(() => rej(new Error('delai envoi statut depasse')), 20000))]);
  stats.statuses++;
  stats.statusStage = 'envoye';
  return { ok: true, kind: 'humain' };
}

// ---------- historique, purge, sondages natifs, listes, images, accueil ----------
export function rememberMessage(jid, msg, text, sender) {
  if (!jid || !text || !msg || !msg.key) return;
  const list = recentMsgs.get(jid) || [];
  list.push({ key: msg.key, text: String(text).slice(0, 800), sender, ts: Date.now() });
  if (list.length > 400) list.splice(0, list.length - 400);
  recentMsgs.set(jid, list);
}

export function recentCount(jid) {
  return (recentMsgs.get(jid) || []).length;
}

export async function purgeMessages(sock, jid, keyword, limit) {
  const list = (recentMsgs.get(jid) || []).slice(-(limit || 300));
  const k = keyword ? norm(keyword) : '';
  const targets = list.filter((x) => !k || norm(x.text).includes(k));
  let n = 0;
  let fail = 0;
  for (const t of targets) {
    try {
      await sock.sendMessage(jid, { delete: t.key });
      n++;
      stats.purged++;
    } catch (e) {
      fail++;
      stats.delFailed++;
    }
    await sleep(150);
  }
  recentMsgs.set(jid, (recentMsgs.get(jid) || []).filter((x) => !targets.includes(x)));
  return { n, fail, total: targets.length, keyword: keyword || '' };
}

async function protoGen() {
  try {
    const mod = await import('baileys');
    return mod.generateWAMessageFromContent || (mod.default && mod.default.generateWAMessageFromContent) || null;
  } catch (e) {
    return null;
  }
}

async function sendPollNative(sock, jid, question, options) {
  const name = String(question || '').slice(0, 200);
  const values = (options || []).map((o) => String(o).trim()).filter(Boolean).slice(0, 12);
  if (!name || values.length < 2) { stats.lastPollError = 'question ou options invalides'; return false; }
  try {
    const msg = await sock.sendMessage(jid, { poll: { name, values, selectableCount: 1 } });
    if (!msg) throw new Error('aucun message genere');
    stats.polls++;
    stats.lastPollError = null;
    return true;
  } catch (e) {
    stats.lastPollError = (e && e.message) || String(e);
  }
  try {
    const gen = await protoGen();
    if (!gen) return false;
    const msg = gen(jid, {
      pollCreationMessageV3: {
        name,
        options: values.map((optionName) => ({ optionName })),
        selectableOptionsCount: 1,
      },
    }, { userJid: sock.user && sock.user.id });
    await sock.relayMessage(jid, msg.message, { messageId: msg.key.id });
    stats.polls++;
    stats.lastPollError = null;
    return true;
  } catch (e) {
    stats.lastPollError = ((stats.lastPollError ? stats.lastPollError + ' | ' : '') + ((e && e.message) || String(e)));
    return false;
  }
}

async function sendListNative(sock, jid, title, items, quoted) {
  const gen = await protoGen();
  const rows = items.slice(0, 10).map((it, i) => ({ title: String(it).slice(0, 24), rowId: 'r' + i, description: '' }));
  if (gen) {
    try {
      const msg = gen(jid, {
        listMessage: {
          title: String(title).slice(0, 60),
          description: 'Choisis une option',
          buttonText: 'Voir les choix',
          footerText: 'Kybra',
          listType: 1,
          sections: [{ title: String(title).slice(0, 24), rows }],
        },
      }, { userJid: sock.user && sock.user.id });
      await sock.relayMessage(jid, msg.message, { messageId: msg.key.id });
      stats.lists++;
      return true;
    } catch (e) {}
  }
  await sock.sendMessage(jid, { text: '*' + title + '*\n' + items.map((x, i) => (i + 1) + '. ' + x).join('\n') }, quoted ? { quoted } : undefined);
  return false;
}

const IMG_UA = 'Mozilla/5.0 (compatible; Kybra/1.5)';
const IMG_QUALITY = ', highly detailed, sharp focus, professional composition, beautiful natural lighting, rich colors, high resolution, no text, no watermark';
const IMG_NEGATIVE = 'blurry, low quality, low resolution, deformed, disfigured, extra limbs, extra fingers, bad anatomy, text, watermark, logo, jpeg artifacts';
const imgLog = [];
function imgNote(m) { imgLog.push(new Date().toISOString() + ' ' + String(m).slice(0, 160)); if (imgLog.length > 40) imgLog.shift(); }
export function imageDiag() { return imgLog.slice(-12); }

function looksLikeImage(buf, ct) {
  if (!buf || buf.length < 1000) return false;
  if (/^image\//i.test(ct || '')) return true;
  if (buf[0] === 0xff && buf[1] === 0xd8) return true;
  if (buf[0] === 0x89 && buf[1] === 0x50) return true;
  if (buf.slice(0, 4).toString() === 'RIFF') return true;
  return false;
}

async function grabImage(url, opts) {
  try {
    const r = await fetch(url, Object.assign({ signal: AbortSignal.timeout(90000) }, opts || {}));
    if (!r.ok) { imgNote('http ' + r.status + ' ' + String(url).slice(0, 70)); return null; }
    const ct = r.headers.get('content-type') || '';
    const buf = Buffer.from(await r.arrayBuffer());
    if (!looksLikeImage(buf, ct)) { imgNote('not image (' + ct + ')'); return null; }
    return buf;
  } catch (e) { imgNote('err ' + e.message); return null; }
}

async function cfConf() {
  let acc = process.env.CLOUDFLARE_ACCOUNT_ID;
  let tok = process.env.CLOUDFLARE_API_TOKEN;
  if (!acc) { try { acc = await getKV('cf:account_id'); } catch (e) {} }
  if (!tok) { try { tok = await getKV('cf:api_token'); } catch (e) {} }
  if (acc && tok) { process.env.CLOUDFLARE_ACCOUNT_ID = acc; process.env.CLOUDFLARE_API_TOKEN = tok; }
  return { acc, tok };
}

async function imgCloudflare(p) {
  const { acc, tok } = await cfConf();
  if (!acc || !tok) return null;
  const base = 'https://api.cloudflare.com/client/v4/accounts/' + acc + '/ai/run/';
  // 1) FLUX.2 [klein] 9B — bien plus fidèle et net que FLUX.1 schnell (multipart obligatoire).
  try {
    const form = new FormData();
    form.append('prompt', p.slice(0, 1800));
    form.append('width', '1024');
    form.append('height', '1024');
    const r = await fetch(base + '@cf/black-forest-labs/flux-2-klein-9b', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + tok },
      body: form,
      signal: AbortSignal.timeout(90000),
    });
    if (r.ok) {
      const j = await r.json();
      const b64 = j && j.result && (j.result.image || (Array.isArray(j.result.images) && j.result.images[0]));
      if (b64) { const buf = Buffer.from(b64, 'base64'); if (looksLikeImage(buf, 'image/jpeg')) return buf; }
      imgNote('cloudflare-flux2 empty');
    } else {
      const t = (await r.text().catch(() => '')).slice(0, 140);
      imgNote('cloudflare-flux2 http ' + r.status + ' ' + t);
      if (r.status === 401 || r.status === 403) return null;
    }
  } catch (e) { imgNote('cloudflare-flux2 err ' + e.message); }
  // 2) Repli FLUX.1 [schnell].
  try {
    const r = await fetch(base + '@cf/black-forest-labs/flux-1-schnell', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: p.slice(0, 1800), steps: 8 }),
      signal: AbortSignal.timeout(60000),
    });
    if (!r.ok) { imgNote('cloudflare http ' + r.status); return null; }
    const j = await r.json();
    const b64 = j && j.result && j.result.image;
    if (!b64) { imgNote('cloudflare empty'); return null; }
    const buf = Buffer.from(b64, 'base64');
    return looksLikeImage(buf, 'image/jpeg') ? buf : null;
  } catch (e) { imgNote('cloudflare err ' + e.message); return null; }
}

// Gemini Nano Banana (cle Gemini deja presente dans Kybra) — essai gratuit si le projet est credite.
async function imgGemini(p) {
  const keys = [process.env.GEMINI_API_KEY, process.env.GEMINI_API_KEY_2].filter(Boolean);
  if (!keys.length) return null;
  const models = Array.from(new Set([
    process.env.GEMINI_IMAGE_MODEL || '',
    'gemini-nano-banana-3',
    'gemini-nano-banana-2.1',
    'gemini-3.1-flash-image',
    'gemini-3.1-flash-lite-image',
    'gemini-3-pro-image',
  ])).filter(Boolean);
  for (const model of models) {
    for (const key of keys) {
      try {
        const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + encodeURIComponent(key), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: p.slice(0, 1800) }] }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '1:1', imageSize: '1K' } } }),
          signal: AbortSignal.timeout(65000),
        });
        if (!r.ok) {
          const msg = await r.text().catch(() => '');
          imgNote('gemini-image http ' + r.status + ' ' + model + ' ' + msg.slice(0, 90).replace(/\s+/g, ' '));
          if (r.status === 404 || r.status === 400) break;
          continue;
        }
        const j = await r.json();
        const parts = ((((j.candidates || [])[0] || {}).content || {}).parts) || [];
        for (const part of parts) {
          const inl = part && part.inlineData;
          if (inl && inl.data && /^image\//i.test(inl.mimeType || 'image/png')) {
            const b = Buffer.from(inl.data, 'base64');
            if (looksLikeImage(b, inl.mimeType || 'image/png')) return b;
          }
        }
        imgNote('gemini-image vide ' + model);
      } catch (e) { imgNote('gemini-image err ' + e.message); }
    }
  }
  return null;
}

// Agnes AI Image Flash : modele image gratuit permanent (cle AGNES_API_KEY).
async function imgAgnes(p) {
  let key = process.env.AGNES_API_KEY || process.env.AGNES_AI_API_KEY;
  if (!key) { try { key = await getKV('img:agnes_key'); } catch (e) {} }
  if (!key) return null;
  try {
    const r = await fetch('https://apihub.agnes-ai.com/v1/images/generations', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: process.env.AGNES_IMAGE_MODEL || 'agnes-image-2.5-flash', prompt: p.slice(0, 2000), size: '1K', ratio: '1:1', n: 1, return_base64: true }),
      signal: AbortSignal.timeout(70000),
    });
    if (!r.ok) { imgNote('agnes http ' + r.status + ' ' + (await r.text().catch(() => '')).slice(0, 100).replace(/\s+/g, ' ')); return null; }
    const j = await r.json();
    const d = j && j.data && j.data[0];
    if (d && d.b64_json) { const b = Buffer.from(d.b64_json, 'base64'); if (looksLikeImage(b, 'image/png')) return b; }
    if (d && d.url) return grabImage(d.url);
    imgNote('agnes empty');
    return null;
  } catch (e) { imgNote('agnes err ' + e.message); return null; }
}

// FLUX.1-schnell officiel de Black Forest Labs, gratuit via Hugging Face Space (sans cle).
const HF_FLUX_SPACE = process.env.HF_FLUX_SPACE_URL || 'https://black-forest-labs-flux-1-schnell.hf.space';
async function imgHuggingFaceFlux(p) {
  try {
    const seed = Math.floor(Math.random() * 2147483647);
    const r = await fetch(HF_FLUX_SPACE + '/gradio_api/call/infer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(process.env.HF_TOKEN ? { Authorization: 'Bearer ' + process.env.HF_TOKEN } : {}) },
      body: JSON.stringify({ data: [p.slice(0, 1500), seed, false, 1024, 1024, 4] }),
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) { imgNote('hf space http ' + r.status); return null; }
    const j = await r.json();
    const id = j && j.event_id;
    if (!id) { imgNote('hf space sans event_id'); return null; }
    const ev = await fetch(HF_FLUX_SPACE + '/gradio_api/call/infer/' + id, {
      headers: process.env.HF_TOKEN ? { Authorization: 'Bearer ' + process.env.HF_TOKEN } : {},
      signal: AbortSignal.timeout(70000),
    });
    if (!ev.ok) { imgNote('hf space sse http ' + ev.status); return null; }
    const txt = await ev.text();
    if (/event:\s*error/.test(txt)) { imgNote('hf space erreur ' + txt.slice(-120).replace(/\s+/g, ' ')); return null; }
    let dataLine = null;
    for (const block of txt.split(/\n\n+/)) {
      if (/event:\s*complete/.test(block)) {
        const m = block.match(/data:\s*([\s\S]+)/);
        if (m) dataLine = m[1].trim();
      }
    }
    if (!dataLine) { imgNote('hf space pas de resultat'); return null; }
    let arr;
    try { arr = JSON.parse(dataLine); } catch (e) { imgNote('hf space json invalide'); return null; }
    const img = Array.isArray(arr) ? arr[0] : arr;
    let url = img && (img.url || img.path);
    if (!url) { imgNote('hf space image vide'); return null; }
    if (!/^https?:/i.test(url)) url = HF_FLUX_SPACE + '/gradio_api/file=' + (String(url).startsWith('/') ? url : '/' + url);
    return grabImage(url, { signal: AbortSignal.timeout(30000) });
  } catch (e) { imgNote('hf space err ' + e.message); return null; }
}

async function imgPollinationsPro(p) {
  const key = process.env.POLLINATIONS_API_KEY;
  if (!key) return null;
  const url = 'https://gen.pollinations.ai/image/' + encodeURIComponent(p) + '?model=flux&width=1024&height=1024&seed=' + Math.floor(Math.random() * 1000000);
  return grabImage(url, { headers: { Authorization: 'Bearer ' + key, 'User-Agent': IMG_UA } });
}

async function imgPollinationsLegacy(p, model) {
  const url = 'https://image.pollinations.ai/prompt/' + encodeURIComponent(p) + '?width=1024&height=1024&nologo=true&model=' + model + '&seed=' + Math.floor(Math.random() * 1000000);
  return grabImage(url, { headers: { 'User-Agent': IMG_UA } });
}

async function imgOvh(p) {
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (process.env.OVH_AI_TOKEN) headers.Authorization = 'Bearer ' + process.env.OVH_AI_TOKEN;
    const r = await fetch('https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/images/generations', {
      method: 'POST', headers,
      body: JSON.stringify({ model: 'stable-diffusion-xl-base-v10', prompt: (p + IMG_QUALITY).slice(0, 1000), negative_prompt: IMG_NEGATIVE, size: '1024x1024', n: 1, response_format: 'b64_json' }),
      signal: AbortSignal.timeout(60000),
    });
    if (!r.ok) { imgNote('ovh http ' + r.status); return null; }
    const j = await r.json();
    const d = j && j.data && j.data[0];
    if (d && d.b64_json) { const b = Buffer.from(d.b64_json, 'base64'); if (looksLikeImage(b, 'image/png')) return b; }
    if (d && d.url) return grabImage(d.url);
    imgNote('ovh empty');
    return null;
  } catch (e) { imgNote('ovh err ' + e.message); return null; }
}

async function imgHorde(p) {
  const key = process.env.AI_HORDE_API_KEY || '0000000000';
  const headers = { apikey: key, 'Client-Agent': 'Kybra:1.4:anonymous', 'Content-Type': 'application/json' };
  try {
    const r = await fetch('https://aihorde.net/api/v2/generate/async', {
      method: 'POST', headers,
      body: JSON.stringify({ prompt: p.slice(0, 1000), params: { width: 512, height: 512, steps: 20, cfg_scale: 7, sampler_name: 'k_euler', n: 1 }, nsfw: false, censor_nsfw: true, r2: true }),
      signal: AbortSignal.timeout(30000),
    });
    if (!r.ok) { imgNote('horde http ' + r.status); return null; }
    const j = await r.json();
    const id = j && j.id;
    if (!id) { imgNote('horde no id'); return null; }
    const deadline = Date.now() + 110000;
    let done = false;
    while (Date.now() < deadline) {
      await sleep(6000);
      const c = await fetch('https://aihorde.net/api/v2/generate/check/' + id, { headers, signal: AbortSignal.timeout(15000) }).then((x) => x.json()).catch(() => null);
      if (c && c.faulted) { imgNote('horde faulted'); return null; }
      if (c && c.done) { done = true; break; }
    }
    if (!done) { imgNote('horde timeout'); return null; }
    const s = await fetch('https://aihorde.net/api/v2/generate/status/' + id, { headers, signal: AbortSignal.timeout(20000) }).then((x) => x.json()).catch(() => null);
    const img = s && s.generations && s.generations[0] && s.generations[0].img;
    if (!img) { imgNote('horde no image'); return null; }
    return grabImage(img);
  } catch (e) { imgNote('horde err ' + e.message); return null; }
}

async function imgHordeFlux(p) {
  const key = process.env.AI_HORDE_API_KEY || '0000000000';
  const headers = { apikey: key, 'Client-Agent': 'Kybra:1.5:anonymous', 'Content-Type': 'application/json' };
  try {
    const r = await fetch('https://aihorde.net/api/v2/generate/async', {
      method: 'POST', headers,
      body: JSON.stringify({ prompt: p.slice(0, 1000), params: { width: 1024, height: 1024, steps: 4, cfg_scale: 1, sampler_name: 'k_euler', karras: true, n: 1 }, models: ['Flux.1-Schnell fp8 (Compact)'], nsfw: false, censor_nsfw: true, r2: true }),
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) { imgNote('horde-flux http ' + r.status); return null; }
    const j = await r.json();
    const id = j && j.id;
    if (!id) { imgNote('horde-flux no id'); return null; }
    const deadline = Date.now() + 45000;
    let done = false;
    while (Date.now() < deadline) {
      await sleep(4000);
      const c = await fetch('https://aihorde.net/api/v2/generate/check/' + id, { headers, signal: AbortSignal.timeout(12000) }).then((x) => x.json()).catch(() => null);
      if (c && c.faulted) { imgNote('horde-flux faulted'); return null; }
      if (c && c.done) { done = true; break; }
    }
    if (!done) { imgNote('horde-flux timeout'); return null; }
    const s = await fetch('https://aihorde.net/api/v2/generate/status/' + id, { headers, signal: AbortSignal.timeout(20000) }).then((x) => x.json()).catch(() => null);
    const img = s && s.generations && s.generations[0] && s.generations[0].img;
    if (!img) { imgNote('horde-flux no image'); return null; }
    return grabImage(img);
  } catch (e) { imgNote('horde-flux err ' + e.message); return null; }
}
export async function generateAndSendImage(sock, jid, prompt, quoted) {
  const p = String(prompt || '').trim().slice(0, 380);
  if (!p) return false;
  const isGroup = String(jid || '').endsWith('@g.us');
  const fromMsg = quoted && quoted.key ? quoted : null;
  const userId = (isGroup && fromMsg && (fromMsg.key.participant || fromMsg.key.senderPn || fromMsg.key.participantPn)) || jid;
  const day = new Date(Date.now() - TZ_OFFSET_H * 3600 * 1000).toISOString().slice(0, 10);
  let usage = { tokens: 0, images: 0 };
  try { usage = await getUsage(day, userId); } catch (e) {}
  if (Number(usage.images || 0) >= DAILY_IMAGE_LIMIT) {
    await sock.sendMessage(jid, { text: '🎨 Tu as utilisé tes ' + DAILY_IMAGE_LIMIT + ' images du jour. La limite se remet à zéro à minuit, reviens demain.' }, quoted ? { quoted } : undefined).catch(() => {});
    imgNote('quota hit ' + userId);
    return true;
  }
  // message d'attente avec duree pendant la generation
  await sock.sendMessage(jid, { text: '⏳ Génération de ton image en cours… environ 15 secondes.' }, quoted ? { quoted } : undefined).catch(() => {});
  const styled = p + IMG_QUALITY;
  let buf = null;
  let usedBy = '';
  const chain = [
    ['cloudflare-flux', () => imgCloudflare(styled)],
    ['agnes-flash', () => imgAgnes(styled)],
    ['pollinations-flux', () => imgPollinationsLegacy(styled, 'flux')],
    ['pollinations-key', () => imgPollinationsPro(styled)],
    ['gemini-image', () => imgGemini(styled)],
    ['huggingface-flux', () => imgHuggingFaceFlux(styled)],
    ['ai-horde-flux', () => imgHordeFlux(styled)],
    ['ovh-sdxl', () => imgOvh(p)],
  ];
  for (const [name, fn] of chain) {
    try {
      const out = await fn();
      if (out) { buf = out; usedBy = name; break; }
    } catch (e) { imgNote(name + ' err ' + e.message); }
  }
  if (!buf) {
    imgNote('all providers failed for ' + p.slice(0, 40));
    await sock.sendMessage(jid, { text: '❌ Impossible de générer l’image pour le moment. Réessaie dans un instant.' }, quoted ? { quoted } : undefined).catch(() => {});
    return false;
  }
  try {
    await sock.sendMessage(jid, { image: buf, caption: '🎨 Ton image est prête' }, quoted ? { quoted } : undefined);
    stats.images++;
    try { await bumpUsage(day, userId, 'images', 1); } catch (e) {}
    imgNote('ok via ' + usedBy + ' for ' + userId);
    return true;
  } catch (e) {
    imgNote('send failed ' + e.message);
    await sock.sendMessage(jid, { text: '❌ L’image est générée mais l’envoi a échoué. Réessaie.' }, quoted ? { quoted } : undefined).catch(() => {});
    return false;
  }
}
export async function onParticipantsUpdate(sock, upd) {
  const jid = upd && upd.id;
  const action = upd && upd.action;
  const parts = (upd && upd.participants) || [];
  if (!jid || !jid.endsWith('@g.us')) return;
  const cfg = cfgFor(jid);
  for (const who of parts) {
    const tag = '@' + idOf(who);
    if (action === 'add' && cfg.welcome) {
      const text = cfg.welcome.includes('{user}') ? cfg.welcome.replace(/\{user\}/g, tag) : tag + ' ' + cfg.welcome;
      await sock.sendMessage(jid, { text }).catch(() => {});
      stats.welcomes++;
    }
    if (action === 'remove' && cfg.goodbye) {
      const text = cfg.goodbye.includes('{user}') ? cfg.goodbye.replace(/\{user\}/g, tag) : tag + ' ' + cfg.goodbye;
      await sock.sendMessage(jid, { text }).catch(() => {});
    }
  }
}

export async function adminStatusMap(sock) {
  const out = {};
  try {
    const all = await sock.groupFetchAllParticipating();
    for (const g of Object.values(all || {})) {
      out[g.subject || g.id] = isBotAdmin(sock, g) ? 'admin' : 'pas_admin';
    }
  } catch (e) {
    out.error = e.message;
  }
  return out;
}

function purgeKeyword(text) {
  const m = String(text).match(/(?:avec|contenant|qui (?:contiennent?|ont|a|dit|disent)|mot(?:-cle| cle)?)\s*[:\-]?\s*([\s\S]+)$/i);
  if (!m) return '';
  return m[1]
    .replace(/[?.!]+$/, '')
    .replace(/^(le|la|les|des|du|de|un|une)\s+/i, '')
    .replace(/\b(dans|du|de ce|sur ce) (groupe|group|chat)\b.*$/i, '')
    .trim()
    .slice(0, 40);
}

// ---------- routeur ----------
export function wantsMenu(text) {
  const s = norm(text).trim();
  return s === '/' || s === '/?' || /^\/(menu|aide|help|commandes)$/.test(s)
    || /^(menu|aide|help)$/.test(s)
    || /(tu sais faire quoi|qu'?est[- ]ce que tu (sais|peux) faire|liste (de tes|des) commandes|tes commandes|quelles commandes|what can you do)/.test(s);
}

async function deny(sock, jid, quoted) {
  await sock.sendMessage(jid, { text: 'Cette commande est reservee au createur du groupe.' }, quoted ? { quoted } : undefined);
}

export async function handleCommand(ctx) {
  const { sock, msg, jid, isGroup, text, sender, senderPn, pushName } = ctx;
  const t = String(text || '').trim();
  const s = norm(t);
  const q = (isGroup || true) && msg ? { quoted: msg } : undefined;
  if (!t) return false;
  stats.commands++;

  // boutons du centre de mise a jour
  if (/^(?:kybra_update_more|voir (?:les )?nouveautes|voir les ajouts)$/.test(s.trim())) {
    await sendAnnouncementDetails(sock, jid, msg);
    return true;
  }
  if (/^kybra_update_ok$/.test(s.trim())) {
    await sock.sendMessage(jid, { text: 'Parfait 👍' }, q);
    return true;
  }

  // suite de la presentation WebNote
  const wnAt = webnotePending.get(jid);
  if (wnAt) {
    if (Date.now() - wnAt > 15 * 60 * 1000) webnotePending.delete(jid);
    else if (/^(oui|ouais|wi|yes|yep|yé|ok|okay|vas[- ]?y|go|carrement|volontiers|bien sur|pourquoi pas|avec plaisir|explique|expliques|montre|dis[- ]?moi|plus de details|plus de detail|en detail|stp|s'?il te plait|je veux bien|d'?accord|dacc|comment)\b/.test(s)) {
      webnotePending.delete(jid);
      const lines = ["Avec plaisir, je t'explique en détail 👇","","🌐 *WebNote en 3 étapes*","1. Tu crées ton compte gratuitement.","2. Tu partages ton lien (par exemple webnote-gold.vercel.app/u/tonpseudo) sur WhatsApp, en statut ou ailleurs.","3. Les gens t'écrivent anonymement et tu reçois leurs messages dans ta boîte privée.","","💌 *Messages anonymes*","Chaque personne qui clique sur ton lien peut t'envoyer un message jusqu'à 500 caractères sans donner son nom. Toi non plus, tu ne sais pas qui a écrit.","Quelques exemples de ce que tu peux recevoir :","• « Tu es tellement drôle 😏 »","• « J'ai un truc à te dire… »","• « On devrait se reparler »","• « Franchement, tu m'impressionnes, continue comme ça. »","","💬 *Discussion anonyme*","Sur ton profil, quelqu'un peut lancer une discussion en direct avec toi : tu vois la conversation et ses réponses, mais jamais son identité. Toi aussi tu peux démarrer une discussion anonyme avec quelqu'un depuis son lien.","","📌 *Mon Espace*","Tu notes tes objectifs, tu coches tes habitudes chaque jour et tu écris ta note du jour. L'app suit ta progression et t'envoie des rappels même fermée.","","👉 Prêt à essayer ? https://webnote-gold.vercel.app","Tu veux que je t'explique une partie en particulier ?"];
      await sock.sendMessage(jid, { text: lines.join('\n') }, q);
      return true;
    } else if (/^(non|nan|nn|nope|pas maintenant|plus tard|non merci|ca va)\b/.test(s)) {
      webnotePending.delete(jid);
      await sock.sendMessage(jid, { text: 'Pas de souci, quand tu veux 👍' }, q);
      return true;
    } else if (s.length > 2) {
      webnotePending.delete(jid);
    }
  }


  if (wantsMenu(t)) { await sendMenu(sock, jid, msg); return true; }

  if (/^\/(qui|whoami|about)$/.test(s.trim()) || /^(tu es qui|c'?est qui toi|presente[- ]toi)$/.test(s.trim())) {
    await sock.sendMessage(jid, {
      text: '*Kybra* — assistant WhatsApp.\nJe reponds, je rappelle, je modere, je publie. Tape `/menu` pour tout voir.',
    }, q);
    return true;
  }

  if (/^\/(chaine|channel|pub)$/.test(s.trim()) || /(ta chaine|ta chaine whatsapp|lien de ta chaine)/.test(s)) {
    await sendChannel(sock, jid, msg);
    return true;
  }

  // contact : uniquement sur demande explicite
  const creatorAsk = /(createur|kreyat|fondateur|qui t'?a (cree|fait|programme|developpe|construit|concu))/i.test(s) || /(ton|le) (boss|patron|dev|developpeur)/i.test(s);
  if (creatorAsk || /^\/(contact|fiche)\s+(kenny|createur|créateur)$/i.test(t) || /(donne[- ]moi|envoie[- ]moi|je veux|comment).{0,20}(contact|fiche|numero|numéro).{0,20}(kenny|createur|créateur)/i.test(t)) {
    await sock.sendMessage(jid, { text: OWNER_PINGS[Math.floor(Math.random() * OWNER_PINGS.length)] }, q);
    await sendOwnerCard(sock, jid, msg);
    return true;
  }

  // presentation WebNote
  if (/web\s*note/i.test(s) || /(ton|son) (site|application|appli?)/i.test(s) || /(site|application|appli?)( de| d.?)? ?(kenny|kybra|webnote)/i.test(s)) {
    if (!/^(non|nn|nope)\b/i.test(s)) {
      const pseudo = String(pushName || '').trim().replace(/\s+/g, ' ').slice(0, 30);
      const lines = ["Salut {pseudo} 👋","","🌐 *WebNote* — l'app qui te montre ce que les gens pensent vraiment de toi.","","💌 *Messages anonymes* : partage ton lien et reçois des avis honnêtes. Personne ne saura qui a écrit.","💬 *Discussion anonyme* : lance une conversation en direct avec quelqu'un et reçois ses réponses, sans dévoiler ton identité.","👥 *Chat de groupe* : échange en temps réel avec la communauté.","📌 *Mon Espace* : objectifs à cocher, habitudes, note du jour et suivi de progression.","🔔 *Notifications* : alertes et rappels, même appli fermée.","📱 Gratuit, installable sur ton téléphone.","","👉 Pour découvrir : https://webnote-gold.vercel.app","👤 Créée par Kenny : https://webnote-gold.vercel.app/u/kenny","","Si un jour ça te tente, vas-y, jette un œil et dis-moi ce que tu en penses. Tu veux que je t'explique plus en détail comment ça marche ?"];
      lines[0] = pseudo ? lines[0].replace('{pseudo}', '@' + pseudo) : 'Salut 👋';
      await sock.sendMessage(jid, { text: lines.join('\n') }, q);
      webnotePending.set(jid, Date.now());
      return true;
    }
  }

  // carrousel web : /carousel <sujet ou lien>
  let cc = t.match(/^(?:\/(?:carousel|carrousel|cartes|carte|cards?)|\b(?:carousel|carrousel))\b[\s:,-]+([\s\S]+)$/i);
  if (cc) {
    try { await sock.sendPresenceUpdate('composing', jid); } catch (e) {}
    await sock.sendMessage(jid, { text: '🔎 Je cherche et je prépare les cartes…' }, q);
    const okC = await sendCarouselForQuery(sock, jid, cc[1], msg).catch(() => false);
    if (!okC) await sock.sendMessage(jid, { text: "Je n'ai trouvé aucune image exploitable pour ça. Essaie avec un autre mot-clé ou un lien direct." }, q);
    return true;
  }

  // image generee
  let im = t.match(/^\/(?:image|img|imagine|dessine|draw)\s+([\s\S]+)$/i);
  if (im) {
    await generateAndSendImage(sock, jid, im[1], msg);
    return true;
  }

  // liste cliquable
  let lm = t.match(/^\/(?:liste|list)\s+([\s\S]+)$/i);
  if (lm) {
    const bitsL = lm[1].split('|').map((x) => x.trim()).filter(Boolean);
    const titleL = bitsL.shift() || 'Liste';
    const itemsL = bitsL.join(' | ').split(';').map((x) => x.trim()).filter(Boolean);
    if (!itemsL.length) {
      await sock.sendMessage(jid, { text: 'Format : /liste Titre | Choix A ; Choix B' }, q);
    } else {
      await sendListNative(sock, jid, titleL, itemsL, msg);
    }
    return true;
  }

  // purge par mot cle
  let pg = t.match(/^\/(?:purge|nettoie|clean)\b\s*([\s\S]*)$/i);
  if (pg) {
    if (isGroup) {
      const infoP = await requesterInfo(sock, jid, sender, senderPn);
      if (!infoP.owner && !infoP.creator) { await deny(sock, jid, msg); return true; }
    } else if (!isOwnerPn(senderPn || sender)) {
      await deny(sock, jid, msg);
      return true;
    }
    const arg = pg[1].trim();
    const all = /^(tout|tous|all)$/i.test(arg);
    const kw = all ? '' : arg;
    if (!kw && !all) {
      await sock.sendMessage(jid, { text: 'Precise un mot : /purge insulte, ou /purge tout.' }, q);
      return true;
    }
    const resP = await purgeMessages(sock, jid, kw, 300);
    await sock.sendMessage(jid, {
      text: '🧹 ' + resP.n + ' message(s) supprime(s)' + (kw ? ' (mot : ' + kw + ')' : '') + (resP.fail ? ', ' + resP.fail + ' echec(s)' : '') + '.',
    }, q);
    return true;
  }

  // rappels
  if (/^\/(rappels|reminders)$/.test(s.trim())) {
    const mine = myReminders(jid, senderPn || sender);
    if (!mine.length) await sock.sendMessage(jid, { text: 'Aucun rappel en attente.' }, q);
    else {
      const list = mine.slice(0, 15).map((x, i) => (i + 1) + '. ' + fmtFull(new Date(x.at)) + ' — ' + x.text).join('\n');
      await sock.sendMessage(jid, { text: '⏰ *Rappels en attente*\n\n' + list + '\n\n`/annule 1` pour en supprimer un.' }, q);
    }
    return true;
  }

  let m = t.match(/^\/(?:annule|cancel|supprime)\s+(\d{1,2})$/i);
  if (m) {
    const mine = myReminders(jid, senderPn || sender);
    const target = mine[parseInt(m[1], 10) - 1];
    if (!target) await sock.sendMessage(jid, { text: 'Ce numero n existe pas. `/rappels` pour la liste.' }, q);
    else {
      tasks = tasks.filter((x) => x.id !== target.id);
      await removeTask(target.id);
      await sock.sendMessage(jid, { text: 'Rappel supprime : « ' + target.text + ' »' }, q);
    }
    return true;
  }

  // sondage : apercu avant publication
  m = t.match(/^\/(?:sondage|poll)\s+([\s\S]+)$/i);
  if (m) {
    const bits = m[1].split('|').map((x) => x.trim()).filter(Boolean);
    if (bits.length < 3) {
      await sock.sendMessage(jid, { text: 'Format : `/sondage Ta question | Choix 1 | Choix 2`' }, q);
    } else {
      await proposePoll(sock, jid, bits[0], bits.slice(1), msg, !isGroup);
      const pp = pending.get(jid);
      if (pp) pp.author = senderPn || sender;
    }
    return true;
  }

  // evenement : apercu avant creation
  m = t.match(/^\/(?:event|evenement|événement|evento)\s+([\s\S]+)$/i);
  if (m) {
    const bits = m[1].split('|').map((x) => x.trim());
    const name = bits[0];
    const whenRaw = bits[1] || '';
    const when = parseWhen(whenRaw);
    if (!name || !when) {
      await sock.sendMessage(jid, { text: 'Format : `/event Nom | 24/12 20h | Lieu | Description`' }, q);
    } else {
      const pe = {
        name: name.slice(0, 120),
        start: when.at,
        end: new Date(when.at.getTime() + 2 * 3600 * 1000),
        location: (bits[2] || '').slice(0, 120),
        description: (bits[3] || '').slice(0, 300),
      };
      await proposeEvent(sock, jid, pe, msg, !isGroup);
      const pp2 = pending.get(jid);
      if (pp2) pp2.author = senderPn || sender;
    }
    return true;
  }

  if (/^\/stats$/.test(s.trim())) {
    if (!isOwnerPn(senderPn || sender) && !(isGroup && (await requesterInfo(sock, jid, sender, senderPn)).creator)) { await deny(sock, jid, msg); return true; }
    const lines = ['*📈 Kybra — v' + VERSION + '*', ''];
    for (const [k, v] of Object.entries(stats)) lines.push('› ' + k + ' : ' + v);
    lines.push('› rappels en attente : ' + tasks.filter((x) => x.kind === 'reminder').length);
    await sock.sendMessage(jid, { text: lines.join('\n') }, q);
    return true;
  }

  if (/^\/groupe\b/i.test(s.trim())) {
    await sock.sendMessage(jid, { text: 'La commande /groupe a été retirée. Je ne crée plus de groupes.' }, q);
    return true;
  }

  if (/^\/(lien|link)$/.test(s.trim()) && isGroup) {
    try {
      const md = await meta(sock, jid, true);
      if (!isBotAdmin(sock, md)) { await sock.sendMessage(jid, { text: 'Je dois etre admin pour creer un lien.' }, q); return true; }
      const code = await sock.groupInviteCode(jid);
      await sock.sendMessage(jid, { text: '🔗 https://chat.whatsapp.com/' + code }, q);
    } catch (e) {
      await sock.sendMessage(jid, { text: 'Je ne peux pas creer de lien ici.' }, q);
    }
    return true;
  }

  // ---- commandes de groupe ----
  if (isGroup) {
    const info = await requesterInfo(sock, jid, sender, senderPn);
    const canAdmin = info.owner || info.creator;

    if (canAdmin && !/^\//.test(t)) {
      const low = norm(t);
      const saysDelete = /(supprime|efface|nettoie|purge|enleve|retire|vire)/.test(low);
      if (saysDelete && /(ce message|ce msg|le message|celui la|celui-ci)/.test(low)) {
        const keyN = quotedKey(msg, jid);
        if (keyN) {
          try { await sock.sendMessage(jid, { delete: keyN }); } catch (e) {}
          return true;
        }
      }
      if (saysDelete && /(message|msg|truc|chose)/.test(low)) {
        const kwN = purgeKeyword(t);
        const allN = /(tout|tous|all)/.test(low);
        if (!kwN && !allN) {
          await sock.sendMessage(jid, { text: 'Quel mot exactement ? Exemple : supprime les messages avec insulte.' }, q);
          return true;
        }
        const resN = await purgeMessages(sock, jid, kwN, 300);
        await sock.sendMessage(jid, {
          text: '🧹 ' + resN.n + ' message(s) supprime(s)' + (kwN ? ' (mot : ' + kwN + ')' : '') + (resN.fail ? ', ' + resN.fail + ' echec(s)' : '') + '.',
        }, q);
        return true;
      }
      if (/(ferme|bloque|silence|mute)/.test(low) && /(groupe|group)/.test(low)) {
        try {
          await sock.groupSettingUpdate(jid, 'announcement');
          await sock.sendMessage(jid, { text: '🔇 Groupe ferme : seuls les admins ecrivent.' }, q);
        } catch (e) { await sock.sendMessage(jid, { text: 'Fermeture impossible : ' + e.message }, q); }
        return true;
      }
      if (/(ouvre|debloque|rouvre|unmute)/.test(low) && /(groupe|group)/.test(low)) {
        try {
          await sock.groupSettingUpdate(jid, 'not_announcement');
          await sock.sendMessage(jid, { text: '🔊 Groupe rouvert.' }, q);
        } catch (e) { await sock.sendMessage(jid, { text: 'Ouverture impossible : ' + e.message }, q); }
        return true;
      }
    }

    if (/^\/regles$/.test(s.trim())) {
      const c = cfgFor(jid);
      await sock.sendMessage(jid, { text: '*📜 Regles du groupe*\n\n' + (c.rules || '_Aucune regle definie._') }, q);
      return true;
    }

    m = s.match(/^\/regles\s+([\s\S]+)$/);
    if (m) {
      if (!canAdmin) { await deny(sock, jid, msg); return true; }
      const c = Object.assign({}, cfgFor(jid), { rules: t.replace(/^\/regles\s+/i, '').slice(0, 1200) });
      await saveCfg(jid, c);
      await sock.sendMessage(jid, { text: '✅ *Regles enregistrees*\n\n' + c.rules }, q);
      return true;
    }

    m = s.match(/^\/mod\s+(on|off|oui|non)$/);
    if (m) {
      if (!canAdmin) { await deny(sock, jid, msg); return true; }
      const on = /^(on|oui)$/.test(m[1]);
      const c = Object.assign({}, cfgFor(jid), { mod: on });
      await saveCfg(jid, c);
      await sock.sendMessage(jid, { text: on ? '🛡️ *Moderation active.* Insulte, spam ou lien = suppression + avertissement.' : '🔓 *Moderation desactivee* sur ce groupe.' }, q);
      return true;
    }

    m = s.match(/^\/antilink\s+(on|off|oui|non)$/);
    if (m) {
      if (!canAdmin) { await deny(sock, jid, msg); return true; }
      const c = Object.assign({}, cfgFor(jid), { antilink: /^(on|oui)$/.test(m[1]) });
      await saveCfg(jid, c);
      await sock.sendMessage(jid, { text: c.antilink ? '🔗 Antilink active : les liens des membres seront supprimes.' : '🔗 Antilink desactive.' }, q);
      return true;
    }

    m = s.match(/^\/antispam\s+(on|off|oui|non)$/);
    if (m) {
      if (!canAdmin) { await deny(sock, jid, msg); return true; }
      const c = Object.assign({}, cfgFor(jid), { antispam: /^(on|oui)$/.test(m[1]) });
      await saveCfg(jid, c);
      await sock.sendMessage(jid, { text: c.antispam ? '🚫 Antispam active.' : '🚫 Antispam desactive.' }, q);
      return true;
    }

    m = s.match(/^\/mute(?:\s+(\d{1,3}))?$/);
    if (m) {
      if (!canAdmin) { await deny(sock, jid, msg); return true; }
      try {
        await sock.groupSettingUpdate(jid, 'announcement');
        const mins = m[1] ? parseInt(m[1], 10) : 0;
        await sock.sendMessage(jid, { text: '🔇 Groupe ferme : seuls les admins ecrivent' + (mins ? ' pendant ' + mins + ' min.' : '.') }, q);
        if (mins > 0) {
          setTimeout(async () => {
            try { await sock.groupSettingUpdate(jid, 'not_announcement'); await sock.sendMessage(jid, { text: '🔊 Groupe rouvert, tout le monde peut ecrire.' }); } catch (e) {}
          }, mins * 60000);
        }
      } catch (e) { await sock.sendMessage(jid, { text: 'Je n ai pas pu fermer le groupe : ' + e.message }, q); }
      return true;
    }

    if (/^\/unmute$/.test(s.trim())) {
      if (!canAdmin) { await deny(sock, jid, msg); return true; }
      try {
        await sock.groupSettingUpdate(jid, 'not_announcement');
        await sock.sendMessage(jid, { text: '🔊 Groupe rouvert, tout le monde peut ecrire.' }, q);
      } catch (e) { await sock.sendMessage(jid, { text: 'Je n ai pas pu rouvrir : ' + e.message }, q); }
      return true;
    }

    if (/^\/(supprime|delete|del)\b/.test(s)) {
      if (!canAdmin) { await deny(sock, jid, msg); return true; }
      const key = quotedKey(msg, jid);
      if (!key) { await sock.sendMessage(jid, { text: 'Reponds au message a supprimer.' }, q); return true; }
      try { await sock.sendMessage(jid, { delete: key }); } catch (e) { await sock.sendMessage(jid, { text: 'Suppression impossible : ' + e.message }, q); }
      return true;
    }

    const actions = [
      [/^\/(avertir|warn)\b/, 'warn'],
      [/^\/(unwarn|pardonne)\b/, 'unwarn'],
      [/^\/(expulser|kick|retirer|remove|virer|ban)\b/, 'kick'],
      [/^\/(promouvoir|promote)\b/, 'promote'],
      [/^\/(retrograder|demote)\b/, 'demote'],
    ];
    for (const [re, kind] of actions) {
      if (re.test(s)) {
        if (!canAdmin) { await deny(sock, jid, msg); return true; }
        const out = await executiveAction(sock, jid, sender, msg, t, kind, senderPn).catch((e) => 'Erreur : ' + e.message);
        if (out) await sock.sendMessage(jid, { text: out }, q);
        return true;
      }
    }

    if (/^\/tagall\b/.test(s)) {
      if (!canAdmin) { await deny(sock, jid, msg); return true; }
      const mdT = await meta(sock, jid, true);
      const idsT = (mdT.participants || []).map((x) => x.id).filter(Boolean);
      const msgT = t.replace(/^\/tagall\s*/i, '').trim() || '📣';
      await sock.sendMessage(jid, { text: msgT + '\n\n' + idsT.map((x) => '@' + idOf(x)).join(' '), mentions: idsT });
      return true;
    }

    if (/^\/resume\b/.test(s)) {
      const lines = (recentMsgs.get(jid) || []).slice(-60).map((x) => idOf(x.sender) + ': ' + x.text).join('\n');
      if (!lines) { await sock.sendMessage(jid, { text: 'Rien a resumer pour le moment.' }, q); return true; }
      const sum = await generate([], 'Voici les derniers messages d un groupe WhatsApp. Resume en 5 points maximum, en francais, ton neutre et clair.\n\n' + lines.slice(-4000));
      await sock.sendMessage(jid, { text: sum ? '🧠 *Resume*\n\n' + String(sum).slice(0, 1500) : 'Resume indisponible.' }, q);
      return true;
    }

    if (/^\/infos\b/.test(s)) {
      const mdI = await meta(sock, jid, true);
      const adminsI = (mdI.participants || []).filter((x) => x.admin);
      const cfgI = cfgFor(jid);
      await sock.sendMessage(jid, {
        text: '*📋 ' + (mdI.subject || 'Groupe') + '*\n' +
          'Membres : ' + (mdI.participants || []).length + '\n' +
          'Admins : ' + adminsI.length + '\n' +
          'Je suis admin : ' + (isBotAdmin(sock, mdI) ? 'oui' : 'non') + '\n' +
          'Moderation : ' + (cfgI.mod ? 'active' : 'coupee') + '\n' +
          'Antilink : ' + (cfgI.antilink ? 'oui' : 'non') + '\n' +
          'Antispam : ' + (cfgI.antispam ? 'oui' : 'non') + '\n' +
          'Messages memorises : ' + (recentMsgs.get(jid) || []).length,
      }, q);
      return true;
    }

    let bm = t.match(/^\/(?:bienvenue|welcome)\s+([\s\S]+)$/i);
    if (bm) {
      if (!canAdmin) { await deny(sock, jid, msg); return true; }
      const cB = Object.assign({}, cfgFor(jid), { welcome: bm[1].slice(0, 500) });
      await saveCfg(jid, cB);
      await sock.sendMessage(jid, { text: '✅ Message d accueil enregistre. Utilise {user} pour la mention.' }, q);
      return true;
    }

    let am = t.match(/^\/(?:adieu|goodbye)\s+([\s\S]+)$/i);
    if (am) {
      if (!canAdmin) { await deny(sock, jid, msg); return true; }
      const cA = Object.assign({}, cfgFor(jid), { goodbye: am[1].slice(0, 500) });
      await saveCfg(jid, cA);
      await sock.sendMessage(jid, { text: '✅ Message d adieu enregistre.' }, q);
      return true;
    }

    if (/^\/insultes$/.test(s.trim())) {
      await sock.sendMessage(jid, { text: 'Mots surveilles : ' + INSULT_WORDS.length + '.\n`' + INSULT_WORDS.slice(0, 25).join('`, `') + '`…' }, q);
      return true;
    }
  }

  // rappel en langage naturel (ou /rappel 20m ...)
  const rem = parseReminder(t);
  if (rem) {
    const task = await createReminder(jid, rem, senderPn || sender);
    await sock.sendMessage(jid, {
      text: '⏰ *C est note*\n\n« ' + task.text + ' »\n' + fmtFull(rem.at) + '\n\n`/rappels` pour la liste.',
    }, q);
    return true;
  }

  // deuxieme chance : l IA extrait le rappel quand l analyse stricte echoue
  if (REMIND_HINT.test(s) && !/^\/[a-z]/i.test(s)) {
    const guessed = await aiParseReminder(t).catch(() => null);
    if (guessed) {
      const task2 = await createReminder(jid, guessed, senderPn || sender);
      await sock.sendMessage(jid, {
        text: '⏰ *C est note*\n\n« ' + task2.text + ' »\n' + fmtFull(guessed.at) + '\n\n`/rappels` pour la liste.',
      }, q);
      return true;
    }
  }

  return false;
}

// ---------- taches planifiees ----------
export async function loadTasks() {
  try {
    const rows = await listTasks();
    tasks = (rows || []).filter(Boolean);
    for (const t of tasks) {
      if (t.kind === 'groupcfg' && t.jid && t.cfg) groupCfg.set(t.jid, Object.assign(cfgFor(t.jid), t.cfg));
    }
  } catch (e) {
    tasks = [];
  }
}

async function tick() {
  const now = Date.now();
  const due = tasks.filter((t) => t.kind === 'reminder' && new Date(t.at).getTime() <= now);
  if (!due.length) return;
  const sock = getSock();
  if (!sock || !sock.user) return;
  for (const t of due) {
    let ok = false;
    try {
      const mention = t.author && String(t.jid).endsWith('@g.us') ? { mentions: [t.author] } : undefined;
      const tag = mention ? '@' + idOf(t.author) + ' ' : '';
      await sock.sendMessage(t.jid, Object.assign({ text: '⏰ *Rappel*\n\n' + tag + t.text }, mention || {}));
      ok = true;
    } catch (e) {
      t.attempts = (Number(t.attempts) || 0) + 1;
      t.lastError = String((e && e.message) || e).slice(0, 140);
    }
    if (!ok) {
      if ((Number(t.attempts) || 0) >= 40) {
        tasks = tasks.filter((x) => x.id !== t.id);
        await removeTask(t.id);
      } else {
        try { await saveTask(t); } catch (e) {}
      }
      continue;
    }
    tasks = tasks.filter((x) => x.id !== t.id);
    await removeTask(t.id);
  }
}

async function channelTick() {
  if (!CHANNEL_JID) return;
  const p = parts(new Date());
  if (p.dow !== 1 || p.h < 9) return;
  const weekKey = 'channel-' + new Date(Date.now() - TZ_OFFSET_H * 3600 * 1000).toISOString().slice(0, 10);
  if (tasks.some((t) => t.id === weekKey)) return;
  const sock = getSock();
  if (!sock || !sock.user) return;
  try {
    const odd = (p.d + p.mo) % 2 === 0;
    if (odd) {
      const text = await generate([], 'Ecris en francais un tres court post de chaine WhatsApp sur un fait utile du moment en Haiti ou dans le numerique : 3 phrases maximum, ton clair, sans lien, sans hashtag, sans emoji.');
      if (!text) return;
      await sock.sendMessage(CHANNEL_JID, { text: String(text).slice(0, 900) });
    } else {
      const text = await generate([], 'Propose une seule question de sondage courte pour une chaine WhatsApp haitienne generaliste, avec exactement trois reponses courtes. Reponds uniquement : QUESTION || REPONSE1 || REPONSE2 || REPONSE3');
      const bits = String(text || '').split('||').map((x) => x.trim()).filter(Boolean);
      if (bits.length < 4) return;
      await sock.sendMessage(CHANNEL_JID, { poll: { name: bits[0].slice(0, 200), values: bits.slice(1, 4), selectableCount: 1 } });
    }
    stats.channel++;
    const marker = { id: weekKey, kind: 'marker', jid: CHANNEL_JID, text: '', at: new Date().toISOString() };
    await saveTask(marker);
    tasks.push(marker);
  } catch (e) {}
}

async function dailyTick() {
  const p = parts(new Date());
  if (p.h < 10 || p.h > 22) return;
  const key = 'status-' + new Date(Date.now() - TZ_OFFSET_H * 3600 * 1000).toISOString().slice(0, 10);
  if (tasks.some((t) => t.id === key)) return;
  const sock = getSock();
  if (!sock || !sock.user) return;
  const res = await publishStatus('auto').catch((e) => ({ ok: false, error: e && e.message }));
  if (!res || !res.ok) { stats.statusError = (res && res.error) || 'echec'; return; }
  stats.statusError = null;
  const marker = { id: key, kind: 'marker', jid: 'status@broadcast', text: res.kind || '', at: new Date().toISOString() };
  await saveTask(marker);
  tasks.push(marker);
}

let started = false;
export function startFeatures(sockGetter, generator, targetsGetter) {
  getSock = sockGetter || (() => null);
  generate = generator || (async () => null);
  getTargets = targetsGetter || (() => []);
  if (started) return;
  started = true;
  loadTasks().catch(() => {});
  setTimeout(() => { loadTasks().catch(() => {}); tick().catch(() => {}); }, 8000);
  setInterval(() => { tick().catch(() => {}); }, 15000);
  setInterval(() => { loadTasks().catch(() => {}); }, 5 * 60 * 1000);
  setInterval(() => { channelTick().catch(() => {}); }, 10 * 60 * 1000);
  setTimeout(() => { channelTick().catch(() => {}); }, 60000);
  setInterval(() => { dailyTick().catch(() => {}); }, 30 * 60 * 1000);
  setTimeout(() => { dailyTick().catch(() => {}); }, 90 * 1000);
  // Sonde unique apres deploiement : publie un statut de test et garde l'erreur eventuelle dans le diagnostic.
  setTimeout(async () => {
    try {
      if ((await getKV('status:probe:2')) === VERSION) return;
      await setKV('status:probe:2', VERSION);
      const res = await publishStatus('humain').catch((e) => ({ ok: false, error: e && e.message }));
      stats.statusError = res && res.ok ? null : ((res && res.error) || 'echec');
    } catch (e) {}
  }, 15000);
}
