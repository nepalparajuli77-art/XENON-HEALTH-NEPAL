import { initializeApp, getApps, deleteApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import { getFirestore, doc, getDoc, getDocFromServer, setDoc, updateDoc, type Firestore } from 'firebase/firestore';
import { firebaseConfig } from './firebaseConfig.ts';

// Initialize Firebase client safely using verified configuration
export const app: FirebaseApp = (() => {
  const existingApps = getApps();
  if (existingApps.length > 0) {
    const defaultApp = existingApps[0];
    if (defaultApp.options && defaultApp.options.apiKey === firebaseConfig.apiKey) {
      return defaultApp;
    }
    try {
      deleteApp(defaultApp);
    } catch {
      // Continue to initialize
    }
  }
  return initializeApp(firebaseConfig);
})();

export const auth: Auth | null = (() => {
  try {
    const key = app?.options?.apiKey || firebaseConfig.apiKey;
    if (!key || typeof key !== 'string' || key.includes(':') || key.length < 10) {
      console.warn('Firebase API key is invalid or not configured.');
      return null;
    }
    return getAuth(app);
  } catch (error) {
    console.warn('Firebase Auth initialization warning:', error);
    return null;
  }
})();

export const firestore: Firestore = (() => {
  try {
    return firebaseConfig.firestoreDatabaseId
      ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
      : getFirestore(app);
  } catch (error) {
    console.warn('Firestore initialization warning:', error);
    return getFirestore(app);
  }
})();

// Validate connection to Firestore per skill guidelines
async function testConnection() {
  if (!firebaseConfig.projectId || !firebaseConfig.apiKey) {
    return;
  }
  try {
    await getDocFromServer(doc(firestore, 'health', 'connection-check'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firebase Firestore notice:', error.message);
    }
  }
}
testConnection();

// Basic Google Sign-In provider (Open to ANY Google account without Workspace approval)
export const basicGoogleProvider = new GoogleAuthProvider();
basicGoogleProvider.setCustomParameters({ prompt: 'select_account' });

// Extended Google Workspace provider (Gmail/Calendar scopes — used strictly inside Workspace integrations)
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.addScope('https://www.googleapis.com/auth/userinfo.email');
googleAuthProvider.addScope('https://www.googleapis.com/auth/userinfo.profile');
googleAuthProvider.addScope('https://www.googleapis.com/auth/gmail.send');
googleAuthProvider.addScope('https://www.googleapis.com/auth/calendar.events');
googleAuthProvider.addScope('https://www.googleapis.com/auth/calendar.readonly');

// In-memory token storage (Do NOT store in localStorage per security guidelines)
let cachedAccessToken: string | null = null;
let isSigningIn = false;

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  if (!auth) {
    if (onAuthFailure) onAuthFailure();
    return () => {};
  }
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      try {
        const idToken = await user.getIdToken();
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken || idToken);
      } catch {
        if (onAuthFailure) onAuthFailure();
      }
    } else {
      cachedAccessToken = null;
      if (onAuthFailure) onAuthFailure();
    }
  });
};

// Open "Continue with Google" for ALL public/patient users (requires zero test-user allowlist)
export const googleBasicSignIn = async (): Promise<{ user: User; idToken: string } | null> => {
  if (!auth) {
    throw new Error('Firebase Auth is not available.');
  }
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, basicGoogleProvider);
    const idToken = await result.user.getIdToken();
    return {
      user: result.user,
      idToken,
    };
  } catch (error: any) {
    console.error('Google Sign In error:', error);
    throw error;
  } finally {
    isSigningIn = false;
  }
};

export const googleSignIn = async (): Promise<{ user: User; accessToken: string; idToken: string } | null> => {
  if (!auth) {
    throw new Error('Firebase Auth is not available.');
  }
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, googleAuthProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    cachedAccessToken = credential?.accessToken || null;
    const idToken = await result.user.getIdToken();

    return {
      user: result.user,
      accessToken: cachedAccessToken || '',
      idToken,
    };
  } catch (error: any) {
    console.error('Google Sign In error:', error);
    throw error;
  } finally {
    isSigningIn = false;
  }
};

export const getCachedAccessToken = (): string | null => {
  return cachedAccessToken;
};

export const logout = async () => {
  if (auth) {
    await signOut(auth);
  }
  cachedAccessToken = null;
};

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const current = auth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: current?.uid ?? null,
      email: current?.email ?? null,
      emailVerified: current?.emailVerified ?? null,
      isAnonymous: current?.isAnonymous ?? null,
      tenantId: current?.tenantId ?? null,
      providerInfo:
        current?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface FirestorePatientProfile {
  id: string;
  name: string;
  email: string;
  role: 'patient' | 'doctor' | 'paramedic';
  phone?: string;
  avatar?: string;
  district?: string;
  createdAt?: string;
  updatedAt?: string;
}

export async function syncGooglePatientProfileToFirestore(defaults: {
  name?: string;
  phone?: string;
  district?: string;
  avatar?: string;
}): Promise<FirestorePatientProfile | null> {
  const current = auth?.currentUser;
  if (!current || !current.email || !current.emailVerified) {
    return null;
  }

  const uid = current.uid;
  const userDocPath = `users/${uid}`;
  const userRef = doc(firestore, 'users', uid);

  let existingSnap;
  try {
    existingSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userDocPath);
  }

  const nowIso = new Date().toISOString();

  if (existingSnap && existingSnap.exists()) {
    const data = existingSnap.data() as Partial<FirestorePatientProfile>;
    const nextDistrict = (data.district || defaults.district || 'Kathmandu').slice(0, 100);
    const nextPhone = (data.phone || defaults.phone || '').slice(0, 40);
    const nextName = (data.name || defaults.name || current.displayName || 'Patient').slice(0, 120);
    const nextAvatar = (data.avatar || defaults.avatar || current.photoURL || '').slice(0, 500);

    try {
      await updateDoc(userRef, {
        name: nextName,
        ...(nextPhone ? { phone: nextPhone } : {}),
        ...(nextAvatar ? { avatar: nextAvatar } : {}),
        district: nextDistrict,
        updatedAt: nowIso
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userDocPath);
    }

    return {
      id: uid,
      name: nextName,
      email: String(data.email || current.email),
      role: (data.role as FirestorePatientProfile['role']) || 'patient',
      phone: nextPhone,
      avatar: nextAvatar,
      district: nextDistrict,
      createdAt: data.createdAt,
      updatedAt: nowIso
    };
  }

  const newDoc: FirestorePatientProfile = {
    id: uid,
    name: (defaults.name || current.displayName || 'Patient').slice(0, 120),
    email: current.email.slice(0, 200),
    role: 'patient',
    district: (defaults.district || 'Kathmandu').slice(0, 100),
    createdAt: nowIso,
    updatedAt: nowIso
  };
  if (defaults.phone && defaults.phone.trim()) {
    newDoc.phone = defaults.phone.trim().slice(0, 40);
  }
  if ((defaults.avatar || current.photoURL || '').trim()) {
    newDoc.avatar = (defaults.avatar || current.photoURL || '').trim().slice(0, 500);
  }

  try {
    await setDoc(userRef, newDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, userDocPath);
  }

  return newDoc;
}

