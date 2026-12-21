// Identite, chaine, version et catalogue de commandes partages par Kybra.
export const VERSION = process.env.KYBRA_VERSION || '1.7.8';

// Quotas quotidiens par utilisateur (remis a zero chaque jour, heure Haiti)
export const DAILY_IMAGE_LIMIT = Number(process.env.DAILY_IMAGE_LIMIT || 10);
export const DAILY_TOKEN_LIMIT = Number(process.env.DAILY_TOKEN_LIMIT || 100000);
export const DAILY_VOICE_LIMIT = Number(process.env.DAILY_VOICE_LIMIT || 30);

export const OWNER_NAME = process.env.OWNER_NAME || 'Kenny';
export const OWNER_PHONE = (process.env.OWNER_PHONE || '50935196415').replace(/\D/g, '');
export const OWNER_PHONES = String(process.env.OWNER_PHONES || OWNER_PHONE)
  .split(',')
  .map((x) => x.replace(/\D/g, ''))
  .filter(Boolean);

export const WEBNOTE_URL = 'https://webnote-gold.vercel.app/u/kenny';
export const CREATOR_TITLE = process.env.CREATOR_TITLE || 'Createur de Kybra';

export const CHANNEL_URL = process.env.CHANNEL_URL || 'https://whatsapp.com/channel/0029VbEqmgRKmCPPk7HNz332';
export const CHANNEL_JID = process.env.CHANNEL_JID || '0029VbEqmgRKmCPPk7HNz332@newsletter';
export const TZ_OFFSET_H = 5; // Haiti = UTC-5 toute l annee

export const DEFAULT_RULES = [
  'Respect entre membres.',
  'Pas d insultes, pas de haine.',
  'Pas de spam ni de liens non autorises.',
  'Pas de contenu adulte.',
].join('\n');

export const MENU_TEXT = [
  '╭─── *KYBRA* ───╮',
  '   _assistant WhatsApp_',
  '╰───────────────╯',
  '',
  '*⚡ CE QUE JE FAIS TOUT SEULE*',
  '› je supprime les insultes, le spam et les liens',
  '› j accueille les nouveaux membres',
  '› je publie un statut chaque jour',
  '',
  '*📌 BASE*',
  '• `/menu` — cette liste',
  '• `/qui` — qui je suis',
  '• `/chaine` — ma chaîne WhatsApp',
  '',
  '*⏰ RAPPELS*',
  '• `/rappel 20m sortir`',
  '• `/rappel 8h30 appeler maman`',
  '• « rappelle-moi demain à 8h de payer »',
  '• `/rappels` — ma liste',
  '• `/annule 2` — supprimer le n°2',
  '',
  '*📊 SONDAGES & ÉVÉNEMENTS*',
  '• `/sondage Question | Choix 1 | Choix 2`',
  '• `/event Réveillon | 24/12 20h | Chez moi`',
  '• `/liste Titre | Choix A ; Choix B`',
  '› je montre un aperçu, tu réponds `ok` ou tu tapes sur le bouton',
  '',
  '*🖼️ IMAGES*',
  '• `/image un lion en costume`',
  '• « dessine-moi une plage au coucher du soleil »',
  '_Génération gratuite, environ 10 secondes — 10 images par jour._',
  '',
  '*🎙️ VOCAUX*',
  '• `/vocal ton texte` — je le dis en note vocale',
  '• « réponds-moi en vocal » — je lis ma réponse',
  '• envoie-moi un vocal — je l’écoute et je réponds',
  '_Jusqu’à 30 notes vocales par jour._',
  '',
  '*🎠 CARROUSEL*',
  '• `/carousel vidéos de football` — cartes avec images et bouton',
  '• envoie un lien YouTube ou un site — je le transforme en cartes',
  '',
  '*🧹 NETTOYAGE*',
  '• `/purge mot` — supprime les messages avec ce mot',
  '• `/purge tout` — vide les 50 derniers',
  '• `/supprime` — efface le message cité',
  '',
  '*🛡️ MODÉRATION* (groupes où je suis admin)',
  '• `/mod on` / `/mod off`',
  '• `/antilink on` / `/antispam on`',
  '• `/regles ...` — définir les règles',
  '• `/bienvenue texte` — message d’accueil',
  '• `/avertir @membre` / `/unwarn @membre`',
  '• `/expulser @membre`',
  '• `/mute 30` / `/unmute`',
  '• `/promouvoir @membre` / `/retrograder @membre`',
  '• `/tagall message` — mentionner tout le monde',
  '• `/resume` — résumé des derniers messages',
  '_Réservé au créateur du groupe._',
  '',
  '*👥 GROUPE*',
  '• `/lien` — lien d’invitation',
  '• `/infos` — infos du groupe',
  '',
  '_Tape `/` seul pour revoir cette liste._',
].join('\n');

