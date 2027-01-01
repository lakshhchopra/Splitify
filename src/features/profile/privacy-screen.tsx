import { Header } from '@/components/layout';
import { Screen } from '@/components/screen';

import { PrivacyText } from './privacy-text';

export function PrivacyScreen() {
  return (
    <Screen>
      <Header title="Privacy" />
      <PrivacyText />
    </Screen>
  );
}
