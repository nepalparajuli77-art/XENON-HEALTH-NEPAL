export interface FirebaseClientConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId?: string;
  storageBucket: string;
  messagingSenderId: string;
  measurementId: string;
  oAuthClientId: string;
  recaptchaSiteKey: string;
}

const env: Record<string, string | undefined> = import.meta.env || {};

const localConfigModules = import.meta.glob<{ default?: Partial<FirebaseClientConfig> }>(
  '../../firebase-applet-config.json',
  { eager: true }
);
const localConfigRaw = Object.values(localConfigModules)[0];
const localCfg: Partial<FirebaseClientConfig> =
  (localConfigRaw && (localConfigRaw.default || (localConfigRaw as Partial<FirebaseClientConfig>))) || {};

export const firebaseConfig: FirebaseClientConfig = {
  projectId: env.VITE_FIREBASE_PROJECT_ID || localCfg.projectId || '',
  appId: env.VITE_FIREBASE_APP_ID || localCfg.appId || '',
  apiKey: env.VITE_FIREBASE_API_KEY || localCfg.apiKey || '',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || localCfg.authDomain || '',
  firestoreDatabaseId: env.VITE_FIREBASE_DATABASE_ID || localCfg.firestoreDatabaseId || '',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || localCfg.storageBucket || '',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || localCfg.messagingSenderId || '',
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID || localCfg.measurementId || '',
  oAuthClientId: env.VITE_FIREBASE_OAUTH_CLIENT_ID || localCfg.oAuthClientId || '',
  recaptchaSiteKey: env.VITE_FIREBASE_RECAPTCHA_SITE_KEY || localCfg.recaptchaSiteKey || '',
};
