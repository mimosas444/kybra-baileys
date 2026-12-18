// Commandes, moderation de groupe, rappels et chaine WhatsApp.
import { listTasks, saveTask, removeTask } from './store.js';
import { MENU_TEXT, OWNER_NAME, OWNER_PHONE, CHANNEL_URL, CHANNEL_JID, TZ_OFFSET_H, INSULT_WORDS } from './config.js';

const idOf = (j) => String(j || '').split('@')[0].split(':')[0];
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’`]/g, "'");

let tasks = [];
const modOff = new Set();
const warnings = new Map();
const groupCache = new Map();

export const stats = { tasks: 0, moderated: 0, kicked: 0, reminders: 0, channel: 0, groups: 0 };

export function ownerVcard() {
  return [
    'BEGIN:VCARD',
    'VERSION:3.0',
    'N:;' + OWNER_NAME + ';;;',
    'FN:' + OWNER_NAME + ' · WYK',
    'ORG:WYK',
    'TITLE:Createur de Kybra',
    'TEL;type=CELL;type=VOICE;waid=' + OWNER_PHONE + ':+' + OWNER_PHONE,
    'URL:https://wykht.com',
    'NOTE:Createur de Kybra, commandes WYK',
    'END:VCARD',
  ].join('\n');
}

export async function sendOwnerCard(sock, jid, quoted) {
  await sock.sendMessage(
    jid,
    { contacts: { displayName: OWNER_NAME + ' · WYK', contacts: [{ vcard: ownerVcard() }] } },
    quoted ? { quoted } : undefined
  );
}

export async function sendMenu(sock, jid, quoted) {
  await sock.sendMessage(jid, { text: MENU_TEXT }, quoted ? { quoted } : undefined);
}

export async function sendChannel(sock, jid, quoted) {
  const text = '📣 Ma chaine WhatsApp : ' + CHANNEL_URL + '\nChaque semaine j y publie une actu utile ou un sondage. Rejoins.';
  await sock.sendMessage(jid, { text }, quoted ? { quoted } : undefined);
}

// ---------- helpers temps (Haiti, UTC-5) ----------
function parts(d) {
  const x = new Date(d.getTime() - TZ_OFFSET_H * 3600 * 1000);
  return { y: x.getUTCFullYear(), mo: x.getUTCMonth(), d: x.getUTCDate(), h: x.getUTCHours(), mi: x.getUTCMinutes(), dow: x.getUTCDay() };
}
function fromLocal(y, mo, d, h, mi) {
  return new Date(Date.UTC(y, mo, d, h + TZ_OFFSET_H, mi, 0, 0));
}
function fmt(d) {
  const p = parts(d);
  return String(p.h).padStart(2, '0') + 'h' + String(p.mi).padStart(2, '0');
}

export function parseReminder(text) {
  const s = norm(text);
  if (!/(rappelle[- ]?moi|fais[- ]?moi un rappel|un rappel|^\/?rappel\b|remind me|reminder)/.test(s)) return null;
  const now = new Date();
  let at = null;
  let m = s.match(/dans\s+(\d{1,3})\s*(minutes?|mins?|mn|m|heures?|hrs?|h)\b/);
  if (m) {
    const n = parseInt(m[1], 10);
    const unit = /^h/.test(m[2]) ? 3600 * 1000 : 60 * 1000;
    at = new Date(now.getTime() + n * unit);
  } else {
    m = s.match(/(demain|aujourd'?hui)?\s*(?:a|vers)\s*(\d{1,2})\s*(?:h|:)\s*(\d{0,2})/);
    if (m) {
      const p = parts(now);
      const hh = parseInt(m[2], 10);
      const mi = m[3] ? parseInt(m[3], 10) : 0;
      let dayShift = /demain/.test(m[1] || '') ? 1 : 0;
      at = fromLocal(p.y, p.mo, p.d + dayShift, hh, mi);
      if (at.getTime() <= now.getTime() + 30000) at = fromLocal(p.y, p.mo, p.d + dayShift + 1, hh, mi);
    }
  }
  if (!at) return null;
  const body = String(text)
    .replace(/^.*?(rappelle[- ]?moi|rappelle|rappel|remind(er)? me|remind)\s*/i, '')
    .replace(/dans\s+\d{1,3}\s*(minutes?|mins?|mn|heures?|hrs?|h|m)\b/i, '')
    .replace(/(demain|aujourd'?hui)?\s*(?:à|a|vers)?\s*\d{1,2}\s*(?:h|:)\s*\d{0,2}(?=\s|$)/i, '')
    .replace(/^\s*(de|d'|que|qu'|pour|to)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!body) return null;
  return { at, body: body.slice(0, 300) };
}

async function createReminder(jid, rem) {
  const id = Math.random().toString(36).slice(2, 8);
  const task = { id, kind: 'reminder', jid, text: rem.body, at: rem.at.toISOString() };
  await saveTask(task);
  tasks.push(task);
  stats.reminders++;
  stats.tasks = tasks.filter((t) => t.kind === 'reminder').length;
  return task;
}

// ---------- groupes ----------
async function meta(sock, jid) {
  const hit = groupCache.get(jid);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.md;
  const md = await sock.groupMetadata(jid);
  groupCache.set(jid, { md, at: Date.now() });
  return md;
}

function myIds(sock) {
  const u = (sock && sock.user) || {};
  return [idOf(u.id), idOf(u.lid)].filter(Boolean);
}

function participantOf(md, jid) {
  const id = idOf(jid);
  return (md.participants || []).find((p) => idOf(p.id) === id || (p.lid && idOf(p.lid) === id)) || null;
}

function isBotAdmin(sock, md) {
  const ids = myIds(sock);
  return (md.participants || []).some((p) => ids.includes(idOf(p.id)) && (p.admin === 'admin' || p.admin === 'superadmin'));
}

export async function botAdmin(sock, jid) {
  try { const md = await meta(sock, jid); return isBotAdmin(sock, md); } catch (e) { return false; }
}

export function moderationOff(jid) { return modOff.has(jid); }

function isOwnerNumber(jid) { return idOf(jid) === OWNER_PHONE; }

export function detectInsult(text) {
  const s = ' ' + norm(text).replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ') + ' ';
  for (const w of INSULT_WORDS) {
    const t = norm(w);
    if (t.includes(' ') ? s.includes(' ' + t + ' ') : new RegExp('\\b' + t + '\\b').test(s)) return w;
  }
  return null;
}

export async function moderateGroup(ctx) {
  const { sock, msg, jid, text, sender } = ctx;
  try {
    const md = await meta(sock, jid);
    if (!isBotAdmin(sock, md)) return false;
    if (modOff.has(jid)) return false;
    const hit = detectInsult(text);
    if (!hit) return false;
    const target = participantOf(md, sender);
    if (target && target.admin) return false;
    try { await sock.sendMessage(jid, { delete: msg.key }); } catch (e) {}
    const key = jid + '|' + idOf(sender);
    const n = (warnings.get(key) || 0) + 1;
    warnings.set(key, n);
    stats.moderated++;
    if (n < 2) {
      await sock.sendMessage(
        jid,
        { text: '⚠️ @' + idOf(sender) + ' on garde ca propre ici. Mot interdit : « ' + hit + ' ». Deuxieme fois, je te sors.', mentions: [sender] }
      );
    } else {
      warnings.delete(key);
      await sock.sendMessage(jid, { text: '🚪 @' + idOf(sender) + ' est sorti : insulte répétée après avertissement.', mentions: [sender] });
      try { await sock.groupParticipantsUpdate(jid, [sender], 'remove'); stats.kicked++; } catch (e) {}
    }
    return true;
  } catch (e) {
    return false;
  }
}

function targetOf(msg, text) {
  const m = msg.message || {};
  const ext = m.extendedTextMessage || m.imageMessage || m.videoMessage || {};
  const ci = ext.contextInfo || {};
  if (ci.mentionedJid && ci.mentionedJid.length) return String(ci.mentionedJid[0]);
  if (ci.participant) return String(ci.participant);
  const num = String(text || '').match(/\+?(\d{8,15})/);
  return num ? num[1] + '@s.whatsapp.net' : null;
}

export async function executiveAction(sock, jid, sender, msg, text, kind) {
  const md = await meta(sock, jid);
  const requester = participantOf(md, sender);
  const ok = isBotAdmin(sock, md);
  if (!ok) return 'Je ne suis pas admin ici, je ne peux rien faire. Nomme-moi admin et redemande.';
  if (!requester || (!requester.admin && !isOwnerNumber(sender))) return 'Seuls les admins du groupe peuvent me demander ca.';
  const target = targetOf(msg, text);
  if (!target) return 'Cite le membre (@nom) ou reponds a son message.';
  const tp = participantOf(md, target);
  if (!tp) return 'Cette personne n est pas dans le groupe.';
  if (tp.admin === 'superadmin') return 'Le createur du groupe est intouchable.';
  if (tp.admin === 'admin' && requester.admin !== 'superadmin' && !isOwnerNumber(sender)) {
    return 'C est un admin : seul le createur du groupe peut le retirer.';
  }
  if (kind === 'kick') {
    await sock.groupParticipantsUpdate(jid, [target], 'remove');
    stats.kicked++;
    await sock.sendMessage(jid, { text: '🚪 @' + idOf(target) + ' a ete retire par un admin.', mentions: [target] });
    return null;
  }
  const key = jid + '|' + idOf(target);
  const n = (warnings.get(key) || 0) + 1;
  warnings.set(key, n);
  await sock.sendMessage(jid, { text: '⚠️ @' + idOf(target) + ' avertissement ' + n + '/2. A la prochaine, exclusion.', mentions: [target] }, { quoted: msg });
  return null;
}

// ---------- routeur de commandes ----------
export function wantsMenu(text) {
  const s = norm(text).trim();
  return /^\/(menu|aide|help|commandes)$/.test(s)
    || /^(menu|aide|help)$/.test(s)
    || /(tu sais faire quoi|qu'?est[- ]ce que tu (sais|peux) faire|liste (de tes|des) commandes|tes commandes|quelles commandes|what can you do)/.test(s);
}

export async function handleCommand(ctx) {
  const { sock, msg, jid, isGroup, text, sender } = ctx;
  const t = String(text || '').trim();
  const s = norm(t);
  const q = isGroup ? { quoted: msg } : undefined;
  if (!t) return false;

  if (wantsMenu(t)) { await sendMenu(sock, jid, isGroup ? msg : null); return true; }

  if (/^\/(contact|createur|creator)$/.test(s.trim()) || /(numero|contact|fiche|vcard|wa\.me).{0,30}(kenny|createur|creator)/.test(s) || /(qui t'?a (cree|fait|fabrique)|qui est derriere toi|who (made|created) you)/.test(s)) {
    await sock.sendMessage(jid, { text: 'C est ' + OWNER_NAME + ' qui m a cree. Sa fiche juste en dessous 👇' }, q);
    await sendOwnerCard(sock, jid, isGroup ? msg : null);
    return true;
  }

  if (/^\/(chaine|channel|pub)$/.test(s.trim()) || /(ta chaine|ta chaine whatsapp|lien de ta chaine)/.test(s)) {
    await sendChannel(sock, jid, isGroup ? msg : null);
    return true;
  }

  let m = t.match(/^\/(?:groupe|group|creer|créer)\s+(.{2,60})$/i);
  if (m) {
    try {
      const subject = m[1].trim();
      const g = await sock.groupCreate(subject, [sender]);
      const code = await sock.groupInviteCode(g.id);
      stats.groups++;
      await sock.sendMessage(jid, { text: 'Groupe « ' + subject + ' » créé ✅\nLien : https://chat.whatsapp.com/' + code + '\nJe n ajoute personne tout seul, c est toi qui invites.' }, q);
      try { await sock.sendMessage(g.id, { text: 'Kybra au rapport. Tague-moi avec @ et /menu pour mes commandes.' }); } catch (e) {}
    } catch (e) {
      await sock.sendMessage(jid, { text: 'Je n ai pas pu creer le groupe : ' + e.message }, q);
    }
    return true;
  }

  if (/^\/(lien|link)$/.test(s.trim()) && isGroup) {
    try {
      const code = await sock.groupInviteCode(jid);
      await sock.sendMessage(jid, { text: 'Lien d invitation : https://chat.whatsapp.com/' + code }, q);
    } catch (e) {
      await sock.sendMessage(jid, { text: 'Je ne peux pas creer de lien ici (je dois etre admin).' }, q);
    }
    return true;
  }

  m = t.match(/^\/(?:sondage|poll)\s+([\s\S]+)$/i);
  if (m) {
    const parts = m[1].split('|').map((x) => x.trim()).filter(Boolean);
    if (parts.length < 3) {
      await sock.sendMessage(jid, { text: 'Format : /sondage Ta question | Choix 1 | Choix 2' }, q);
    } else {
      await sock.sendMessage(jid, { poll: { name: parts[0].slice(0, 200), values: parts.slice(1, 12).map((v) => v.slice(0, 90)), selectableCount: 1 } }, q);
    }
    return true;
  }

  if (/^\/(rappels|reminders)$/.test(s.trim())) {
    const mine = tasks.filter((x) => x.kind === 'reminder' && (x.jid === jid || isOwnerNumber(sender)));
    if (!mine.length) await sock.sendMessage(jid, { text: 'Aucun rappel en attente.' }, q);
    else {
      const list = mine.slice(0, 12).map((x, i) => (i + 1) + '. ' + fmt(new Date(x.at)) + ' — ' + x.text).join('\n');
      await sock.sendMessage(jid, { text: '⏰ Rappels en attente :\n' + list + '\n\n/annule 1 pour en supprimer un.' }, q);
    }
    return true;
  }

  m = t.match(/^\/(?:annule|cancel|supprime)\s+(\d{1,2})$/i);
  if (m) {
    const mine = tasks.filter((x) => x.kind === 'reminder' && (x.jid === jid || isOwnerNumber(sender)));
    const target = mine[parseInt(m[1], 10) - 1];
    if (!target) await sock.sendMessage(jid, { text: 'Ce numero n existe pas. /rappels pour la liste.' }, q);
    else {
      tasks = tasks.filter((x) => x.id !== target.id);
      await removeTask(target.id);
      await sock.sendMessage(jid, { text: 'Rappel supprime : « ' + target.text + ' »' }, q);
    }
    return true;
  }

  if (isGroup) {
    m = s.match(/^\/mod\s+(on|off|oui|non)$/);
    if (m) {
      try {
        const md = await meta(sock, jid);
        const requester = participantOf(md, sender);
        if (!(requester && requester.admin === 'superadmin') && !isOwnerNumber(sender)) {
          await sock.sendMessage(jid, { text: 'Seul le createur du groupe (ou mon proprietaire) peut changer la moderation.' }, q);
        } else if (/^(on|oui)$/.test(m[1])) {
          modOff.delete(jid);
          await sock.sendMessage(jid, { text: '🛡️ Moderation active : insulte = message supprime + avertissement, puis exclusion.' }, q);
        } else {
          modOff.add(jid);
          await sock.sendMessage(jid, { text: 'Moderation desactivee sur ce groupe.' }, q);
        }
      } catch (e) {
        await sock.sendMessage(jid, { text: 'Erreur moderation : ' + e.message }, q);
      }
      return true;
    }

    if (/^\/(avertir|warn)\b/.test(s)) {
      const msgOut = await executiveAction(sock, jid, sender, msg, t, 'warn').catch((e) => 'Erreur : ' + e.message);
      if (msgOut) await sock.sendMessage(jid, { text: msgOut }, q);
      return true;
    }

    if (/^\/(expulser|kick|retirer|remove|virer)\b/.test(s)) {
      const msgOut = await executiveAction(sock, jid, sender, msg, t, 'kick').catch((e) => 'Erreur : ' + e.message);
      if (msgOut) await sock.sendMessage(jid, { text: msgOut }, q);
      return true;
    }

    if (/^\/(insultes|mots)$/.test(s.trim())) {
      await sock.sendMessage(jid, { text: 'Mots surveilles (' + INSULT_WORDS.length + ') :\n' + INSULT_WORDS.join(', ') }, q);
      return true;
    }
  }

  const rem = parseReminder(t);
  if (rem) {
    const task = await createReminder(jid, rem);
    await sock.sendMessage(jid, { text: '⏰ C est note : « ' + task.text + ' » a ' + fmt(rem.at) + '. Je te le rappelle ici.' }, q);
    return true;
  }

  return false;
}

// ---------- taches planifiees ----------
export async function loadTasks() {
  try {
    const rows = await listTasks();
    tasks = (rows || []).filter(Boolean);
    stats.tasks = tasks.filter((t) => t.kind === 'reminder').length;
  } catch (e) {
    tasks = [];
  }
}

async function tick(getSock) {
  const now = Date.now();
  const due = tasks.filter((t) => t.kind === 'reminder' && new Date(t.at).getTime() <= now);
  if (!due.length) return;
  const sock = getSock();
  if (!sock || !sock.user) return;
  for (const t of due) {
    try {
      await sock.sendMessage(t.jid, { text: '⏰ Rappel : ' + t.text });
    } catch (e) {}
    tasks = tasks.filter((x) => x.id !== t.id);
    await removeTask(t.id);
  }
  stats.tasks = tasks.filter((t) => t.kind === 'reminder').length;
}

async function channelTick(getSock, generate) {
  if (!CHANNEL_JID || !generate) return;
  const p = parts(new Date());
  if (p.dow !== 1 || p.h < 9) return;
  const weekKey = 'channel-' + new Date(Date.now() - TZ_OFFSET_H * 3600 * 1000).toISOString().slice(0, 10) + '-w' + Math.floor((p.d + 6) / 7);
  if (tasks.some((t) => t.id === weekKey)) return;
  const sock = getSock();
  if (!sock || !sock.user) return;
  const odd = (p.d + p.mo) % 2 === 0;
  try {
    if (odd) {
      const text = await generate([], 'Ecris en francais un tres court post de chaine WhatsApp sur un fait utile du moment en Haiti ou dans le numerique : 3 phrases maximum, ton clair, sans lien, sans hashtag, sans emoji. Ne cite aucune source si tu n es pas sur.');
      if (!text) return;
      await sock.sendMessage(CHANNEL_JID, { text: String(text).slice(0, 900) });
    } else {
      const text = await generate([], 'Propose une seule question de sondage courte et interessante pour une chaine WhatsApp haitienne generaliste, avec exactement trois reponses courtes. Reponds uniquement au format : QUESTION || REPONSE1 || REPONSE2 || REPONSE3');
      const parts2 = String(text || '').split('||').map((x) => x.trim()).filter(Boolean);
      if (parts2.length < 4) return;
      await sock.sendMessage(CHANNEL_JID, { poll: { name: parts2[0].slice(0, 200), values: parts2.slice(1, 4).map((v) => v.slice(0, 90)), selectableCount: 1 } });
    }
    stats.channel++;
    await saveTask({ id: weekKey, kind: 'marker', jid: CHANNEL_JID, text: '', at: new Date().toISOString() });
    tasks.push({ id: weekKey, kind: 'marker', jid: CHANNEL_JID, text: '', at: new Date().toISOString() });
  } catch (e) {}
}

let started = false;
export function startFeatures(getSock, generate) {
  if (started) return;
  started = true;
  loadTasks().catch(() => {});
  setInterval(() => { tick(getSock).catch(() => {}); }, 30000);
  setInterval(() => { channelTick(getSock, generate).catch(() => {}); }, 10 * 60 * 1000);
  setTimeout(() => { channelTick(getSock, generate).catch(() => {}); }, 45000);
}
