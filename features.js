// Commandes, moderation, rappels, sondages, evenements, statuts et stickers.
import fs from 'node:fs';
import path from 'node:path';
import { downloadMediaMessage } from 'baileys';
import { listTasks, saveTask, removeTask } from './store.js';
import {
  MENU_TEXT, ANNOUNCE_TEXT, OWNER_NAME, OWNER_PHONE, OWNER_PHONES, CHANNEL_URL, CHANNEL_JID,
  TZ_OFFSET_H, INSULT_WORDS, LINK_WORDS, VERSION, WEBNOTE_URL, CREATOR_TITLE, DEFAULT_RULES,
} from './config.js';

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

let getSock = () => null;
let generate = async () => null;
let getTargets = () => [];

export const stats = {
  reminders: 0, moderated: 0, kicked: 0, warned: 0, polls: 0, events: 0,
  statuses: 0, channel: 0, groups: 0, stickers: 0, commands: 0,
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
    'URL:' + WEBNOTE_URL,
    'NOTE:' + CREATOR_TITLE + ' · WebNote',
    'END:VCARD',
  ].join('\n');
}

export async function sendOwnerCard(sock, jid, quoted) {
  await sock.sendMessage(
    jid,
    { contacts: { displayName: OWNER_NAME + ' · WebNote', contacts: [{ vcard: ownerVcard() }] } },
    quoted ? { quoted } : undefined
  );
}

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

