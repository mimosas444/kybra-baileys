// Identite, chaine, version et catalogue de commandes partages par Kybra.
export const VERSION = process.env.KYBRA_VERSION || '1.7.7';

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

export const ANNOUNCE_TEXT = [
  '╭━━━━━━━━━━━━━━━━━━━━━━╮',
  '       ◈ KYBRA SYSTEM',
  '       UPDATE CENTER',
  '╰━━━━━━━━━━━━━━━━━━━━━━╯',
  '',
  '   ✧ VERSION ' + VERSION,
  '   ◉ RELEASE · ' + RELEASE_DATE,
  '',
  '◈ STATUS : UPDATE INSTALLED',
].join('\n');

export const ANNOUNCE_DETAILS = [
  '╭━━━━━━━━━━━━━━━━━━━━━━╮',
  '       ◈ KYBRA SYSTEM',
  '       UPDATE CENTER',
  '╰━━━━━━━━━━━━━━━━━━━━━━╯',
  '',
  '   ✧ VERSION ' + VERSION,
  '   ◉ RELEASE · ' + RELEASE_DATE,
  '',
  '━━━━━━━━━━━━━━━━━━━━━━━━',
  '',
  '✦ 01 — SMART STICKERS',
  '   ├─ Bibliothèque intégrée : rire, pleure, cœur, ok, wow…',
  '   ├─ Kybra en place un adapté au ton de la conversation.',
  '   ├─ Jamais dans une discussion sérieuse, jamais deux fois de suite.',
  '   └─ Quand tu lui envoies un sticker, il répond avec un des siens.',
  '',
  '✦ 02 — BOUTONS CLIQUABLES',
  '   ├─ Vrais boutons WhatsApp pour les confirmations.',
  '   ├─ Sondages et événements : Oui / Non d’un simple tap.',
  '   └─ Plus besoin d’écrire « ok ».',
  '',
  '✦ 03 — CARROUSEL WEB',
  '   ├─ Cartes à balayer avec image, titre et bouton.',
  '   ├─ Vidéos YouTube : bouton Regarder.',
  '   ├─ Un lien de site : Kybra collecte ses images.',
  '   └─ Nouvelle commande : /carousel',
  '',
  '✦ 04 — CONTACTS & STATUTS',
  '   ├─ Chaque personne qui écrit à Kybra est ajoutée à ses contacts.',
  '   ├─ Le statut quotidien de Kybra leur parvient mieux.',
  '   └─ La commande /groupe a été retirée.',
  '',
  '✦ 05 — MODE NOCTURNE',
  '   ├─ Entre 23h et 4h, un petit tic humain.',
  '   ├─ « Ah tu dors pas 😅 » une seule fois par nuit.',
  '   └─ Jamais deux fois dans la même soirée.',
  '',
  '✦ 06 — CERVEAU +',
  '   ├─ Plus de modèles IA en secours.',
  '   ├─ Réponses plus réfléchies et mieux vérifiées.',
  '   ├─ Recherche web déclenchée plus intelligemment.',
  '   └─ Accents et emojis nettoyés partout.',
  '',
  '✦ 07 — FIABILITÉ',
  '   ├─ Reconnexion et keepalive améliorés.',
  '   ├─ Historique et messages manqués mieux récupérés.',
  '   └─ Suppression des relances automatiques inutiles.',
  '',
  '━━━━━━━━━━━━━━━━━━━━━━━━',
  '',
  '◈ STATUS : ALL SYSTEMS UPDATED',
  '',
  "Merci d'utiliser KYBRA.",
  '',
  '       © KYBRA IA',
  '╰━━━━━━━━━━━━━━━━━━━━━━╯',
].join('\n');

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
