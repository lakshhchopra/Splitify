import { EmptyState } from '@/components/layout';

import { DataScreen } from './data-screen';

export function MissingScreen() {
  return (
    <DataScreen title="Not found">
      <EmptyState
        icon="file-question-outline"
        title="Not available"
        message="This does not exist, or you no longer have access to it."
      />
    </DataScreen>
  );
}
