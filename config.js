// Identite, chaine, version et catalogue de commandes partages par Kybra.
export const VERSION = process.env.KYBRA_VERSION || '1.3.1';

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
  'â­âã *KYBRA* ãââ®',
  '   _assistant WhatsApp_',
  'â°âââââââââââââââââ¯',
  '',
  '*â¡ CE QUE JE FAIS TOUT SEUL*',
  'âº je supprime les insultes, le spam et les liens',
  'âº j accueille les nouveaux membres',
  'âº je publie un statut chaque jour',
  '',
  '*â¨ï¸ BASE*',
  'â¢ `/menu` â cette liste',
  'â¢ `/qui` â qui je suis',
  'â¢ `/chaine` â ma chaine WhatsApp',
  '',
  '*â° RAPPELS*',
  'â¢ `/rappel 20m sortir`',
  'â¢ `/rappel 8h30 appeler maman`',
  'â¢ Â« rappelle-moi demain a 8h de payer Â»',
  'â¢ `/rappels` â ma liste',
  'â¢ `/annule 2` â supprimer le nÂ°2',
  '',
  '*ð SONDAGES & EVENEMENTS*',
  'â¢ `/sondage Question | Choix 1 | Choix 2`',
  'â¢ `/event Reveillon | 24/12 20h | Chez moi`',
  'â¢ `/liste Titre | Choix A ; Choix B`',
  'âº je montre un apercu, tu reponds `ok`',
  '',
  '*ð¼ï¸ IMAGES*',
  'â¢ `/image un lion en costume`',
  'â¢ Â« dessine-moi une plage au coucher du soleil Â»',
  '_Generation gratuite, environ 10 secondes._',
  '',
  '*ð§¹ NETTOYAGE*',
  'â¢ `/purge mot` â supprime les messages avec ce mot',
  'â¢ `/purge tout` â vide les 50 derniers',
  'â¢ `/supprime` â efface le message cite',
  '',
  '*ð¡ï¸ MODERATION* (groupes ou je suis admin)',
  'â¢ `/mod on` / `/mod off`',
  'â¢ `/antilink on` / `/antispam on`',
  'â¢ `/regles ...` â definir les regles',
  'â¢ `/bienvenue texte` â message d accueil',
  'â¢ `/avertir @membre` / `/unwarn @membre`',
  'â¢ `/expulser @membre`',
  'â¢ `/mute 30` / `/unmute`',
  'â¢ `/promouvoir @membre` / `/retrograder @membre`',
  'â¢ `/tagall message` â mentionner tout le monde',
  'â¢ `/resume` â resume des derniers messages',
  '_Reserve au createur du groupe._',
  '',
  '*ð¥ GROUPE*',
  'â¢ `/groupe Nom du groupe`',
  'â¢ `/lien` â lien d invitation',
  'â¢ `/infos` â infos du groupe',
  '',
  '_Tape `/` seul pour revoir cette liste._',
].join('\n');

export const ANNOUNCE_TEXT = [
  'â­âã *KYBRA Â· MISE A JOUR* ãââ®',
  '        *v' + VERSION + '*',
  'â°âââââââââââââââââââ¯',
  '',
  'Salut ð nouvelle version, beaucoup plus automatique.',
  '',
  '*ð¡ï¸ MODERATION*',
  'âº insulte, spam, lien : suppression immediate',
  'âº avertissement puis exclusion, sans mention',
  'âº `/purge mot` efface tous les messages contenant ce mot',
  '',
  '*ð VRAIS SONDAGES*',
  'âº sondages, listes et evenements natifs',
  'âº apercu puis `ok` pour publier',
  '',
  '*ð¼ï¸ IMAGES*',
  'âº `/image un lion en costume` et je la genere',
  'âº gratuit, environ 10 secondes',
  '',
  '*ð ACCUEIL*',
  'âº message de bienvenue aux nouveaux membres',
  'âº `/tagall`, `/resume`, `/infos`',
  '',
  '*ð£ STATUTS*',
  'âº un statut par jour, automatiquement',
  '',
  'Tape `/menu` pour tout voir.',
].join('\n');

export const CAPABILITIES = [
  'Ce que tu sais faire, et que tu peux annoncer quand on te le demande :',
  '- repondre a tout, en francais, creole ou anglais, avec recherche web quand il faut verifier un fait recent ;',
  '- generer des images gratuitement (/image ou Â« dessine-moi... Â») ;',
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
  'connard', 'connasse', 'salaud', 'salope', 'pute', 'putain', 'putasse', 'enculer', 'enculÃ©',
  'fdp', 'fils de pute', 'filsdepute', 'batard', 'bÃ¢tard', 'abruti', 'debile', 'dÃ©bile', 'imbecile', 'imbÃ©cile',
  'cretin', 'crÃ©tin', 'attarde', 'attardÃ©', 'tapette', 'pede', 'pÃ©dÃ©', 'negre', 'nÃ¨gre', 'nigger',
  'chiennasse', 'ferme ta gueule', 'ta gueule', 'va te faire foutre', 'suce ma', 'branleur',
  'ordure', 'dechet humain', 'dÃ©chet humain', 'enbesil', 'maldifis', 'kokorat',
].filter(Boolean);

export const LINK_WORDS = ['http://', 'https://', 'www.', 'chat.whatsapp.com', 'wa.me/', 't.me/'];
