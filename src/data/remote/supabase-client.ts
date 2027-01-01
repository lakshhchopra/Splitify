import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import type { AppConfig } from '@/platform/config';
import type { KeyValueStore } from '@/platform/secure-storage';

const REQUEST_TIMEOUT_MS = 30_000;

/** Without a limit, one lost connection could block syncing until the app is restarted. */
const fetchWithTimeout: typeof fetch = async (input, init) => {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, REQUEST_TIMEOUT_MS);
  init?.signal?.addEventListener('abort', abort);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

export function createSupabaseClient(config: AppConfig, storage: KeyValueStore): SupabaseClient {
  return createClient(config.supabaseUrl, config.supabasePublishableKey, {
    global: { fetch: fetchWithTimeout },
    auth: {
      storage,
      storageKey: 'splitify.session',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });
}
