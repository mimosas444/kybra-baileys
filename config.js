// Identite, chaine, version et catalogue de commandes partages par Kybra.
export const VERSION = process.env.KYBRA_VERSION || '1.2.0';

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
export const TZ_OFFSET_H = 5; // Haiti = UTC-5 toute l'annee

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
  '*⌨️ BASE*',
  '• `/menu` — cette liste',
  '• `/qui` — qui je suis',
  '• `/chaine` — ma chaine WhatsApp',
  '',
  '*⏰ RAPPELS*',
  '• `/rappel 20m sortir` — dans 20 minutes',
  '• `/rappel 8h30 appeler maman` — ce matin ou demain',
  '• « rappelle-moi demain a 8h de payer la facture »',
  '• `/rappels` — ma liste en attente',
  '• `/annule 2` — supprimer le rappel n°2',
  '',
  '*📊 SONDAGES & EVENEMENTS*',
  '• `/sondage Question | Choix 1 | Choix 2`',
  '• `/event Reveillon | 24/12 20h | Chez moi | Tenue chic`',
  '_Je montre toujours un apercu avant de publier._',
  '',
  '*🛡️ MODERATION* (groupes ou je suis admin)',
  '• `/mod on` / `/mod off` — moderation auto',
  '• `/antilink on` / `/antispam on`',
  '• `/regles ...` — definir les regles',
  '• `/avertir @membre` — 1 avertissement',
  '• `/expulser @membre` — exclusion',
  '• `/mute 30` / `/unmute` — fermer / rouvrir le groupe',
  '• `/supprime` — effacer le message cite',
  '• `/promouvoir @membre` / `/retrograder @membre`',
  '_Reserve au createur du groupe._',
  '',
  '*👥 GROUPE*',
  '• `/groupe Nom du groupe` — je cree et je te donne le lien',
  '• `/lien` — lien d invitation',
  '',
  '*✨ AUTRES*',
  '• `/statut` — publier un statut (art ou humain)',
  '• `/stats` — mes compteurs',
  '',
  '_Tape `/` seul pour revoir cette liste._',
  '_Sinon parle-moi normalement, je comprends le francais et le creole._',
].join('\n');

export const ANNOUNCE_TEXT = [
  '╭─「 *KYBRA · MISE A JOUR* 」─╮',
  '        *v' + VERSION + '*',
  '╰──────────────────╯',
  '',
  'Salut 👋 nouvelle version en ligne. Ce qui change :',
  '',
  '*🛡️ MODERATION*',
  '› agit toute seule, sans mention ni mot cle',
  '› supprime, avertit, exclut, ferme le groupe',
  '› commandes reservees au createur du groupe',
  '',
  '*⏰ RAPPELS*',
  '› compris en langage naturel : « dans 20 min », « demain 8h »',
  '› confirmation avec l heure exacte',
  '',
  '*📊 SONDAGES & EVENEMENTS*',
  '› apercu avant publication, tu valides d un « ok »',
  '',
  '*🎨 STICKERS*',
  '› renvoie un sticker quand on lui en envoie',
  '',
  '*✨ STYLE*',
  '› plus chill, plus court, plus humain',
  '',
  'Tape `/menu` pour la liste complete.',
].join('\n');

export const CAPABILITIES = [
  'Ce que tu sais faire, et que tu peux annoncer quand on te le demande :',
  '- repondre a tout, en francais, creole ou anglais, avec recherche web quand il faut verifier un fait recent ;',
  '- poser des rappels en langage naturel (« rappelle-moi dans 20 min de sortir »), les lister et les annuler ;',
  '- creer un groupe sur demande avec /groupe Nom, sans jamais ajouter personne d office, puis donner le lien d invitation ;',
  '- moderer un groupe ou on t a nommee admin : insultes et spam supprimes automatiquement, avertissement puis exclusion, sans avoir besoin d etre mentionnee ;',
  '- envoyer de vrais sondages cliquables (/sondage) et des evenements (/event), toujours avec un apercu valide avant publication ;',
  '- publier des statuts (oeuvres d art ou pensees sur les humains) ;',
  '- renvoyer des stickers quand on t en envoie ;',
  '- gerer ta chaine WhatsApp (lien, publication hebdomadaire) ;',
  '- envoyer des messages vocaux, des images et des fiches contact.',
  'Si on te demande tes commandes ou ce que tu sais faire, tu reponds en une phrase puis tu ajoutes le jeton [[MENU]] seul sur la derniere ligne : le systeme envoie la liste complete.',
].join('\n');

export const INSULT_WORDS = [
  'connard', 'connasse', 'salaud', 'salope', 'pute', 'putain', 'putasse', 'enculer', 'enculé',
  'fdp', 'fils de pute', 'filsdepute', 'batard', 'bâtard', 'abruti', 'debile', 'débile', 'imbecile', 'imbécile',
  'cretin', 'crétin', 'attarde', 'attardé', 'tapette', 'pede', 'pédé', 'negre', 'nègre', 'nigger',
  'chiennasse', 'ferme ta gueule', 'ta gueule', 'va te faire foutre', 'suce ma', 'branleur',
  'ordure', 'dechet humain', 'déchet humain', 'enbesil', 'maldifis', 'kokorat',
].filter(Boolean);

export const LINK_WORDS = ['http://', 'https://', 'www.', 'chat.whatsapp.com', 'wa.me/', 't.me/'];
