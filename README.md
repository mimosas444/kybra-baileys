# Kybra sur WhatsApp (appareil lie / Baileys)

Serveur Node qui se connecte a WhatsApp comme un appareil lie (code d'appairage a 8 caracteres), repond aux messages prives avec l'IA, et garde la session dans Supabase pour survivre aux redemarrages.

## Ce qu'il faut
1. Le numero inscrit dans WhatsApp sur le telephone (obligatoire avant tout appairage).
2. Un compte Supabase gratuit (session + historique).
3. Un compte Render gratuit (hebergement).
4. Un pinger gratuit (cron-job.org) pour eviter l'endormissement.

## Etapes
### 1. Supabase
- Creer un projet, puis SQL Editor : coller et executer `schema.sql`.
- Project Settings > API : noter `Project URL` et la cle `service_role` (secrete).

### 2. Render
- New > Web Service, connecter le depot (ou Blueprint avec `render.yaml`).
- Plan Free, runtime Node, build `npm install`, start `npm start`.
- Variables d'environnement : `WA_PHONE` (50946182208), `PAIR_SECRET` (long), `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `GROQ_API_KEY` et/ou `GEMINI_API_KEY`.
- Attendre que le service soit "Live" et que `/health` reponde.

### 3. Appairage
- Ouvrir `https://<ton-app>.onrender.com/pair?secret=<PAIR_SECRET>` : la page renvoie un code du type `ABCD-EFGH`.
- Sur le telephone : WhatsApp > Appareils connectes > Connecter un appareil > Connecter avec un numero de telephone > saisir le code.
- `/health` doit alors afficher `connected: true`.

### 4. Empecher la mise en veille
- cron-job.org : une tache toutes les 10 minutes sur `https://<ton-app>.onrender.com/health`.

## Notes
- 750 heures gratuites par mois chez Render : un seul service, sinon suspension.
- Baileys est non officiel : risque de bannissement du numero, a garder en tete.
- Si la session est perdue (appareil delie depuis le telephone), relancer `/pair`.
