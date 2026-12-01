# DÉKORA COSMÉTIQUES — Front Office + Back Office

Marketplace DÉKORA : boutique publique + cockpit administrateur, branchés sur **Firebase** (Hosting, Firestore, Authentication, Storage en option).

**Mise en service : voir [`docs/GUIDE_FIREBASE.md`](docs/GUIDE_FIREBASE.md).**
Tant que `js/firebase-config.js` n'est pas rempli, le site fonctionne en mode local (comportement du prototype).

## Structure

```text
├── index.html                  # Boutique
├── admin/login.html            # Connexion (Firebase Authentication)
├── admin/index.html            # Cockpit administrateur
├── assets/                     # Images WebP (extraites du HTML)
├── data/seed-catalog.json      # Catalogue de départ publié à la 1re connexion admin
├── js/firebase-config.js       # ← à remplir (configuration du projet Firebase)
├── js/dekora-boot.js           # Démarrage différé des scripts de page
├── js/dekora-cloud.js          # Noyau Firebase commun
├── js/dekora-cloud-front.js    # Boutique : catalogue, commandes, suivi, formulaires
├── js/dekora-cloud-admin.js    # Cockpit : accès, données, temps réel, stock, photos
├── js/vendor/                  # SDK Firebase 13.4.0 auto-hébergé
├── firebase.json / .firebaserc # Hébergement + en-têtes de sécurité/cache
├── firestore.rules             # Règles de sécurité Firestore
├── storage.rules               # Règles Storage (photos produits)
└── docs/GUIDE_FIREBASE.md      # Guide pas à pas
```

## Historique

### Fonctions CMS V13

- Ajout / modification / suppression définitive des produits.
- Publication / brouillon des produits.
- Modification des prix, promotions, stock, SKU, catégorie et image produit.
- Création / modification / suppression des catégories.
- Création / modification / publication / suppression des articles et conseils.
- Changement de l'image Hero par URL ou import local.
- Changement de la couleur de la topbarre et de la couleur de son texte.
- Gestion des textes du Hero, navigation, blocs de confiance, catégories, routine, suivi, conseils, contact, newsletter et footer.
- Les changements CMS sont écrits dans `localStorage` et reflétés sur le Front Office dans le même navigateur/origine.
- Responsive desktop / tablette / mobile.

### Important (prototype)

Cette version reste un prototype HTML : les données CMS sont stockées dans le navigateur (`localStorage`). Pour que les modifications de l'administrateur soient réellement partagées entre tous les visiteurs et appareils, l'étape suivante est le branchement Firebase (Firestore + Storage + Auth).

### GitHub Pages (prototype)

La publication doit utiliser la branche `main` et le dossier `/(root)`.

Front Office : `https://ebbl237.github.io/Dekoracosmetique/`

Administration : `https://ebbl237.github.io/Dekoracosmetique/admin/login.html`


### V15.1 — CMS publication workflow consolidé
- Brouillon séparé de la version publiée
- Correction de la collecte CMS : les champs réels du formulaire sont utilisés, sans dépendance aux anciens identifiants V14
- Import logo et Hero fonctionnel dans le brouillon
- Prévisualisation de la boutique dans une iframe avant publication
- Validation explicite « Valider & publier »
- Confirmation visuelle après publication
- Gestion du logo, Hero, topbar, couleurs, navigation, visibilité et contenus
- Correction du détail des lignes de commande : affichage depuis `unitPrice`
- CA / finance excluent les commandes annulées ou remboursées
- Édition des promotions existantes ajoutée
- Diagnostic local des briques catalogue, favoris, panier, commandes, suivi, CMS, articles, promotions et catégories
- Aperçu d'une fiche produit avant enregistrement
- La version V15 reste un prototype local : localStorage/sessionStorage seront remplacés par Firebase pour la synchronisation multi-appareils.

### V19 — Branchement Firebase (29/11/2026)
- Firestore : catalogue et catégories partagés, commandes, suivi public par référence, messages, newsletter, routines.
- Authentication : connexion admin réelle, liste `admins/{uid}`, cockpit verrouillé tant que l'accès n'est pas vérifié.
- Temps réel : nouvelles commandes et messages dans le cockpit, prix/catalogue mis à jour dans la boutique sans recharger.
- Stock décrémenté une seule fois par commande (transaction).
- Photos produits (Storage, plan Blaze) ou adresse d'image ; description produit éditable.
- Images extraites du HTML et converties en WebP : index.html 25 Mo → 0,2 Mo.
- Corrections : 6 scripts admin inexistants retirés, chemins logo/hero cassés, images de catégories en 404, fonction `esc` manquante (routine/compte), incompatibilité des formats produits/catégories entre boutique et admin, lignes de commande sans nom ni prix dans l'admin, statut « Nouvelle » absent de l'admin.
