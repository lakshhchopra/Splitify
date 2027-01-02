import { readFileSync } from 'node:fs';

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
  type Firestore,
} from 'firebase/firestore';
import { getBytes, ref, uploadBytes } from 'firebase/storage';

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    // The storage rules read Firestore, so both must use the project of the emulators.
    projectId: 'demo-splitify',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
    storage: { rules: readFileSync('storage.rules', 'utf8'), host: '127.0.0.1', port: 9199 },
  });
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore() as unknown as Firestore;
    const member = (uid: string, role: string, status: string) =>
      setDoc(doc(db, `groups/rules/members/${uid}`), { role, status });
    await member('owner', 'owner', 'active');
    await member('admin', 'admin', 'active');
    await member('member', 'member', 'active');
    await member('pending', 'member', 'pending');
    await member('former', 'member', 'removed');
    await setDoc(doc(db, 'groups/rules'), { name: 'Flat' });
    for (const name of [...READABLE, 'audit', 'secrets']) {
      if (name !== 'members') await setDoc(doc(db, `groups/rules/${name}/x`), { a: 1 });
    }
    await setDoc(doc(db, 'users/member'), { email: 'm@example.com' });
    await setDoc(doc(db, 'users/member/ops/x'), {});
    await setDoc(doc(db, 'personalDebts/rules'), { parties: ['member', 'owner'] });
    await setDoc(doc(db, 'personalDebts/rules/entries/x'), { parties: ['member', 'owner'] });
    await setDoc(doc(db, 'invitations/rules'), { groupId: 'rules' });
    await setDoc(doc(db, 'finalStatements/rules'), { personId: 'former' });
    await setDoc(doc(db, 'config/public'), {});
    await uploadBytes(ref(context.storage(), 'receipts/rules/x'), new Uint8Array(3), {
      contentType: 'image/jpeg',
    });
  });
});
afterAll(() => env.cleanup());

const READABLE = [
  'members',
  'records',
  'entries',
  'settlements',
  'state',
  'comments',
  'attachments',
  'templates',
  'occurrences',
];
const as = (uid: string | null) =>
  (uid === null
    ? env.unauthenticatedContext()
    : env.authenticatedContext(uid)
  ).firestore() as unknown as Firestore;
const storageOf = (uid: string) => env.authenticatedContext(uid).storage();

test.each(['owner', 'admin', 'member'])('%s reads the group', async (uid) => {
  await assertSucceeds(getDoc(doc(as(uid), 'groups/rules')));
  for (const name of READABLE) {
    await assertSucceeds(getDocs(collection(as(uid), `groups/rules/${name}`)));
  }
});

test.each(['pending', 'former', 'stranger', null])('%s reads nothing of it', async (uid) => {
  await assertFails(getDoc(doc(as(uid), 'groups/rules')));
  for (const name of [...READABLE, 'audit']) {
    await assertFails(getDocs(collection(as(uid), `groups/rules/${name}`)));
  }
});

test('the log and the invitations are for managers', async () => {
  await assertSucceeds(getDocs(collection(as('admin'), 'groups/rules/audit')));
  await assertFails(getDocs(collection(as('member'), 'groups/rules/audit')));
  const mine = (uid: string) =>
    getDocs(query(collection(as(uid), 'invitations'), where('groupId', '==', 'rules')));
  await assertSucceeds(mine('owner'));
  await assertFails(mine('member'));
  await assertFails(getDocs(collection(as('owner'), 'groups/rules/secrets')));
});

test('private documents stay private', async () => {
  await assertSucceeds(getDoc(doc(as('member'), 'users/member')));
  await assertFails(getDoc(doc(as('owner'), 'users/member')));
  await assertFails(getDoc(doc(as('member'), 'users/member/ops/x')));
  for (const path of ['personalDebts', 'personalDebts/rules/entries']) {
    const mine = (uid: string) =>
      getDocs(query(collection(as(uid), path), where('parties', 'array-contains', uid)));
    await assertSucceeds(mine('member'));
    await assertSucceeds(getDoc(doc(as('owner'), path, path === 'personalDebts' ? 'rules' : 'x')));
    await assertFails(getDoc(doc(as('admin'), path, path === 'personalDebts' ? 'rules' : 'x')));
    await assertFails(getDocs(collection(as('member'), path)));
  }
  await assertSucceeds(getDoc(doc(as('former'), 'finalStatements/rules')));
  await assertFails(getDoc(doc(as('owner'), 'finalStatements/rules')));
  await assertSucceeds(getDoc(doc(as(null), 'config/public')));
});

test('nobody writes directly, not even the owner', async () => {
  const paths = [
    'groups/rules',
    'groups/new',
    ...[...READABLE, 'audit'].map((name) => `groups/rules/${name}/x`),
    'users/owner',
    'users/owner/groups/rules',
    'personalDebts/rules',
    'personalDebts/rules/entries/x',
    'invitations/rules',
    'finalStatements/rules',
    'config/public',
    'rateLimits/x',
  ];
  for (const path of paths) {
    await assertFails(setDoc(doc(as('owner'), path), { a: 2 }));
    await assertFails(deleteDoc(doc(as('owner'), path)));
  }
});

test('receipts are for active members, and uploads go to your own folder', async () => {
  await assertSucceeds(getBytes(ref(storageOf('member'), 'receipts/rules/x')));
  await assertFails(getBytes(ref(storageOf('former'), 'receipts/rules/x')));
  await assertFails(getBytes(ref(storageOf('stranger'), 'receipts/rules/x')));
  const upload = (uid: string, path: string, contentType: string, size = 3) =>
    uploadBytes(ref(storageOf(uid), path), new Uint8Array(size), { contentType });
  await assertSucceeds(upload('member', 'uploads/member/rules/a', 'image/jpeg'));
  await assertFails(upload('member', 'uploads/owner/rules/b', 'image/jpeg'));
  await assertFails(upload('member', 'receipts/rules/c', 'image/jpeg'));
  await assertFails(upload('member', 'uploads/member/rules/d', 'text/html'));
  await assertFails(upload('member', 'uploads/member/rules/e', 'image/png', 5_000_001));
});
