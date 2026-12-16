export const statusCodes = {
  SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED',
  IN_PROGRESS: 'IN_PROGRESS',
  PLAY_SERVICES_NOT_AVAILABLE: 'PLAY_SERVICES_NOT_AVAILABLE',
};

export const GoogleSignin = {
  configure: () => {},
  hasPlayServices: async () => true,
  signIn: async () => ({ type: 'success', data: { idToken: 'web-mock-google-token' } }),
  signOut: async () => {},
};

export function isCancelledResponse(res) {
  return res?.type === 'cancelled';
}

export function isSuccessResponse(res) {
  return res?.type === 'success';
}

export function isErrorWithCode() {
  return false;
}