const _rel = new Date(Date.now() - TZ_OFFSET_H * 3600 * 1000);
const RELEASE_DATE = String(_rel.getUTCDate()).padStart(2, '0') + '.' + String(_rel.getUTCMonth() + 1).padStart(2, '0') + '.' + _rel.getUTCFullYear();

const _bold = (s) => String(s).replace(/[A-Za-z0-9]/g, (c) => {
  const n = c.charCodeAt(0);
  if (n >= 65 && n <= 90) return String.fromCodePoint(0x1d5d4 + (n - 65));
  if (n >= 97 && n <= 122) return String.fromCodePoint(0x1d5ee + (n - 97));
  return String.fromCodePoint(0x1d7ec + (n - 48));
});
const _ctr = (s, w = 32) => " ".repeat(Math.max(0, Math.floor((w - s.length) / 2))) + s;
const _wrap = (text, width) => {
  const out = [];
  let cur = "";
  for (const word of String(text).split(/\s+/)) {
    if (!cur) cur = word;
    else if (cur.length + 1 + word.length <= width) cur += " " + word;
    else { out.push(cur); cur = word; }
  }
  if (cur) out.push(cur);
  return out;
};
const _tree = (items) => {
  const lines = [];
  items.forEach((item, i) => {
    const last = i === items.length - 1;
    _wrap(item, 44).forEach((ln, k) => {
      if (k === 0) lines.push("  " + (last ? "└─ " : "├─ ") + ln);
      else lines.push("  " + (last ? "   " : "│  ") + ln);
    });
  });
  return lines;
};
const BAR = "━".repeat(32);
const ANNOUNCE_SECTIONS = [
  { n: "01", title: "SMART STICKERS", items: [
    "Bibliothèque intégrée : rire, pleurs, cœur, OK, wow…",
    "Sélection intelligente selon le ton de la conversation.",
    "Aucun sticker dans les discussions sérieuses et aucune répétition successive.",
    "Réponse automatique avec un sticker Kybra lorsqu'un utilisateur en envoie un.",
  ] },
  { n: "02", title: "INTERACTIVE BUTTONS", items: [
    "Intégration de véritables boutons interactifs WhatsApp.",
    "Confirmations simplifiées.",
    "Sondages et événements : OUI / NON.",
    "Interactions accessibles en un clic.",
  ] },
  { n: "03", title: "WEB CAROUSEL", items: [
    "Cartes interactives avec images et titres.",
    "Vidéos YouTube avec bouton Regarder.",
    "Extraction d'images depuis les sites web.",
    "Nouvelle commande : /carousel",
  ] },
  { n: "04", title: "CONTACTS & STATUS", items: [
    "Ajout automatique des personnes qui écrivent à Kybra.",
    "Amélioration de la distribution des statuts quotidiens.",
    "Suppression de la commande /groupe.",
  ] },
  { n: "05", title: "NIGHT MODE", items: [
    "Activation entre 23h00 et 04h00.",
    "Interactions nocturnes plus naturelles.",
    "Message contextuel : « Ah tu dors pas 😅 »",
    "Une seule intervention par nuit.",
  ] },
  { n: "06", title: "AI CORE ENHANCEMENT", items: [
    "Modèles IA supplémentaires en secours.",
    "Réponses plus réfléchies et vérifiées.",
    "Optimisation des recherches Web.",
    "Harmonisation des accents et emojis.",
  ] },
];
const _sectionLines = [];
ANNOUNCE_SECTIONS.forEach((s) => {
  _sectionLines.push(s.n + ". " + _bold(s.title), "");
  _sectionLines.push(..._tree(s.items), "");
});
export const ANNOUNCE_TEXT = [
  _ctr("KYBRA"),
  _ctr("TECHNOLOGIES GROUP"),
    "",
  _ctr("SOFTWARE & AI"),
  _ctr("─ OFFICIAL UPDATE ─"),
    "",
    BAR,
    "",
    "  " + _bold("VERSION") + "     " + VERSION,
    "  " + _bold("RELEASE") + "     " + RELEASE_DATE,
    "  " + _bold("STATUS") + "      STABLE",
].join("\n");

