// chrono.js - notion du temps et du contexte, 100% locale (aucun appel IA, aucun reseau).
// Haiti = UTC-5 toute l annee : calcul direct, pas besoin d Intl.
const OFFSET_MS = -5 * 3600 * 1000;
const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTHS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];

// Accepte secondes, millisecondes, Long protobuf, ISO ou Date. Renvoie des ms UTC ou 0 si invalide.
export function tsMsOf(v) {
  if (v === null || v === undefined || v === '') return 0;
  let n = 0;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string') { const x = Number(v); n = Number.isFinite(x) ? x : (Date.parse(v) || 0); }
  else if (v instanceof Date) n = v.getTime();
  else if (typeof v === 'object') {
    if (typeof v.toNumber === 'function') { try { n = v.toNumber(); } catch (e) { n = 0; } }
    if (!n && typeof v.low === 'number') n = (Number(v.high) || 0) * 4294967296 + (v.low >>> 0);
    if (!n && typeof v.value === 'number') n = v.value;
    if (!n) { const x = Number(String(v)); n = Number.isFinite(x) ? x : 0; }
  } else n = Number(v) || 0;
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (n < 1e12) n = n * 1000;
  if (n < 946684800000 || n > Date.now() + 36 * 3600 * 1000) return 0;
  return Math.round(n);
}

