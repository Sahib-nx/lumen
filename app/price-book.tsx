import { ErrorBoundary } from '@/components';
import { PriceBookScreen } from '@/features/items/PriceBookScreen';

export default function PriceBookRoute() {
  return (
    <ErrorBoundary routeName="PriceBook">
      <PriceBookScreen />
    </ErrorBoundary>
  );
}