export const ANNOUNCE_DETAILS = [
  _ctr("KYBRA"),
  _ctr("TECHNOLOGIES GROUP"),
    "",
  _ctr("SOFTWARE & AI"),
  _ctr("─ OFFICIAL UPDATE ─"),
    "",
    BAR,
    "",
    "  " + _bold("VERSION") + "     " + VERSION,
    "  " + _bold("RELEASE") + "     " + RELEASE_DATE,
    "  " + _bold("STATUS") + "      STABLE",
  "",
  BAR,
  "",
  ..._sectionLines,
  BAR,
  "",
  _ctr("RELEASE STATUS"),
  "",
  "     ● UPDATE SUCCESSFUL",
  "     ● SYSTEMS OPERATIONAL",
  "     ● VERSION " + VERSION + " ACTIVE",
  "",
  BAR,
  "",
  _ctr("THANK YOU FOR USING"),
  _ctr("KYBRA"),
  "",
  _ctr("KYBRA TECHNOLOGIES GROUP"),
  _ctr("SOFTWARE & AI"),
  "",
  _ctr("© " + _rel.getUTCFullYear()),
].join("\n");

export const CAPABILITIES = [
  'Ce que tu sais faire, et que tu peux annoncer quand on te le demande :',
  '- repondre a tout, en francais, creole ou anglais, avec recherche web quand il faut verifier un fait recent ;',
  '- generer des images gratuitement (/image ou « dessine-moi... ») ;',
  '- poser des rappels en langage naturel, les lister et les annuler ;',
  '- moderer un groupe ou tu es admin, toute seule : insultes, spam et liens supprimes, avertissement puis exclusion, sans avoir besoin d etre mentionnee ;',
  '- purger tous les messages contenant un mot cle (/purge mot) ;',
  '- creer de vrais sondages, des listes et des evenements (/sondage, /liste, /event), avec un apercu valide avant publication ;',
  '- accueillir les nouveaux membres, mentionner tout le groupe (/tagall), resumer la conversation (/resume) ;',
  '- publier un statut par jour (oeuvre d art ou pensee), sans commande ;',
  '- envoyer des stickers adaptes au ton (rire, pleure, coeur, ok, wow...) et repondre aux stickers recus ;',
  '- gerer ta chaine WhatsApp ;',
  '- envoyer un carrousel de cartes avec images et bouton Regarder (videos, sites, /carousel) ;',
  '- poser de vrais boutons cliquables Oui / Non pour les confirmations ;',
  '- ajouter automatiquement a tes contacts toute personne qui t ecrit en prive ;',
  '- generer des notes vocales gratuitement et ecouter les vocaux recus ;',
  'Si on te demande tes commandes, tu reponds en une phrase puis tu ajoutes le jeton [[MENU]] seul sur la derniere ligne.',
  'Si on te demande de montrer des videos, des images ou un site, tu ajoutes [[CAROUSEL:requete precise]] seul sur la derniere ligne : le systeme envoie un carrousel de cartes.' ,
  'Si on te demande une image, tu peux ajouter [[IMG:description precise en anglais]] seul sur la derniere ligne : le systeme genere et envoie l image.',
  'Si on te demande de repondre en vocal, tu ajoutes [[VOICE:le texte a dire, court et naturel]] seul sur la derniere ligne : le systeme genere et envoie la note vocale.',
].join('\n');

export const INSULT_WORDS = [
  'connard', 'connasse', 'salaud', 'salope', 'pute', 'putain', 'putasse', 'enculer', 'enculÃ©',
  'fdp', 'fils de pute', 'filsdepute', 'batard', 'bÃ¢tard', 'abruti', 'debile', 'dÃ©bile', 'imbecile', 'imbÃ©cile',
  'cretin', 'crÃ©tin', 'attarde', 'attardÃ©', 'tapette', 'pede', 'pÃ©dÃ©', 'negre', 'nÃ¨gre', 'nigger',
  'chiennasse', 'ferme ta gueule', 'ta gueule', 'va te faire foutre', 'suce ma', 'branleur',
  'ordure', 'dechet humain', 'dÃ©chet humain', 'enbesil', 'maldifis', 'kokorat',
].filter(Boolean);

export const LINK_WORDS = ['http://', 'https://', 'www.', 'chat.whatsapp.com', 'wa.me/', 't.me/'];
