import { formatPaise } from '@domain';

import { toast } from '../ui/toast';

/** Opens the share sheet of the phone, or copies the text where there is none. */
export async function share(text: string, url?: string): Promise<void> {
  if (navigator.share) {
    // Closing the sheet without sending is not a failure.
    await navigator.share(url ? { text, url } : { text }).catch(() => undefined);
    return;
  }
  await copy(url ? `${text} ${url}` : text);
}

export async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied');
  } catch {
    toast('This browser does not allow copying.');
  }
}

export const remind = (name: string, paise: number, about: string) =>
  share(
    `Hi ${name}, a small reminder: you owe me ₹${formatPaise(paise)} for ${about} on Splitify.`,
    location.origin,
  );

/** A random token for an invitation link, and the only part of it that the server keeps. */
export async function newToken(): Promise<{ token: string; tokenHash: string }> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const tokenHash = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  return { token, tokenHash };
}
