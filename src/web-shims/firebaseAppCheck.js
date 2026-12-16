export class ReactNativeFirebaseAppCheckProvider {
  configure() {}
}

export function initializeAppCheck() {
  return { name: 'web-app-check' };
}

export async function getToken() {
  return { token: 'web-preview-app-check-token' };
}
