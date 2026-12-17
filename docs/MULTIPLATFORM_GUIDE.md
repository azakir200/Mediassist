# Guide Multiplateforme — MediAssist AI (Windows 10/11, Android & Cloud SQL)

## 1. Architecture unifiée et synchronisation
- **Backend unique** : Express + TypeScript (`server.ts`) connecté à une base **Cloud SQL PostgreSQL** unique via Drizzle ORM (`src/db/schema.ts`).
- **Synchronisation temps réel** : flux Server-Sent Events (`/api/events/stream`) cloisonné par cabinet et médecin. Toute création ou modification (patient, rendez-vous, ordonnance, consultation) sur Windows apparaît automatiquement sur Android et inversement.
- **Sécurité multiplateforme** :
  - Aucune clé API (`GEMINI_API_KEY`, secrets OAuth, clés de chiffrement) n’est embarquée dans le client Web, Windows ou Android.
  - Les notes médicales privées et la messagerie sont chiffrées en AES-256-GCM côté serveur.
  - Le bouton **Déconnecter tous mes appareils** (`POST /api/auth/revoke-all-sessions`) révoque immédiatement les sessions sur Windows, Android et navigateur.

---

## 2. Installation immédiate sans compilation (PWA Desktop & Mobile)
MediAssist AI intègre un manifeste Web App (`vite-plugin-pwa`) avec icônes PNG conformes et exclusion stricte du cache hors-ligne pour les routes `/api/*` :
- **Windows 10 / 11 (Edge ou Chrome)** : ouvrez l’application puis cliquez sur **Installer l’app** dans la barre supérieure (crée un raccourci bureau, une icône barre des tâches et une fenêtre autonome redimensionnable/plein écran).
- **Android (Chrome)** : ouvrez l’application puis touchez **Installer l’application** dans le menu ou la barre supérieure.

---

## 3. Générer l’installateur natif Windows 10 / 11 (`.exe` et `.msi`) avec Tauri 2
Prérequis sur un poste **Windows 10/11** (ou runner CI Windows) : Node.js 22+, Rust (`rustup`), Visual Studio C++ Build Tools, WebView2.

```bash
npm install
npm install -D @tauri-apps/cli
# Pointez l'URL API/backend vers votre serveur cloud déployé avant le build desktop si nécessaire
npx tauri build
```

Fichiers générés dans `src-tauri/target/release/bundle/` :
- `nsis/MediAssist AI_1.0.0_x64-setup.exe` (installateur `.exe` avec raccourci bureau et menu Démarrer)
- `msi/MediAssist AI_1.0.0_x64_fr-FR.msi` (paquet MSI d’entreprise)

### Mises à jour automatiques Windows
Configurez le plugin `tauri-plugin-updater` dans `src-tauri/tauri.conf.json` avec votre URL de manifeste `latest.json` signée et publiez chaque nouvelle version sur votre hébergement HTTPS ou GitHub Releases.

---

## 4. Générer l’application Android (`.apk` et `.aab` Google Play) avec Capacitor
Prérequis sur votre poste avec **Android Studio** (JDK 17+, Android SDK 34+) :

```bash
npm install
npm install @capacitor/cli @capacitor/android
npm run build
npx cap add android
APP_URL="https://ais-pre-4p7sylmdpz6dkmpug52npr-459142253343.europe-west3.run.app" npx cap sync android
npx cap open android
```

Dans Android Studio :
- **APK installable** : `Build → Build Bundle(s) / APK(s) → Build APK(s)` → génère `android/app/build/outputs/apk/release/app-release.apk`.
- **Android App Bundle (Google Play)** : `Build → Generate Signed Bundle / APK → Android App Bundle` → génère `app-release.aab` signé avec votre keystore de publication.
- **OAuth Google / Microsoft sur Android** : ajoutez votre SHA-1 / SHA-256 Android dans Firebase Authentication et enregistrez les URI de redirection de l’application dans Microsoft Entra ID.

---

## 5. Configuration base de données & déploiement serveur
- Base PostgreSQL configurée dans `src/db/schema.ts` et `src/db/drizzle.config.ts` via les variables `SQL_*`.
- Mise à jour de schéma : `npx drizzle-kit push --config=src/db/drizzle.config.ts --force`.
- Démarrage production : `npm run build && npm start` (port `3000`).
