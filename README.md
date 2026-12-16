# WinnerStore

Boutique de recharges gaming (Robux, PUBG UC, CoD CP, ...) payée par Mobile Money (MTN MoMo / Airtel Money). Node.js 22.13+, SQLite intégré, aucune base externe.

## Lancer en local
```
npm install
npm run dev      # démo : produits, offres et code BIENVENUE10 ; le mot de passe propriétaire s'affiche dans la console
npm test         # test de bout en bout (111 vérifications)
```
Boutique : http://localhost:3000 — Tableau de bord : http://localhost:3000/admin

## Mettre en ligne sur Render
1. Dépose le projet sur GitHub (sans `.env`, `node_modules` ni `data/`).
2. Render > New > Web Service. Build : `npm install`. Start : `npm start`. Node 22+.
3. **Ajoute un disque persistant** (ex. monté sur `/var/data`) et mets `DATA_DIR=/var/data`. Sans disque, la base est effacée à chaque redéploiement (le plan gratuit n'en propose pas).
4. Renseigne les variables de `.env.example` dans l'onglet Environment.
5. Premier démarrage : le compte propriétaire est créé avec `OWNER_EMAIL` / `OWNER_PASSWORD`. Connecte-toi sur `/admin`.

## E-mails automatiques
Sans SMTP, les e-mails sont seulement écrits dans les logs. Avec Gmail : active la validation en 2 étapes, crée un « mot de passe d'application » et mets-le dans `SMTP_PASS`. Gmail limite l'envoi (~500 e-mails/jour) : pour de grosses campagnes, passe plus tard sur un service dédié (Brevo, Resend...).
Envoyés automatiquement : bienvenue, commande créée, paiement reçu, livraison, changement de statut, mot de passe oublié, réponse du support. Les promotions ne partent qu'aux clients qui ont accepté, avec lien de désabonnement.

## Paiement
- **Manuel (par défaut)** : le client envoie l'argent à tes numéros avec la référence de commande ; tu vérifies dans ton appli MoMo/Airtel (jamais sur capture d'écran) puis tu cliques « Confirmer le paiement reçu ».
- **PawaPay (automatique)** : crée un compte marchand, mets `PAWAPAY_TOKEN`, déclare l'URL de callback `https://TON-SITE/api/pay/pawapay/callback`. Teste d'abord en sandbox, puis passe `PAWAPAY_API=https://api.pawapay.io`. Le site relit toujours le statut chez PawaPay et ne croit jamais le callback seul.

## Utilisation quotidienne
1. Catalogue : renseigne le **coût fournisseur en EUR** (Instant Gaming) ; le prix client = coût × 655,957 × 1,20, arrondi (réglable). Publie le produit. Vérifie le coût régulièrement.
2. Commande payée → tu reçois un e-mail → tu achètes chez le fournisseur → tu colles le code (ou la confirmation de recharge) → « Marquer comme livrée » : le client est prévenu par e-mail et le site, et **seulement alors** voit ton WhatsApp.
3. Équipe : crée des assistants support (chat uniquement) ou des admins avec permissions choisies. Seul le propriétaire gère l'équipe, les réglages et les sauvegardes.
4. **Sauvegarde / restauration** (Réglages) : « Télécharger la sauvegarde complète » donne un fichier `.wsb` (base + images). Fais-le avant chaque redéploiement. Pour tout remettre : Réglages > Restaurer, choisis le `.wsb`, saisis ton mot de passe ; le site redémarre seul et retrouve les données. Sur Render gratuit (sans disque), c'est ton filet de sécurité, mais n'oublie pas qu'entre deux sauvegardes les nouvelles commandes peuvent être perdues : prends un disque dès que tu vends vraiment.
   Une copie automatique quotidienne (7 conservées) est aussi faite sur le serveur.

## Limites connues / à décider
- **Portefeuille WinnerStore non implémenté** (règles non définies dans le cahier des charges).
- Les 13 produits de départ sont des **brouillons à coût 0** : prix, références, région et disponibilité sont à vérifier. Vérifie auprès d'Instant Gaming que la revente est autorisée.
- Textes légaux (CGV, remboursement, confidentialité) : brouillons à faire relire.
- Pas de vérification d'e-mail à l'inscription ; pas de quota d'images par utilisateur.
- Ne communique jamais le numéro, la date d'expiration ni le CVV de ta carte à qui que ce soit, ni dans le site.
