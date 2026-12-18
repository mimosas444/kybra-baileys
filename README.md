# Kybra — assistant WhatsApp (Baileys)

Bot WhatsApp multi-appareils pour le compte +509 4618 2208, heberge sur Render.

## Ce qu'il fait

- Reponses IA en francais / creole / anglais (Groq, bascule Gemini), recherche web.
- Memoire par contact (table `wa_profiles`).
- Fiche contact du createur a la demande (`/contact`, ou question explicite).
- Rappels et messages programmes : « rappelle-moi dans 20 min de … », « rappelle-moi demain a 8h de … », `/rappels`, `/annule 2`.
- Groupes : `/groupe Nom` cree le groupe (sans ajouter personne) et donne le lien, `/lien` renvoie le lien d invitation.
- Moderation (si Kybra est admin) : insulte = message supprime + avertissement, deuxieme fois = exclusion. `/mod on|off`, `/avertir @membre`, `/expulser @membre`, `/insultes`.
- Sondages cliquables : `/sondage Question | Choix 1 | Choix 2`.
- Chaine WhatsApp : `/chaine`, `/pub`, publication hebdomadaire (lundi 9h, Haiti).
- Menu complet : `/menu`.

## Liens

- Sante : `/health` — Diagnostic : `/diag?secret=…`
- Appairage : `/qr?secret=…` ou code a 8 caracteres sur `/code?secret=…`

## Variables d'environnement

`WA_PHONE`, `PAIR_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `OWNER_PHONE`, `OWNER_NAME`, `CHANNEL_URL`, `CHANNEL_JID`.

## Deploiement

Push sur `main` -> Render redeploie. Les rappels en attente sont stockes dans Supabase (`wa_memory`, role `task`) et survivent aux redemarrages.
