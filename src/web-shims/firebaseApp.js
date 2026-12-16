const APP_INSTANCE = { name: '[DEFAULT]', options: { projectId: 'lumen-web-preview' } };

export function getApps() {
  return [APP_INSTANCE];
}

export function getApp() {
  return APP_INSTANCE;
}
