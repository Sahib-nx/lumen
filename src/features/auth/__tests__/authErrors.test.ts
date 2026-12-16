import { statusCodes } from '@react-native-google-signin/google-signin';

import { TimeoutError } from '@/lib/utils/network';
import { AuthCancelledError, mapAuthError } from '../authErrors';

describe('mapAuthError', () => {
  it('maps Firebase auth error codes to friendly messages', () => {
    expect(mapAuthError({ code: 'auth/invalid-credential' })).toContain('Email or password is incorrect');
    expect(mapAuthError({ code: 'auth/email-already-in-use' })).toContain('already exists');
    expect(mapAuthError({ code: 'auth/network-request-failed' })).toContain('No internet connection');
  });

  it('maps Google Sign-In status codes and timeout errors', () => {
    expect(mapAuthError({ code: statusCodes.PLAY_SERVICES_NOT_AVAILABLE })).toContain(
      'Play Services'
    );
    expect(mapAuthError(new TimeoutError())).toContain('timed out');
    expect(mapAuthError(new AuthCancelledError())).toContain('cancelled');
  });
});
