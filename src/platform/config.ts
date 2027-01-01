import { z } from 'zod';

const configSchema = z.object({
  supabaseUrl: z.url({ protocol: process.env.EXPO_PUBLIC_E2E === '1' ? /^https?$/ : /^https$/ }),
  supabasePublishableKey: z
    .string()
    .min(1)
    // A secret key bypasses row-level security and must never be built into the app.
    .refine((key) => !key.startsWith('sb_secret_'), 'A secret key must not be used in the app'),
  googleWebClientId: z.string().endsWith('.apps.googleusercontent.com'),
});

export type AppConfig = z.infer<typeof configSchema>;

export type ConfigResult =
  | { readonly ok: true; readonly config: AppConfig }
  /** Names of the invalid settings. Values are left out so that they cannot be shown or logged. */
  | { readonly ok: false; readonly invalid: string[] };

export function parseConfig(input: Record<keyof AppConfig, string | undefined>): ConfigResult {
  const result = configSchema.safeParse(input);
  if (result.success) return { ok: true, config: result.data };
  return {
    ok: false,
    invalid: [...new Set(result.error.issues.map(({ path }) => String(path[0])))],
  };
}

/** Expo replaces each EXPO_PUBLIC_ variable at build time, so each one must be written in full. */
export function loadConfig(): ConfigResult {
  return parseConfig({
    supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL,
    supabasePublishableKey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    googleWebClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
  });
}