export async function sendAnnouncement(sock, jid) {
  await sock.sendMessage(jid, { text: ANNOUNCE_TEXT });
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
const REMIND_VERB = /(rappelle[- ]?moi|rappelle|\brappel\b|remind(?:er)? me|\bremind\b|sonje|memoriz|rapel)/i;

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
  const when = parseWhen(core);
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
    c = { mod: true, antilink: false, antispam: true, maxWarnings: 2, rules: DEFAULT_RULES, welcome: '' };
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

async function sanction(sock, jid, targetJid, reason) {
  const cfg = cfgFor(jid);
  const key = jid + '|' + idOf(targetJid);
  const n = (warnings.get(key) || 0) + 1;
  warnings.set(key, n);
  stats.warned++;
  const tag = '@' + idOf(targetJid);
  if (n < cfg.maxWarnings) {
    await sock.sendMessage(jid, {
      text: '⚠️ ' + tag + ' — ' + reason + '.\\nAvertissement *' + n + '/' + cfg.maxWarnings + '*. La prochaine fois, exclusion.',
      mentions: [targetJid],
    }).catch(() => {});
  } else {
    warnings.delete(key);
    await sock.sendMessage(jid, {
      text: '🚪 ' + tag + ' est exclu : ' + reason + '.',
      mentions: [targetJid],
    }).catch(() => {});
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
  if (!isBotAdmin(sock, md)) return false;
  const cfg = cfgFor(jid);
  if (!cfg.mod) return false;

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
  if (!removed) return false;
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

export function hasPending(jid) {
  const p = pending.get(jid);
  if (!p) return false;
  if (Date.now() - p.at > 15 * 60 * 1000) { pending.delete(jid); return false; }
  return true;
}

export async function proposePoll(sock, jid, question, options, quoted) {
  const opts = options.map((o) => String(o).trim()).filter(Boolean).slice(0, 12);
  if (!question || opts.length < 2) {
    await sock.sendMessage(jid, { text: 'Format : `/sondage Ta question | Choix 1 | Choix 2`' }, quoted ? { quoted } : undefined);
    return false;
  }
  setPending(jid, 'poll', { question: String(question).slice(0, 200), options: opts });
  const preview = [
    '*📊 Apercu du sondage*',
    '',
    '*' + String(question).slice(0, 200) + '*',
    ...opts.map((o) => '○ ' + o),
    '',
    '_Reponds *ok* pour publier, ou *annule*._',
  ].join('\n');
  await sock.sendMessage(jid, { text: preview }, quoted ? { quoted } : undefined);
  return true;
}

export async function proposeEvent(sock, jid, ev, quoted) {
  if (!ev || !ev.name || !ev.start) {
    await sock.sendMessage(jid, { text: 'Format : `/event Nom | 24/12 20h | Lieu | Description`' }, quoted ? { quoted } : undefined);
    return false;
  }
  setPending(jid, 'event', ev);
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
  return true;
}

async function sendEvent(sock, jid, ev) {
  try {
    const mod = await import('baileys');
    const genFrom = mod.generateWAMessageFromContent || (mod.default && mod.default.generateWAMessageFromContent);
    if (!genFrom) return false;
    const msg = genFrom(jid, {
      eventMessage: {
        name: ev.name,
        description: ev.description || '',
        startTime: Math.floor(ev.start.getTime() / 1000),
        endTime: Math.floor((ev.end || new Date(ev.start.getTime() + 2 * 3600 * 1000)).getTime() / 1000),
        isCanceled: false,
        extraGuestsAllowed: true,
        location: ev.location ? { name: ev.location, degreesLatitude: 0, degreesLongitude: 0 } : undefined,
      },
    }, { userJid: sock.user && sock.user.id });
    await sock.relayMessage(jid, msg.message, { messageId: msg.key.id });
    stats.events++;
    return true;
  } catch (e) {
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
    await sock.sendMessage(jid, { poll: { name: p.data.question, values: p.data.options, selectableCount: 1 } });
    stats.polls++;
    return true;
  }
  if (p.kind === 'event') {
    const ok = await sendEvent(sock, jid, p.data);
    if (!ok) {
      await sock.sendMessage(jid, {
        text: '*🗓️ ' + p.data.name + '*\n🕒 ' + fmtFull(p.data.start) + (p.data.location ? '\n📍 ' + p.data.location : '') + (p.data.description ? '\n\n' + p.data.description : ''),
      });
    }
    stats.events++;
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
  const buf = pickSticker();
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
          await sock.sendMessage('status@broadcast', { image: { url }, caption }, { statusJidList: targets });
          stats.statuses++;
          return { ok: true, kind: k };
        }
      }
    } catch (e) {}
  }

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
  await sock.sendMessage('status@broadcast', { text: String(text).slice(0, 700) }, { statusJidList: targets });
  stats.statuses++;
  return { ok: true, kind: 'humain' };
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
  const { sock, msg, jid, isGroup, text, sender, senderPn } = ctx;
  const t = String(text || '').trim();
  const s = norm(t);
  const q = (isGroup || true) && msg ? { quoted: msg } : undefined;
  if (!t) return false;
  stats.commands++;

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
  if (/^\/(contact|fiche)\s+(kenny|createur|créateur)$/i.test(t) || /(donne[- ]moi|envoie[- ]moi|je veux|comment).{0,20}(contact|fiche|numero|numéro).{0,20}(kenny|createur|créateur)/i.test(t)) {
    await sock.sendMessage(jid, { text: 'Voila sa fiche 👇' }, q);
    await sendOwnerCard(sock, jid, msg);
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
      await proposePoll(sock, jid, bits[0], bits.slice(1), msg);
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
      await proposeEvent(sock, jid, pe, msg);
      const pp2 = pending.get(jid);
      if (pp2) pp2.author = senderPn || sender;
    }
    return true;
  }

  // statuts (proprietaire)
  if (/^\/statut\b/.test(s)) {
    if (!isOwnerPn(senderPn || sender)) { await deny(sock, jid, msg); return true; }
    const kind = /art|tableau|oeuvre/.test(s) ? 'art' : /humain|pensee|pensée/.test(s) ? 'humain' : 'auto';
    await sock.sendMessage(jid, { text: 'Je prepare le statut...' }, q);
    const res = await publishStatus(kind).catch((e) => ({ ok: false, error: e.message }));
    await sock.sendMessage(jid, { text: res.ok ? '✅ Statut publie (' + res.kind + ').' : 'Statut non publie : ' + res.error }, q);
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

  // creation de groupe (proprietaire)
  m = t.match(/^\/groupe\s+([\s\S]{2,80})$/i);
  if (m) {
    if (!isOwnerPn(senderPn || sender)) { await deny(sock, jid, msg); return true; }
    const subject = m[1].trim().replace(/[\r\n]+/g, ' ').slice(0, 60);
    let created = null;
    const meP = senderPn || sender;
    const candidates = [meP, idOf(meP) + '@s.whatsapp.net'].filter(Boolean);
    for (const list of [candidates, []]) {
      try {
        created = await sock.groupCreate(subject, list);
        if (created && created.id) break;
      } catch (e) {
        created = null;
      }
    }
    if (!created || !created.id) {
      await sock.sendMessage(jid, { text: 'Je n ai pas pu creer le groupe. Verifie que mon numero peut creer des groupes, puis redemande.' }, q);
      return true;
    }
    let code = null;
    try { code = await sock.groupInviteCode(created.id); } catch (e) {}
    stats.groups++;
    await sock.sendMessage(jid, {
      text: '✅ *Groupe cree*\n\n*' + subject + '*\n' + (code ? 'Lien : https://chat.whatsapp.com/' + code : 'Je te donnerai le lien des que possible.') + '\n\n_Ajoute-moi comme admin et je prends la moderation en main._',
    }, q);
    try {
      await sock.sendMessage(created.id, { text: 'Salut 👋 Kybra au rapport. Ajoutez-moi admin et je gere le groupe : insultes, spam, liens. `/regles` pour les regles, `/menu` pour mes commandes.' });
    } catch (e) {}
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
    try {
      const mention = t.author && String(t.jid).endsWith('@g.us') ? { mentions: [t.author] } : undefined;
      const tag = mention ? '@' + idOf(t.author) + ' ' : '';
      await sock.sendMessage(t.jid, Object.assign({ text: '⏰ *Rappel*\n\n' + tag + t.text }, mention || {}));
    } catch (e) {}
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
  const res = await publishStatus('auto').catch(() => ({ ok: false }));
  if (!res || !res.ok) return;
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
  setInterval(() => { channelTick().catch(() => {}); }, 10 * 60 * 1000);
  setTimeout(() => { channelTick().catch(() => {}); }, 60000);
  setInterval(() => { dailyTick().catch(() => {}); }, 30 * 60 * 1000);
  setTimeout(() => { dailyTick().catch(() => {}); }, 90 * 1000);
}
