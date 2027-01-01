import { useState } from 'react';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Toggle } from '@/components/form';
import { Header } from '@/components/layout';
import { Failure } from '@/components/state-views';
import { useSession } from '@/features/auth/session-context';
import { useData } from '@/features/data/data-context';
import { DataScreen } from '@/features/data/data-screen';
import { useCommand } from '@/features/data/use-command';

export function AccountScreen() {
  const { controller } = useSession();
  const { engine } = useData();
  const { busy, failure, setFailure, perform } = useCommand();
  const [sure, setSure] = useState(false);

  const deleteAccount = () => {
    if (!sure) return setFailure('Please confirm before you continue.');
    void perform(async () => {
      await controller.confirmIdentity();
      await engine.run('delete_account', {});
      await controller.signOut({ discardUnsent: true });
    });
  };

  return (
    <DataScreen>
      <Header title="Delete my account" />
      <AppText>
        Your name, your email address and your sign-in are deleted. This cannot be undone.
      </AppText>
      <AppText>
        Expenses and payments that you shared stay for the others, shown as &quot;Former
        member&quot;, because their balances depend on them.
      </AppText>
      <AppText>
        First settle everything that you owe or are owed, and hand over the groups that you own. A
        group in which you are alone is archived.
      </AppText>
      <Toggle
        label="I understand, and I want to delete my account"
        value={sure}
        onChange={setSure}
      />
      <Failure message={failure} />
      <Button
        label="Confirm with Google and delete"
        variant="danger"
        busy={busy}
        onPress={deleteAccount}
      />
    </DataScreen>
  );
}
