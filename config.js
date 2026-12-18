// Identite, chaine et catalogue de commandes partages par Kybra.
export const OWNER_NAME = process.env.OWNER_NAME || 'Kenny';
export const OWNER_PHONE = (process.env.OWNER_PHONE || '50935196415').replace(/\D/g, '');
export const CHANNEL_URL = process.env.CHANNEL_URL || 'https://whatsapp.com/channel/0029VbEqmgRKmCPPk7HNz332';
export const CHANNEL_JID = process.env.CHANNEL_JID || '0029VbEqmgRKmCPPk7HNz332@newsletter';
export const TZ_OFFSET_H = 5; // Haiti = UTC-5 toute l'annee

export const MENU_TEXT = [
  '🤖 *Kybra — mes commandes*',
  '',
  '*Base*',
  '• /menu — cette liste',
  '• /contact — la fiche de ' + OWNER_NAME,
  '• /chaine — ma chaine WhatsApp',
  '• /qui — qui je suis',
  '',
  '*Rappels*',
  '• « rappelle-moi dans 20 min de sortir »',
  '• « rappelle-moi demain a 8h d appeler »',
  '• /rappels — mes rappels en attente',
  '• /annule 2 — annuler le rappel numero 2',
  '',
  '*Groupes* (je dois etre admin)',
  '• /mod on | /mod off — moderation des insultes',
  '• /avertir @membre — avertissement',
  '• /expulser @membre — expulsion',
  '• /insultes — mots surveilles',
  '• /groupe Nom — je cree le groupe et je te donne le lien, sans ajouter personne',
  '• /lien — lien d invitation du groupe',
  '',
  '*Divers*',
  '• /sondage Question | Choix 1 | Choix 2 — vrai sondage cliquable',
  '• /pub — lien de ma chaine',
  '',
  'Et en dehors des commandes, parle-moi normalement : je comprends le francais et le creole.',
].join('\n');

export const CAPABILITIES = [
  'Ce que tu sais faire, et que tu peux annoncer quand on te le demande :',
  '- repondre a tout, en francais, creole ou anglais, avec recherche web quand il faut verifier un fait recent ;',
  '- envoyer la fiche contact de ton createur (/' + 'contact) ;',
  '- poser des rappels et des messages programmes (« rappelle-moi dans 20 min de ... », « rappelle-moi demain a 8h de ... »), les lister et les annuler ;',
  '- creer un groupe sur demande avec /groupe Nom, sans jamais ajouter personne d office, puis donner le lien d invitation ;',
  '- moderer un groupe ou on t a nommee admin : insultes supprimees, avertissement puis expulsion, /mod on et /mod off, /avertir, /expulser, /insultes ;',
  '- envoyer de vrais sondages cliquables avec /sondage ;',
  '- gerer ta chaine WhatsApp (lien, publication hebdomadaire) ;',
  '- envoyer des messages vocaux, des images, des stickers et des fiches contact.',
  'Si on te demande tes commandes ou ce que tu sais faire, tu reponds en une phrase puis tu ajoutes le jeton [[MENU]] seul sur la derniere ligne : le systeme envoie la liste complete.',
].join('\n');

export const INSULT_WORDS = [
  'connard', 'connasse', 'salaud', 'salope', 'pute', 'putain', 'putasse', 'enculer',
  'fdp', 'fils de pute', 'filsdepute', 'batard', 'abruti', 'debile', 'imbecile',
  'cretin', 'attarde', 'tapette', 'pede', 'negre', 'nigger', 'chiennasse',
  'ferme ta gueule', 'ta gueule', 'va te faire foutre', 'suce ma', 'branleur',
  'ordure', 'dechet humain', 'enbesil', 'zandolit', 'maldifis', 'kokorat',
];
