# DÉKORA — Mise en service Firebase (V1)

Durée : 30 à 45 minutes. À faire une seule fois.

## Ce qui change

| Élément | Avant (GitHub Pages) | Après (Firebase) |
|---|---|---|
| Catalogue, catégories | Dans chaque navigateur | Firestore, identique pour tous les visiteurs |
| Commandes | Restaient sur le téléphone du client | Arrivent en temps réel dans le cockpit |
| Suivi de commande | Uniquement sur l'appareil qui a commandé | Depuis n'importe quel appareil, avec la référence |
| Messages, newsletter, routines | Perdus | Enregistrés (messages lisibles dans le cockpit) |
| Accès admin | Mot de passe vérifié dans la page, cockpit accessible sans connexion | Firebase Authentication + liste des administrateurs + règles de sécurité |
| Stock | Jamais mis à jour côté admin | Décrémenté une seule fois par commande |
| Poids de la page d'accueil | 25 Mo (images intégrées) | ~0,2 Mo + images WebP (1,9 Mo au total) |

Panier, favoris et compte client restent dans le navigateur du client (V1).

## 1. Créer le projet

1. https://console.firebase.google.com → **Créer un projet** → nom : `dekora-cosmetique` (Google Analytics : facultatif).
2. **Paramètres du projet** (roue dentée) → **Vos applications** → icône **Web `</>`** → surnom `dekora-web` → ne pas cocher Hosting à ce stade → **Enregistrer**.
3. Copier les 6 valeurs de `firebaseConfig` dans **`js/firebase-config.js`** (remplacer les `REMPLACER…`).
4. Dans **`.firebaserc`**, remplacer `REMPLACER_PAR_ID_DU_PROJET` par l'ID du projet (ex. `dekora-cosmetique`, visible dans Paramètres du projet).

## 2. Authentication (accès admin)

1. **Build → Authentication → Commencer** → onglet **Sign-in method** → **Adresse e-mail/Mot de passe** → Activer.
2. Onglet **Users** → **Ajouter un utilisateur** → e-mail de l'administrateur + **nouveau** mot de passe robuste (12 caractères minimum).
   ⚠️ Ne réutilisez pas le mot de passe du prototype : son empreinte était publique sur GitHub.
3. Copier l'**UID** de l'utilisateur créé (colonne « UID utilisateur »).

## 3. Firestore

1. **Build → Firestore Database → Créer une base de données** → mode **production**.
2. Emplacement : `eur3 (Europe)` ou `europe-west1`. Ce choix est définitif.
3. **Déclarer l'administrateur** : onglet Données → **Commencer une collection** → ID : `admins` → ID du document : **coller l'UID** → champ `role` (string) = `owner` → Enregistrer.
   Pour ajouter un autre administrateur plus tard : créer son compte (étape 2) puis un document `admins/{son UID}`.

## 4. Déployer

Sur un ordinateur avec Node.js (version LTS) :

```bash
npm install -g firebase-tools
firebase login
cd dossier-du-site            # le dossier qui contient firebase.json
firebase deploy --only firestore:rules,hosting
```

L'adresse du site s'affiche à la fin : `https://<id-projet>.web.app`.

## 5. Première connexion

1. Ouvrir `https://<id-projet>.web.app/admin/login.html` → se connecter.
2. À la première connexion, le catalogue de départ (18 produits, 8 catégories) est publié automatiquement dans Firestore. Un message « Catalogue initial publié » s'affiche.
3. Modifier un prix dans **Produits** → ouvrir la boutique sur un autre téléphone → le nouveau prix apparaît.

## 6. Photos produits (facultatif — plan Blaze)

Le téléversement de photos utilise Cloud Storage, qui exige le plan **Blaze** (paiement à l'usage, avec un quota gratuit). Sans Blaze, l'admin propose un champ « adresse de l'image ».

Pour l'activer :
1. Passer le projet en Blaze et **définir une alerte de budget** (ex. 5 000 FCFA/mois).
2. **Build → Storage → Commencer**.
3. Dans `js/firebase-config.js` : `storageEnabled: true`.
4. `firebase deploy --only storage,hosting` (la CLI demande d'autoriser Storage à lire Firestore pour vérifier les admins : répondre **oui**).

## 7. Nom de domaine

**Hosting → Ajouter un domaine personnalisé** → suivre les enregistrements DNS indiqués (SSL automatique).
Ajouter aussi ce domaine dans **Authentication → Paramètres → Domaines autorisés**.

## 8. GitHub Pages

Une fois `js/firebase-config.js` rempli et poussé sur GitHub, la version GitHub Pages lit le même catalogue et envoie les commandes au même Firestore. Recommandation : n'annoncer qu'une seule adresse (celle de Firebase) et désactiver GitHub Pages (Settings → Pages) pour éviter deux boutiques en parallèle.

## Recette (à faire après déploiement)

- [ ] Admin non connecté → `/admin/index.html` renvoie vers la connexion
- [ ] Compte sans document `admins/` → accès refusé
- [ ] Modifier un prix → visible sur un autre téléphone
- [ ] Passer un produit en « Brouillon » → disparaît de la boutique
- [ ] Commande test → apparaît dans le cockpit en quelques secondes, stock diminué
- [ ] Changer le statut → visible dans « Suivi commande » depuis un autre appareil
- [ ] Formulaire de contact → message dans le cockpit
- [ ] Supprimer la commande test et le message test dans la console Firestore

## Limites connues de la V1 (à traiter ensuite)

1. **Montants calculés par le navigateur** : un client malveillant peut modifier le total envoyé. Vérifier le total avant de confirmer une commande. Correction définitive : Cloud Function de validation (plan Blaze).
2. **Anti-spam** : activer **App Check** (reCAPTCHA) avant une campagne publicitaire, pour limiter les fausses commandes.
3. **Stock** : décrémenté quand le cockpit est ouvert (traitement automatique à l'ouverture). Une commande annulée ne remet pas le stock : corriger à la main.
4. **Comptes clients** : restent locaux (un client qui change de téléphone ne retrouve pas son historique, mais peut suivre ses commandes avec la référence).
5. **Contenus, articles, promotions** : l'éditeur CMS décrit dans le README V15.1 n'est pas dans la version de l'admin publiée sur GitHub. La boutique sait déjà lire `site/content`, `site/tips`, `site/promos` : il restera à ajouter les écrans d'édition.
6. **Notifications** : pas d'e-mail/WhatsApp automatique à la commande (Cloud Function + service d'envoi, V2).

## Structure des données

| Collection / document | Contenu | Lecture | Écriture |
|---|---|---|---|
| `catalog/products` | `{items: [produits]}` | publique | admin |
| `catalog/categories` | `{items: [{name, slug, state}]}` | publique | admin |
| `site/{content…}` | `{value: …}` | publique | admin |
| `orders/{ref}` | commande complète (client, adresse, lignes) | admin | création publique contrôlée, mise à jour admin |
| `tracking/{ref}` | `{ref, status}` sans donnée personnelle | par référence exacte | création avec la commande, puis admin |
| `messages`, `newsletter`, `routines` | formulaires | admin | création publique contrôlée |
| `admins/{uid}` | liste des administrateurs | l'admin lui-même | console uniquement |
