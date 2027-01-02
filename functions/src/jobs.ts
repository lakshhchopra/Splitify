import type { Firestore } from 'firebase-admin/firestore';

import {
  Ledger,
  compareKeys,
  toIsoDate,
  type Attachment,
  type Balances,
  type Entry,
  type Group,
  type Settlement,
  type Template,
} from '@domain';

import { postDueBills } from './commands/bills';
import { collection, inGroup } from './context';

/** Posts all bills that are due. Returns the bills that failed, and continues with the others. */
export async function postAllDueBills(db: Firestore, now = Date.now()): Promise<string[]> {
  const due = await db
    .collectionGroup('templates')
    .where('state', '==', 'active')
    .where('nextDueOn', '<=', toIsoDate(now))
    .get();
  const failed: string[] = [];
  for (const bill of due.docs as unknown as {
    id: string;
    ref: { parent: { parent: { id: string } } };
    data(): Template;
  }[]) {
    try {
      await postDueBills(db, bill.ref.parent.parent.id, bill.id, now);
    } catch (error) {
      failed.push(`${bill.id}: ${String(error)}`);
    }
  }
  return failed;
}

const sorted = (values: Record<string, number>) =>
  JSON.stringify(Object.entries(values).sort(([a], [b]) => compareKeys(a, b)));

/** Replays the whole ledger of a group and compares it with the stored balances. */
export async function checkGroup(db: Firestore, groupId: string): Promise<string[]> {
  return db.runTransaction(
    async (tx) => {
      const [group, members, entries, settlements, balances] = await Promise.all([
        tx.get(collection<Group>(db, 'groups').doc(groupId)),
        tx.get(inGroup<{ role: string; status: string }>(db, groupId, 'members')),
        tx.get(inGroup<Entry>(db, groupId, 'entries')),
        tx.get(inGroup<Settlement>(db, groupId, 'settlements')),
        tx.get(inGroup<Balances>(db, groupId, 'state').doc('balances')),
      ]);
      const problems: string[] = [];
      const ledger = new Ledger();
      const sum = (values: Record<string, number>) =>
        Object.values(values).reduce((total, amount) => total + amount, 0);
      for (const row of entries.docs) {
        const { paid, shares, total, transfers, sign } = row.data();
        if (sum(paid) !== total || sum(shares) !== total) problems.push(`entry ${row.id} sums`);
        ledger.apply(transfers, sign);
      }
      for (const row of settlements.docs) {
        const { payerId, payeeId, amount, sign } = row.data();
        ledger.add(payerId, payeeId, -sign * amount);
      }
      if (sorted(ledger.toValues()) !== sorted(balances.data()?.pairs ?? {})) {
        problems.push('stored balances');
      }
      const active = members.docs.filter((row) => row.data().status === 'active');
      const owners = active.filter((row) => row.data().role === 'owner');
      if (group.data()?.status === 'active' && owners.length !== 1) problems.push('owner');
      if (group.data()?.memberCount !== active.length) problems.push('member count');
      return problems;
    },
    { readOnly: true },
  );
}

/** Checks groups that changed in the last two days. On Sundays it checks every group. */
export async function reconcile(db: Firestore, now = Date.now()): Promise<Map<string, string[]>> {
  const all = new Date(now).getUTCDay() === 0;
  const groups = await collection<Group>(db, 'groups')
    .where('updatedAt', '>=', all ? 0 : now - 2 * 86_400_000)
    .select()
    .get();
  const problems = new Map<string, string[]>();
  for (const { id } of groups.docs) {
    const found = await checkGroup(db, id);
    if (found.length > 0) problems.set(id, found);
  }
  return problems;
}

/** Uploads that never arrived. */
export async function failStaleUploads(db: Firestore, now = Date.now()): Promise<number> {
  const stale = await db
    .collectionGroup('attachments')
    .where('status', '==', 'pending')
    .where('createdAt', '<', now - 86_400_000)
    .limit(400)
    .get();
  const batch = db.batch();
  const change: Partial<Attachment> = { status: 'failed', failure: 'The upload did not finish.' };
  for (const row of stale.docs) batch.update(row.ref, change);
  await batch.commit();
  return stale.size;
}
