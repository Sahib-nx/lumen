const WEB_USER = {
  uid: 'web-preview-user',
  email: 'sahib@lumen.demo',
  displayName: 'Sahib',
  photoURL: null,
};

let currentUser = WEB_USER;
const listeners = new Set();

function ensureWebOnboardingSeeded() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const k = 'lumen.onboarding.done.web-preview-user';
      if (window.localStorage.getItem(k) === null) {
        window.localStorage.setItem(k, 'true');
      }
    }
  } catch {
    // Ignore storage issues
  }
}

export function getAuth() {
  return {
    get currentUser() {
      return currentUser;
    },
  };
}

export function onAuthStateChanged(_auth, cb) {
  ensureWebOnboardingSeeded();
  listeners.add(cb);
  setTimeout(() => cb(currentUser), 0);
  return () => listeners.delete(cb);
}

function notifyAuth() {
  for (const cb of listeners) {
    cb(currentUser);
  }
}

export async function signInWithEmailAndPassword(_auth, email) {
  currentUser = { ...WEB_USER, email: email || WEB_USER.email };
  notifyAuth();
  return { user: currentUser };
}

export async function createUserWithEmailAndPassword(_auth, email) {
  currentUser = { ...WEB_USER, email: email || WEB_USER.email };
  notifyAuth();
  return { user: currentUser };
}

export async function signInWithCredential() {
  currentUser = WEB_USER;
  notifyAuth();
  return { user: currentUser };
}

export async function sendPasswordResetEmail() {}

export async function updateProfile(_user, profile) {
  if (currentUser && profile?.displayName) {
    currentUser = { ...currentUser, displayName: profile.displayName };
    notifyAuth();
  }
}

export async function signOut() {
  currentUser = null;
  notifyAuth();
}

export const GoogleAuthProvider = {
  credential: (token) => ({ token }),
};
