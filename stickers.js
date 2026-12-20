// Bibliotheque de stickers integres : rire, pleure, coeur, ok, wow... choisis selon le ton.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.join(HERE, 'assets', 'stickers');

export const stickerStats = { sent: 0, skippedSerious: 0, skippedCooldown: 0, missing: 0, last: null, history: [] };
function note(m) { stickerStats.history.push(new Date().toISOString() + ' ' + String(m).slice(0, 140)); if (stickerStats.history.length > 30) stickerStats.history.shift(); }

function norm(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’\x60]/g, "'");
}

// ordre = priorite. Chaque emotion a ses mots-cles (texte normalise sans accents).
const PACK = [
  { key: 'pleure', file: 'pleure.webp', re: /(\bpleure|\bpleurer|\bpleurs|\bsnif+|\btriste|\bje suis mal|\bca fait mal|\bc est dur|\bdesole pour|\bdegout)/, emo: /😭|😢|💔/ },
  { key: 'fache', file: 'fache.webp', re: /(\bcolere|\benerv|\benerve|\bmarre|\bfache|\bfâche|\bca m enerve|\bras le bol|\bdegoute)/, emo: /😡|🤬|😤/ },
  { key: 'rire', file: 'rire.webp', re: /(\bmdr+|\bptdr+|\blol\b|\blmao\b|\bhaha+|\bhehe+|\bxd\b|\bdrole\b|\bmarrant|\bje rigole|\brire\b|\bune blague|\bc est comique|\btrop fort\b)/, emo: /😂|🤣/ },
  { key: 'coeur', file: 'coeur.webp', re: /(\bje t aime|\bje t'aime|\bamour|\bbisou+|\bmon coeur|\bcherie|\bma cherie|\bmon cheri|\bcouple|\bje t adore)/, emo: /❤️|😍|🥰|😘|💕|💖/ },
  { key: 'merci', file: 'merci.webp', re: /(\bmerci+|\bthanks|\bthank you|\bje te remercie|\btrop gentil|\bgrace a toi)/, emo: /🙏/ },
  { key: 'fete', file: 'fete.webp', re: /(\bbravo\b|\bfelicitations|\bjoyeux anniversaire|\bbon anniversaire|\banniversaire|\bparty\b|\bça se fete|\bca se fete|\bbien joue|\bgg\b|\bchampion|\brespect\b)/, emo: /🎉|🥳|🎂|👏/ },
  { key: 'wow', file: 'wow.webp', re: /(\bwow\b|\bwaouh?\b|\bincroyable|\bserieux\b|\bdingue\b|\bno way\b|\bwhat\b|\bchoquant|\bhallucinant|\bje n y crois pas)/, emo: /😱|😮|🤯/ },
  { key: 'pense', file: 'pense.webp', re: /(\bhmm+\b|\bje pense|\bje crois|\bpourquoi\b|\bcomment\b|\bpeut etre|\bmaybe\b|\bje me demande|\bune question)/, emo: /🤔/ },
  { key: 'dodo', file: 'dodo.webp', re: /(\bdodo\b|\bdort\b|\bdors\b|\bdormir\b|\bje vais me coucher|\bbonne nuit|\bfatigue|\bcreve\b|\bje dors)/, emo: /😴|🥱/ },
  { key: 'cool', file: 'cool.webp', re: /(\bcool\b|\bg[ée]nial|\bgenial|\bnickel|\bgood\b|\bstyle\b|\bca gere|\bca marche|\bparfait\b)/, emo: /😎/ },
  { key: 'ok', file: 'ok.webp', re: /(\bok+\b|\bokay\b|\bd accord|\bdaccord|\bca marche|\bpas de souci|\bcompris\b|\bvas y\b|\bgo\b|\bentendu\b)/, emo: /👍|✅|👌/ },
];

const SERIOUS_RE = /(\bcondoleance|\bdeces\b|\bdecede|\benterrement|\bfunerailles|\bmaladie|\bcancer|\bhopital|\burgence|\baccident|\bblesse|\bgrave\b|\bprobleme|\bsouci|\bdette|\bfacture|\bavocat|\bpolice\b|\btribunal|\bmenace|\bdeprim|\bsuicide|\bdivorce|\blicencie|\bchome|\bexpulse|\binsulte|\bplainte|\bconflit|\bdispute|\bguerre)/;

const lastAt = new Map();
const dayCount = new Map();

export function emotionOf(text) {
  const t = norm(text);
  if (!t) return null;
  for (const p of PACK) {
    if (p.re.test(t)) return p.key;
    if (p.emo && p.emo.test(String(text || ''))) return p.key;
  }
  return null;
}

export function pickBuiltinSticker(emotion) {
  try {
    let file = null;
    const hit = PACK.find(function (p) { return p.key === emotion; });
    if (hit && fs.existsSync(path.join(DIR, hit.file))) file = hit.file;
    else {
      const files = fs.readdirSync(DIR).filter(function (f) { return f.endsWith('.webp'); });
      if (!files.length) { stickerStats.missing++; return null; }
      file = files[Math.floor(Math.random() * files.length)];
    }
    return fs.readFileSync(path.join(DIR, file));
  } catch (e) { stickerStats.missing++; return null; }
}

export function hasBuiltinStickers() {
  try { return fs.existsSync(DIR) && fs.readdirSync(DIR).some(function (f) { return f.endsWith('.webp'); }); } catch (e) { return false; }
}

function isSerious(text, reply) {
  const t = norm(String(text || '') + ' ' + String(reply || ''));
  if (SERIOUS_RE.test(t)) return true;
  if (/https?:\/\//i.test(String(reply || ''))) return true;
  return false;
}

function dayKey() { return new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10); }

// Envoi contextuel : jamais dans une conversation serieuse, pas deux fois de suite, plafond par jour.
export function maybeContextSticker(sock, jid, text, reply, opts) {
  const o = opts || {};
  try {
    const isGroup = Boolean(o.isGroup);
    const emo = emotionOf(text) || emotionOf(reply);
    if (!emo) return false;
    if (isSerious(text, reply)) { stickerStats.skippedSerious++; return false; }
    const now = Date.now();
    const cd = isGroup ? 25 * 60 * 1000 : 7 * 60 * 1000;
    if (now - (lastAt.get(jid) || 0) < cd) { stickerStats.skippedCooldown++; return false; }
    const dk = jid + ':' + dayKey();
    const used = dayCount.get(dk) || 0;
    if (used >= (isGroup ? 6 : 10)) { stickerStats.skippedCooldown++; return false; }
    const chance = isGroup ? 0.16 : 0.3;
    if (Math.random() > chance) return false;
    const buf = pickBuiltinSticker(emo);
    if (!buf) return false;
    return sock.sendMessage(jid, { sticker: buf }).then(function () {
      lastAt.set(jid, Date.now());
      dayCount.set(dk, used + 1);
      stickerStats.sent++;
      stickerStats.last = emo;
      note('sticker ' + emo + ' -> ' + String(jid).slice(0, 24));
      return true;
    }).catch(function (e) { note('sticker echec ' + e.message); return false; });
  } catch (e) { note('sticker err ' + e.message); return false; }
}


// Envoi force mais controle (quand le modele propose explicitement un sticker avec [[STICKER:...]]).
export async function sendEmotionStickerNow(sock, jid, emotion, text, reply, opts) {
  try {
    const o = opts || {};
    if (isSerious(text, reply)) { stickerStats.skippedSerious++; return false; }
    const now = Date.now();
    const cd = (o.isGroup ? 25 : 7) * 60 * 1000;
    if (now - (lastAt.get(jid) || 0) < cd) { stickerStats.skippedCooldown++; return false; }
    const emo = PACK.some(function (x) { return x.key === String(emotion || '').toLowerCase(); }) ? String(emotion).toLowerCase() : null;
    const buf = pickBuiltinSticker(emo || undefined);
    if (!buf) return false;
    await sock.sendMessage(jid, { sticker: buf });
    lastAt.set(jid, now);
    const dk = jid + ':' + dayKey();
    dayCount.set(dk, (dayCount.get(dk) || 0) + 1);
    stickerStats.sent++;
    stickerStats.last = emo || 'random';
    note('sticker choisi ' + (emo || 'random') + ' -> ' + String(jid).slice(0, 24));
    return true;
  } catch (e) { note('sticker force err ' + e.message); return false; }
}

export function stickerCatalog() { try { return fs.readdirSync(DIR).filter(function (f) { return f.endsWith('.webp'); }); } catch (e) { return []; } }
