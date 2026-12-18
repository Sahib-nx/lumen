export const ExpoSpeechRecognitionModule = {
  getPermissionsAsync: async () => ({ granted: false, canAskAgain: false }),
  requestPermissionsAsync: async () => ({ granted: false, canAskAgain: false }),
  isRecognitionAvailable: () => false,
  start: () => {},
  stop: () => {},
  abort: () => {},
};

export function useSpeechRecognitionEvent() {}
