import { ErrorBoundary } from '@/components';
import { LumaVoiceScreen } from '@/features/luma-voice/LumaVoiceScreen';

export default function LumaVoiceRoute() {
  return (
    <ErrorBoundary routeName="LumaVoice">
      <LumaVoiceScreen />
    </ErrorBoundary>
  );
}
