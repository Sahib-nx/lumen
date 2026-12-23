import { ErrorBoundary } from '@/components';
import { LumaLiveDiagnosticsScreen } from '@/features/luma-voice/LumaLiveDiagnosticsScreen';

export default function LumaLiveDiagnosticsRoute() {
  return (
    <ErrorBoundary routeName="LumaLiveDiagnostics">
      <LumaLiveDiagnosticsScreen />
    </ErrorBoundary>
  );
}
