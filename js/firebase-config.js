/*
 * DÉKORA — Configuration Firebase
 * ------------------------------------------------------------------
 * À REMPLIR UNE SEULE FOIS après la création du projet Firebase :
 * Console Firebase > Paramètres du projet > Vos applications > Application Web > "Configuration".
 * Copier les valeurs de l'objet firebaseConfig ci-dessous.
 *
 * Ces valeurs ne sont PAS secrètes : elles identifient le projet.
 * La sécurité repose sur firestore.rules / storage.rules et sur l'authentification admin.
 *
 * Tant que apiKey commence par "REMPLACER", le site fonctionne en mode local (prototype),
 * exactement comme sur GitHub Pages.
 */
export default {
  firebase: {
    apiKey: "AIzaSyBpOsAZBa3dj7ji48wTnwGZ3n5mRaJIWoA",
    authDomain: "dekora-cosmetique.firebaseapp.com",
    projectId: "dekora-cosmetique",
    storageBucket: "dekora-cosmetique.firebasestorage.app",
    messagingSenderId: "736056666523",
    appId: "1:736056666523:web:7769e2e8a04538aded993e",
    measurementId: "G-9KEJNJJB51"
  },

  // Passer à true uniquement si le projet est sur le plan Blaze et que Storage est activé
  // (téléversement des photos produits depuis l'admin). Sinon : champ « URL de l'image ».
  storageEnabled: false,

  // Développement local avec les émulateurs Firebase (firebase emulators:start)
  useEmulators: false
};
