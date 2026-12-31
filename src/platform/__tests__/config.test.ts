import { parseConfig } from '../config';

const valid = {
  supabaseUrl: 'https://example.supabase.co',
  supabasePublishableKey: 'sb_publishable_abc',
  googleWebClientId: '123-abc.apps.googleusercontent.com',
};

test('accepts a complete configuration', () => {
  expect(parseConfig(valid)).toEqual({ ok: true, config: valid });
});

test('names missing settings', () => {
  const result = parseConfig({ ...valid, supabaseUrl: undefined, googleWebClientId: '' });
  expect(result).toEqual({ ok: false, invalid: ['supabaseUrl', 'googleWebClientId'] });
});

test('rejects an unencrypted server and a secret key', () => {
  const result = parseConfig({
    ...valid,
    supabaseUrl: 'http://example.supabase.co',
    supabasePublishableKey: 'sb_secret_abc',
  });
  expect(result).toEqual({ ok: false, invalid: ['supabaseUrl', 'supabasePublishableKey'] });
});
