export const AuthenticationType = { FINGERPRINT: 1, FACIAL_RECOGNITION: 2 };
export async function hasHardwareAsync() { return false; }
export async function isEnrolledAsync() { return false; }
export async function supportedAuthenticationTypesAsync() { return []; }
export async function authenticateAsync() { return { success: true }; }