function hp(ts) {
  const d = new Date(Number(ts || 0) + OFFSET_MS);
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), dow: d.getUTCDay() };
}
const p2 = (n) => String(n).padStart(2, '0');
export function fmtClock(ts) { const p = hp(ts); return p.h + ' h ' + p2(p.mi); }
export function fmtDate(ts) { const p = hp(ts); return p2(p.d) + '/' + p2(p.mo + 1) + '/' + p.y; }
export function fmtShort(ts) { const p = hp(ts); return p2(p.d) + '/' + p2(p.mo + 1) + ' ' + p2(p.h) + ' h ' + p2(p.mi); }
export function fmtFull(ts) {
  const p = hp(ts);
  return DAYS[p.dow] + ' ' + p.d + (p.d === 1 ? 'er' : '') + ' ' + MONTHS[p.mo] + ' ' + p.y + ' a ' + p.h + ' h ' + p2(p.mi);
}
export function periodOfDay(ts) {
  const h = hp(ts).h;
  if (h < 5) return 'nuit, tres tard';
  if (h < 12) return 'matin';
  if (h < 18) return 'apres-midi';
  if (h < 23) return 'soir';
  return 'nuit';
}
export function whenLabel(ts, now) {
  const a = hp(now), b = hp(ts);
  const dayA = Date.UTC(a.y, a.mo, a.d), dayB = Date.UTC(b.y, b.mo, b.d);
  const diff = Math.round((dayA - dayB) / 86400000);
  if (diff === 0) return "aujourd'hui a " + fmtClock(ts);
  if (diff === 1) return 'hier a ' + fmtClock(ts);
  if (diff === 2) return 'avant-hier a ' + fmtClock(ts);
  if (diff > 2 && diff < 7) return DAYS[b.dow] + ' dernier a ' + fmtClock(ts);
  return 'le ' + fmtDate(ts) + ' a ' + fmtClock(ts);
}
export function relShort(ms) {
  ms = Math.max(0, Number(ms) || 0);
  if (ms < 45000) return 'a l instant';
  const m = Math.round(ms / 60000);
  if (m < 60) return 'il y a ' + m + ' min';
  const h = Math.round(m / 60);
  if (h < 24) return 'il y a ' + h + ' h';
  return 'il y a ' + Math.floor(ms / 86400000) + ' j';
}
export function relLong(ms) {
  ms = Math.max(0, Number(ms) || 0);
  if (ms < 20000) return 'a l instant';
  if (ms < 60000) return 'il y a ' + Math.round(ms / 1000) + ' secondes';
  const m = Math.round(ms / 60000);
  if (m < 2) return 'il y a 1 minute';
  if (m < 60) return 'il y a ' + m + ' minutes';
  const h = Math.floor(m / 60);
  if (h < 24) { const r = Math.round((ms % 3600000) / 60000); return 'il y a ' + h + ' h' + (r && h < 6 ? ' ' + r + ' min' : ''); }
  const j = Math.floor(h / 24);
  if (j === 1) return 'il y a 1 jour';
  if (j < 30) return 'il y a ' + j + ' jours';
  const mo = Math.floor(j / 30);
  if (mo < 12) return 'il y a ' + mo + ' mois';
  return 'il y a ' + Math.floor(mo / 12) + ' an(s)';
}
function oneLine(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
function firstName(n) { return String(n || '').trim().split(/\s+/)[0] || ''; }
export function kindLabel(k) {
  const map = { image: 'image', video: 'video', audio: 'note vocale', sticker: 'sticker', document: 'document', gif: 'GIF', contact: 'contact', location: 'position', reaction: 'reaction', poll: 'sondage' };
  return map[k] || k || 'message';
}

// Bloc injecte dans le prompt systeme : heure reelle, fil horodate, trous, message cite.
export function timeContext(m) {
  m = m || {};
  const now = Number(m.nowTs) || Date.now();
  const out = [];
  out.push('[NOTION DU TEMPS - horodatages reels calcules localement, heure d Haiti (UTC-5, toute l annee)]');
  out.push('Maintenant : ' + fmtFull(now) + ' (' + periodOfDay(now) + ').');
  const msgTs = Number(m.msgTs) || now;
  const lag = now - msgTs;
  if (lag > 20000) out.push('Son message a ete envoye ' + fmtFull(msgTs) + ' (' + relLong(lag) + ').');
  const hist = Array.isArray(m.history) ? m.history.filter((h) => h && h.content && tsMsOf(h.at) > 0) : [];
  const who = firstName(m.userName) || 'Ton interlocuteur';
  if (hist.length) {
    out.push('Fil horodate des derniers messages echanges (heure d Haiti, le plus recent en dernier) :');
    for (const h of hist.slice(-10)) {
      const at = tsMsOf(h.at);
      const label = h.role === 'assistant' ? 'Toi (Kybra)' : who;
      out.push('  [' + fmtShort(at) + ' | ' + relLong(now - at) + '] ' + label + ' : ' + oneLine(h.content).slice(0, 220));
    }
  }
  let lastUser = null, lastBot = null;
  for (const h of hist) { const at = tsMsOf(h.at); if (h.role === 'assistant') lastBot = { at }; else lastUser = { at }; }
  if (lastUser) out.push('Dernier message de ' + who + ' avant celui-ci : ' + whenLabel(lastUser.at, now) + ' (' + fmtFull(lastUser.at) + ', ' + relLong(now - lastUser.at) + ').');
  if (lastBot) out.push('Ta derniere reponse a ' + who + ' : ' + whenLabel(lastBot.at, now) + ' (' + fmtFull(lastBot.at) + ', ' + relLong(now - lastBot.at) + ').');
  const ref = lastBot || lastUser;
  if (ref) {
    const gap = now - ref.at;
    if (gap < 60000) out.push('Vous etes en pleine conversation : moins d une minute depuis le dernier echange.');
    else if (gap < 30 * 60000) out.push('Dernier echange il y a ' + relLong(gap) + ' : la conversation continue.');
    else out.push('Trou dans la conversation : ' + relLong(gap) + ' sans aucun message depuis le dernier echange (' + whenLabel(ref.at, now) + ').');
  } else if (!hist.length) {
    out.push('Aucun message anterieur dans cette conversation : soit c est le tout premier echange, soit l historique n a pas ete conserve.');
  }
  const q = m.quoted;
  if (q && (q.text || q.kind)) {
    const a = q.author || 'cette personne';
    let s = 'MESSAGE CITE : ' + who + ' repond a un message de ' + a;
    if (tsMsOf(q.at) > 0) s += ' envoye ' + whenLabel(tsMsOf(q.at), now) + ' (' + fmtFull(tsMsOf(q.at)) + ', ' + relLong(now - tsMsOf(q.at)) + ')';
    if (q.kind && q.kind !== 'text') s += ' [type : ' + kindLabel(q.kind) + ']';
    s += ' : ' + (q.text ? '"' + oneLine(q.text).slice(0, 600) + '"' : '(sans texte)') + '.';
    s += ' Ta reponse doit coller a ce message cite.';
    out.push(s);
  }
  out.push('Regles absolues : ces horodatages sont fiables et font partie de ta memoire. Pour toute question du genre "ca remonte a quand", "quand est-ce que je t ai parle", "combien de temps", "tu te souviens de...", appuie-toi dessus et donne la date et la duree reelles (ex : "hier soir a 23 h 12, il y a 9 h"). Ne dis JAMAIS que tu n as pas la trace de la date, de l heure ou des timestamps, et ne demande jamais a la personne de te les fournir : tu les as ici. Pour un message cite, tu connais son auteur, son contenu et son heure.');
  return out.join('\n');
}

// Prefixe court ajoute au dernier message utilisateur : rend la citation impossible a ignorer pour les petits modeles.
export function quotedPrefix(m) {
  const q = m && m.quoted;
  if (!q || (!q.text && !q.kind)) return '';
  const now = Number(m.nowTs) || Date.now();
  let s = '[Contexte WhatsApp : la personne repond a un message';
  if (q.author) s += ' de ' + q.author;
  if (tsMsOf(q.at) > 0) s += ' du ' + fmtShort(tsMsOf(q.at)) + ' (' + relLong(now - tsMsOf(q.at)) + ')';
  if (q.kind && q.kind !== 'text' && q.text) s += ' [type : ' + kindLabel(q.kind) + ']';
  s += ' : ' + (q.text ? '"' + oneLine(q.text).slice(0, 500) + '"' : '(' + kindLabel(q.kind) + ', sans texte)') + ']';
  return s;
}
