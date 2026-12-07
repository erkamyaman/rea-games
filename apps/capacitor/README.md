# rea-games in Capacitor

Wraps the web rebuilds (2048, Dino, Canvas Bird and Blocks) in a [Capacitor](https://capacitorjs.com) app. The game pages are
the ones in `docs/play/`, copied as they are by `scripts/sync-web.mjs`; there is no game code here, so
`node bin/rea-games.mjs verify all --port web` covers what the app plays. `src/index.html` is the start page that lists the games.

Only Android was built and tried (see `docs/STATUS.md`). The iOS project is not in the repository: on a Mac, run
`npm install @capacitor/ios` in this folder, then `npx cap add ios`, `npm run sync` and `npx cap run ios`.

## Run it on Android

Needs Node 24 (Capacitor 9), a JDK 21 and the Android SDK (Android Studio brings both), and an emulator or a phone with USB debugging.

```
node scripts/bundle.mjs            # in the repository root, if a web port changed
cd apps/capacitor
npm install
npm run sync                       # copies docs/play into www/ and runs cap sync
npx cap run android
```

`npm run android` does the sync and the run in one go. `www/` is generated and not committed. Back goes from a game to the
start page and leaves the app from the start page (`MainActivity.java`). The app icon and splash screen are Capacitor's
defaults.
