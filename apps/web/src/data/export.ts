import { collection, getDocsFromServer, query, where } from 'firebase/firestore';

import { toCsv, type Debt, type ExpenseRecord, type Settlement, type UserProfile } from '@domain';

import { db } from './firebase';
import type { GroupView } from './groups';
import type { WithId } from './live';

const rows = async <T>(path: string, ...filters: Parameters<typeof query>[1][]) => {
  const reference = collection(db(), path);
  const snapshot = await getDocsFromServer(
    filters.length ? query(reference, ...(filters as [])) : reference,
  );
  return snapshot.docs.map((row) => ({ ...row.data(), id: row.id }) as WithId<T>);
};

async function gather(views: readonly GroupView[]) {
  return Promise.all(
    views.map(async (view) => {
      const [expenses, settlements] = await Promise.all([
        rows<ExpenseRecord>(`groups/${view.id}/records`, where('status', '==', 'active')),
        rows<Settlement>(`groups/${view.id}/settlements`),
      ]);
      return { view, name: view.group.name, expenses, settlements, nameOf: view.fullName };
    }),
  );
}

function download(text: string, type: string, name: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function exportCsv(
  uid: string,
  views: readonly GroupView[],
  debts: readonly Debt[],
  today: string,
): Promise<void> {
  download(
    toCsv(uid, await gather(views), debts),
    'text/csv;charset=utf-8',
    `splitify-${today}.csv`,
  );
}

/** Everything that I can see, for my own records. */
export async function exportJson(
  profile: UserProfile,
  views: readonly GroupView[],
  debts: readonly Debt[],
  today: string,
): Promise<void> {
  const groups = (await gather(views)).map(({ view, expenses, settlements }) => ({
    group: view.group,
    members: [...view.people.values()],
    expenses,
    settlements,
  }));
  const text = JSON.stringify(
    { exportedOn: today, profile, groups, personalDebts: debts },
    null,
    2,
  );
  download(text, 'application/json', `splitify-${today}.json`);
}
