# Kybra — assistant WhatsApp (Baileys)

Bot WhatsApp auto-heberge : IA (Gemini/Groq), rappels, moderation de groupe, sondages, evenements, statuts, stickers, chaine.

## Version 1.2.0

- **Rappels en langage naturel** : « rappelle-moi dans 20 min de sortir », « /rappel 8h30 appeler », « /rappel 20m ». Apercu de l heure exacte, liste `/rappels`, suppression `/annule 2`.
- **Sondages et evenements avec validation** : `/sondage Question | A | B` et `/event Nom | 24/12 20h | Lieu | Description` affichent un apercu ; il faut repondre `ok` pour publier.
- **Moderation automatique** : des que Kybra est admin, insulte / lien / spam = message supprime + avertissement, puis exclusion. Aucune mention necessaire. `/mod`, `/antilink`, `/antispam`, `/mute`, `/supprime`, `/avertir`, `/expulser`, `/promouvoir`, `/retrograder`.
- **Commandes reservees au createur du groupe** (ou au proprietaire du bot).
- **Stickers** : tout sticker recu est garde et Kybra en renvoie un.
- **Statuts** : oeuvre d art ou pensee « humaine », publication quotidienne et `/statut`.
- **Annonce de mise a jour** : a chaque nouvelle version, un message de nouveautes part une fois par contact.
- **API web** pour piloter un groupe depuis le site (voir plus bas).

## Variables d environnement

| Variable | Role |
| --- | --- |
| `WA_PHONE` | numero du bot, format international sans + |
| `PAIR_SECRET` | mot de passe des routes privees et de l API web |
| `SUPABASE_URL` / `SUPABASE_SERVICE_KEY` | session, memoire, taches |
| `GROQ_API_KEY` / `GEMINI_API_KEY` | moteurs IA |
| `OWNER_PHONE` / `OWNER_PHONES` | proprietaire(s), commandes sensibles |
| `CHANNEL_URL` / `CHANNEL_JID` | chaine WhatsApp |
| `WEBNOTE_URL` | site affiche dans la fiche contact |
| `KYBRA_VERSION` | version annoncee aux contacts |

## API web (site admin)

`POST /api/admin` avec l en-tete `x-kybra-secret: <PAIR_SECRET>`.

```json
{ "action": "groups" }
{ "action": "config", "group": "chat.whatsapp.com/XXXX", "patch": { "mod": true, "antilink": true, "rules": "..." } }
{ "action": "send", "group": "Nom du groupe", "text": "Message" }
{ "action": "kick", "group": "Nom du groupe", "number": "50937000000" }
{ "action": "mute", "group": "Nom du groupe" }
{ "action": "status", "kind": "art" }
```

Le groupe peut etre designe par son nom ou par son lien d invitation.

## Routes

`/health`, `/diag?secret=`, `/qr`, `/code?secret=`, `/reset?secret=`, `/dbcheck?secret=`.
