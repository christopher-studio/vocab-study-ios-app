import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // DRAFT (2026-12-27, prep lane): appId and appName are pending the
  // owner's decision — see ../DECISIONS.md items 1 and 4. The build is
  // run under this draft premise until they are settled.
  appId: 'io.github.christopherstudio.vocabstudy',
  appName: 'VOCAB＋集中学習',
  webDir: 'www',
  // Bundled-assets app: no server.url. The WebView serves the snapshot in
  // www/ from inside the app package, so the app works fully offline
  // (same pattern as the MEDICINE app).
  ios: {
    backgroundColor: '#F5F1E8',
    contentInset: 'never',
    preferredContentMode: 'mobile',
    limitsNavigationsToAppBoundDomains: false,
  },
  server: {
    androidScheme: 'https',
  },
  plugins: {
    SplashScreen: {
      // The bundled www/native-shell.js hides the splash once the first
      // page has loaded (same pattern as the MEDICINE app).
      launchAutoHide: false,
    },
  },
};

export default config;
