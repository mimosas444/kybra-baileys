// Identite, chaine, version et catalogue de commandes partages par Kybra.
export const VERSION = process.env.KYBRA_VERSION || '1.3.0';

export const OWNER_NAME = process.env.OWNER_NAME || 'Kenny';
export const OWNER_PHONE = (process.env.OWNER_PHONE || '50935196415').replace(/\D/g, '');
export const OWNER_PHONES = String(process.env.OWNER_PHONES || OWNER_PHONE)
  .split(',')
  .map((x) => x.replace(/\D/g, ''))
  .filter(Boolean);

export const WEBNOTE_URL = process.env.WEBNOTE_URL || 'https://webnote-gold.vercel.app';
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
  '╭─「 *KYBRA* 」─╮',
  '   _assistant WhatsApp_',
  '╰────────────────╯',
  '',
  '*⚡ CE QUE JE FAIS TOUT SEUL*',
  '› je supprime les insultes, le spam et les liens',
  '› j accueille les nouveaux membres',
  '› je publie un statut chaque jour',
  '',
  '*⌨️ BASE*',
  '• `/menu` — cette liste',
  '• `/qui` — qui je suis',
  '• `/chaine` — ma chaine WhatsApp',
  '',
  '*⏰ RAPPELS*',
  '• `/rappel 20m sortir`',
  '• `/rappel 8h30 appeler maman`',
  '• « rappelle-moi demain a 8h de payer »',
  '• `/rappels` — ma liste',
  '• `/annule 2` — supprimer le n°2',
  '',
  '*📊 SONDAGES & EVENEMENTS*',
  '• `/sondage Question | Choix 1 | Choix 2`',
  '• `/event Reveillon | 24/12 20h | Chez moi`',
  '• `/liste Titre | Choix A ; Choix B`',
  '› je montre un apercu, tu reponds `ok`',
  '',
  '*🖼️ IMAGES*',
  '• `/image un lion en costume`',
  '• « dessine-moi une plage au coucher du soleil »',
  '_Generation gratuite, environ 10 secondes._',
  '',
  '*🧹 NETTOYAGE*',
  '• `/purge mot` — supprime les messages avec ce mot',
  '• `/purge tout` — vide les 50 derniers',
  '• `/supprime` — efface le message cite',
  '',
  '*🛡️ MODERATION* (groupes ou je suis admin)',
  '• `/mod on` / `/mod off`',
  '• `/antilink on` / `/antispam on`',
  '• `/regles ...` — definir les regles',
  '• `/bienvenue texte` — message d accueil',
  '• `/avertir @membre` / `/unwarn @membre`',
  '• `/expulser @membre`',
  '• `/mute 30` / `/unmute`',
  '• `/promouvoir @membre` / `/retrograder @membre`',
  '• `/tagall message` — mentionner tout le monde',
  '• `/resume` — resume des derniers messages',
  '_Reserve au createur du groupe._',
  '',
  '*👥 GROUPE*',
  '• `/groupe Nom du groupe`',
  '• `/lien` — lien d invitation',
  '• `/infos` — infos du groupe',
  '',
  '_Tape `/` seul pour revoir cette liste._',
].join('\n');

export const ANNOUNCE_TEXT = [
  '╭─「 *KYBRA · MISE A JOUR* 」─╮',
  '        *v' + VERSION + '*',
  '╰──────────────────╯',
  '',
  'Salut 👋 nouvelle version, beaucoup plus automatique.',
  '',
  '*🛡️ MODERATION*',
  '› insulte, spam, lien : suppression immediate',
  '› avertissement puis exclusion, sans mention',
  '› `/purge mot` efface tous les messages contenant ce mot',
  '',
  '*📊 VRAIS SONDAGES*',
  '› sondages, listes et evenements natifs',
  '› apercu puis `ok` pour publier',
  '',
  '*🖼️ IMAGES*',
  '› `/image un lion en costume` et je la genere',
  '› gratuit, environ 10 secondes',
  '',
  '*👋 ACCUEIL*',
  '› message de bienvenue aux nouveaux membres',
  '› `/tagall`, `/resume`, `/infos`',
  '',
  '*📣 STATUTS*',
  '› un statut par jour, automatiquement',
  '',
  'Tape `/menu` pour tout voir.',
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
  '- renvoyer des stickers quand on t en envoie ;',
  '- gerer ta chaine WhatsApp et creer des groupes avec lien d invitation.',
  'Si on te demande tes commandes, tu reponds en une phrase puis tu ajoutes le jeton [[MENU]] seul sur la derniere ligne.',
  'Si on te demande une image, tu peux ajouter [[IMG:description precise en anglais]] seul sur la derniere ligne : le systeme genere et envoie l image.',
].join('\n');

export const INSULT_WORDS = [
  'connard', 'connasse', 'salaud', 'salope', 'pute', 'putain', 'putasse', 'enculer', 'enculé',
  'fdp', 'fils de pute', 'filsdepute', 'batard', 'bâtard', 'abruti', 'debile', 'débile', 'imbecile', 'imbécile',
  'cretin', 'crétin', 'attarde', 'attardé', 'tapette', 'pede', 'pédé', 'negre', 'nègre', 'nigger',
  'chiennasse', 'ferme ta gueule', 'ta gueule', 'va te faire foutre', 'suce ma', 'branleur',
  'ordure', 'dechet humain', 'déchet humain', 'enbesil', 'maldifis', 'kokorat',
].filter(Boolean);

export const LINK_WORDS = ['http://', 'https://', 'www.', 'chat.whatsapp.com', 'wa.me/', 't.me/'];
