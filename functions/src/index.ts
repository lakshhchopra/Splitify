import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { logger, setGlobalOptions } from 'firebase-functions';
import { defineSecret } from 'firebase-functions/params';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/https';
import { onSchedule } from 'firebase-functions/scheduler';
import { onObjectFinalized } from 'firebase-functions/storage';

import { CommandError, type Actor } from './context';
import { ask, execute } from './execute';
import { failStaleUploads, postAllDueBills, reconcile } from './jobs';
import { processUpload } from './receipts';

initializeApp();
const db = getFirestore();
const inviteKey = defineSecret('INVITE_HMAC_KEY');
const REGION = 'asia-south1';

// A limit on instances is also a limit on cost.
setGlobalOptions({ region: REGION, maxInstances: 10 });

const callOptions = {
  secrets: [inviteKey],
  enforceAppCheck: process.env.ENFORCE_APP_CHECK === 'true',
};

/** Only the verified token says who is asking. */
function toActor({ auth }: CallableRequest): Actor {
  if (!auth) throw new HttpsError('unauthenticated', 'Please sign in.');
  const { email, email_verified: verified, auth_time: authTime } = auth.token;
  return {
    uid: auth.uid,
    email: verified && email ? email : null,
    authTime: Number(authTime) * 1000,
  };
}

async function answer(
  request: CallableRequest,
  work: (actor: Actor) => Promise<object>,
): Promise<object> {
  const actor = toActor(request);
  try {
    return await work(actor);
  } catch (error) {
    if (error instanceof CommandError) {
      throw new HttpsError('failed-precondition', error.message, { code: error.code });
    }
    // The type of the error only: messages could contain names or amounts.
    const type = (request.data as { type?: unknown } | null)?.type;
    logger.error('command failed', { type: String(type), error: (error as Error)?.stack });
    throw new HttpsError('internal', 'Something went wrong.');
  }
}

/** Every change goes through this function, so one warm instance serves all of them. */
export const command = onCall(callOptions, (request) =>
  answer(request, (actor) => execute(db, actor, request.data)),
);

export const query = onCall(callOptions, (request) =>
  answer(request, (actor) => ask(db, actor, request.data)),
);

export const receiptuploaded = onObjectFinalized(
  { memory: '512MiB', maxInstances: 3 },
  async ({ data }) => {
    if (!data.name.startsWith('uploads/')) return;
    const bucket = getStorage().bucket(data.bucket);
    await processUpload(
      db,
      {
        read: async (path) => (await bucket.file(path).download())[0],
        write: (path, bytes) =>
          bucket.file(path).save(bytes, {
            contentType: 'image/jpeg',
            metadata: { cacheControl: 'private, max-age=3600' },
          }),
        remove: async (path) => {
          await bucket.file(path).delete({ ignoreNotFound: true });
        },
      },
      data.name,
    );
  },
);

const TIME_ZONE = 'Asia/Kolkata';

export const postbills = onSchedule(
  { schedule: '15 0 * * *', timeZone: TIME_ZONE, retryCount: 3 },
  async () => {
    const failed = await postAllDueBills(db);
    if (failed.length > 0) logger.error('bills failed', { failed });
  },
);

export const nightlycheck = onSchedule(
  { schedule: '0 3 * * *', timeZone: TIME_ZONE, timeoutSeconds: 540 },
  async () => {
    await failStaleUploads(db);
    const problems = await reconcile(db);
    if (problems.size > 0) {
      logger.error('ledger mismatch', { groups: Object.fromEntries(problems) });
    }
  },
);
