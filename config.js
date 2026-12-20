// Identite, chaine, version et catalogue de commandes partages par Kybra.
export const VERSION = process.env.KYBRA_VERSION || '1.5.0';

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
  'Ã¢ÂÂ­Ã¢ÂÂÃ£ÂÂ *KYBRA* Ã£ÂÂÃ¢ÂÂÃ¢ÂÂ®',
  '   _assistant WhatsApp_',
  'Ã¢ÂÂ°Ã¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂ¯',
  '',
  '*Ã¢ÂÂ¡ CE QUE JE FAIS TOUT SEUL*',
  'Ã¢ÂÂº je supprime les insultes, le spam et les liens',
  'Ã¢ÂÂº j accueille les nouveaux membres',
  'Ã¢ÂÂº je publie un statut chaque jour',
  '',
  '*Ã¢ÂÂ¨Ã¯Â¸Â BASE*',
  'Ã¢ÂÂ¢ `/menu` Ã¢ÂÂ cette liste',
  'Ã¢ÂÂ¢ `/qui` Ã¢ÂÂ qui je suis',
  'Ã¢ÂÂ¢ `/chaine` Ã¢ÂÂ ma chaine WhatsApp',
  '',
  '*Ã¢ÂÂ° RAPPELS*',
  'Ã¢ÂÂ¢ `/rappel 20m sortir`',
  'Ã¢ÂÂ¢ `/rappel 8h30 appeler maman`',
  'Ã¢ÂÂ¢ ÃÂ« rappelle-moi demain a 8h de payer ÃÂ»',
  'Ã¢ÂÂ¢ `/rappels` Ã¢ÂÂ ma liste',
  'Ã¢ÂÂ¢ `/annule 2` Ã¢ÂÂ supprimer le nÃÂ°2',
  '',
  '*Ã°ÂÂÂ SONDAGES & EVENEMENTS*',
  'Ã¢ÂÂ¢ `/sondage Question | Choix 1 | Choix 2`',
  'Ã¢ÂÂ¢ `/event Reveillon | 24/12 20h | Chez moi`',
  'Ã¢ÂÂ¢ `/liste Titre | Choix A ; Choix B`',
  'Ã¢ÂÂº je montre un apercu, tu reponds `ok`',
  '',
  '*Ã°ÂÂÂ¼Ã¯Â¸Â IMAGES*',
  'Ã¢ÂÂ¢ `/image un lion en costume`',
  'Ã¢ÂÂ¢ ÃÂ« dessine-moi une plage au coucher du soleil ÃÂ»',
  '_Generation gratuite, environ 10 secondes._',
  '',
  '*Ã°ÂÂ§Â¹ NETTOYAGE*',
  'Ã¢ÂÂ¢ `/purge mot` Ã¢ÂÂ supprime les messages avec ce mot',
  'Ã¢ÂÂ¢ `/purge tout` Ã¢ÂÂ vide les 50 derniers',
  'Ã¢ÂÂ¢ `/supprime` Ã¢ÂÂ efface le message cite',
  '',
  '*Ã°ÂÂÂ¡Ã¯Â¸Â MODERATION* (groupes ou je suis admin)',
  'Ã¢ÂÂ¢ `/mod on` / `/mod off`',
  'Ã¢ÂÂ¢ `/antilink on` / `/antispam on`',
  'Ã¢ÂÂ¢ `/regles ...` Ã¢ÂÂ definir les regles',
  'Ã¢ÂÂ¢ `/bienvenue texte` Ã¢ÂÂ message d accueil',
  'Ã¢ÂÂ¢ `/avertir @membre` / `/unwarn @membre`',
  'Ã¢ÂÂ¢ `/expulser @membre`',
  'Ã¢ÂÂ¢ `/mute 30` / `/unmute`',
  'Ã¢ÂÂ¢ `/promouvoir @membre` / `/retrograder @membre`',
  'Ã¢ÂÂ¢ `/tagall message` Ã¢ÂÂ mentionner tout le monde',
  'Ã¢ÂÂ¢ `/resume` Ã¢ÂÂ resume des derniers messages',
  '_Reserve au createur du groupe._',
  '',
  '*Ã°ÂÂÂ¥ GROUPE*',
  'Ã¢ÂÂ¢ `/groupe Nom du groupe`',
  'Ã¢ÂÂ¢ `/lien` Ã¢ÂÂ lien d invitation',
  'Ã¢ÂÂ¢ `/infos` Ã¢ÂÂ infos du groupe',
  '',
  '',
  '*🎙️ VOCAUX*',
  '• `/vocal ton texte` — je le dis en note vocale',
  '• « réponds-moi en vocal » — je lis ma réponse',
  '• envoie-moi un vocal — je l écoute et je réponds',
  '_Jusqu à 30 notes vocales par jour._',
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
  '━━━━━━━━━━━━━━━━━━━━━━━━',
  '',
  '✦ 01 — AI VOICE ENGINE',
  '   ├─ Notes vocales générées par IA.',
  '   ├─ Voix françaises naturelles, gratuites.',
  '   ├─ Deux moteurs en cascade : Edge TTS puis Gemini.',
  '   └─ Nouvelle commande : /vocal',
  '',
  '✦ 02 — VOICE READER',
  '   ├─ Les notes vocales reçues sont transcrites.',
  '   ├─ Transcription gratuite, en français, créole ou anglais.',
  '   └─ Réponse possible en note vocale.',
  '',
  '✦ 03 — SMART QUOTA',
  '   ├─ 30 notes vocales par jour et par utilisateur.',
  '   ├─ 10 images par jour et par utilisateur.',
  '   └─ Remise à zéro chaque minuit.',
  '',
  '✦ 04 — AI IMAGE ENGINE V2',
  "   ├─ Plusieurs moteurs d'image gratuits combinés.",
  '   ├─ Nouvelle commande : /image',
  '   └─ Génération simplifiée.',
  '',
  '✦ 05 — REMINDERS ENGINE',
  '   ├─ Rappels plus fiables, jamais perdus.',
  "   ├─ Reprise automatique en cas d'échec.",
  '   └─ Langage naturel : français, créole, anglais.',
  '',
  '✦ 06 — SECURITY & MODERATION',
  '   ├─ Détection automatique des insultes.',
  '   ├─ Protection anti-spam et anti-liens.',
  '   ├─ Avertissements et exclusions automatiques.',
  '   └─ Nouvelle commande : /purge',
  '',
  '✦ 07 — GROUP MANAGEMENT',
  '   ├─ Message de bienvenue automatique.',
  '   ├─ Commandes /tagall, /resume, /infos',
  '   └─ Publication quotidienne de statuts.',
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
  '- generer des images gratuitement (/image ou ÃÂ« dessine-moi... ÃÂ») ;',
  '- poser des rappels en langage naturel, les lister et les annuler ;',
  '- moderer un groupe ou tu es admin, toute seule : insultes, spam et liens supprimes, avertissement puis exclusion, sans avoir besoin d etre mentionnee ;',
  '- purger tous les messages contenant un mot cle (/purge mot) ;',
  '- creer de vrais sondages, des listes et des evenements (/sondage, /liste, /event), avec un apercu valide avant publication ;',
  '- accueillir les nouveaux membres, mentionner tout le groupe (/tagall), resumer la conversation (/resume) ;',
  '- publier un statut par jour (oeuvre d art ou pensee), sans commande ;',
  '- renvoyer des stickers quand on t en envoie ;',
  '- gerer ta chaine WhatsApp et creer des groupes avec lien d invitation.',
  '- generer des notes vocales gratuitement et ecouter les vocaux recus ;',
  'Si on te demande tes commandes, tu reponds en une phrase puis tu ajoutes le jeton [[MENU]] seul sur la derniere ligne.',
  'Si on te demande une image, tu peux ajouter [[IMG:description precise en anglais]] seul sur la derniere ligne : le systeme genere et envoie l image.',
  'Si on te demande de repondre en vocal, tu ajoutes [[VOICE:le texte a dire, court et naturel]] seul sur la derniere ligne : le systeme genere et envoie la note vocale.',
].join('\n');

export const INSULT_WORDS = [
  'connard', 'connasse', 'salaud', 'salope', 'pute', 'putain', 'putasse', 'enculer', 'enculÃÂ©',
  'fdp', 'fils de pute', 'filsdepute', 'batard', 'bÃÂ¢tard', 'abruti', 'debile', 'dÃÂ©bile', 'imbecile', 'imbÃÂ©cile',
  'cretin', 'crÃÂ©tin', 'attarde', 'attardÃÂ©', 'tapette', 'pede', 'pÃÂ©dÃÂ©', 'negre', 'nÃÂ¨gre', 'nigger',
  'chiennasse', 'ferme ta gueule', 'ta gueule', 'va te faire foutre', 'suce ma', 'branleur',
  'ordure', 'dechet humain', 'dÃÂ©chet humain', 'enbesil', 'maldifis', 'kokorat',
].filter(Boolean);

export const LINK_WORDS = ['http://', 'https://', 'www.', 'chat.whatsapp.com', 'wa.me/', 't.me/'];
