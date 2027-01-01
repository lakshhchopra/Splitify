import { AppText } from '@/components/app-text';
import { Header } from '@/components/layout';

import { DataScreen } from './data-screen';

export function MissingScreen() {
  return (
    <DataScreen>
      <Header title="Not available" />
      <AppText color="textMuted">This does not exist, or you no longer have access to it.</AppText>
    </DataScreen>
  );
}
