import { useRouter } from 'expo-router';

/** Closes the current page. A page opened from a link has nothing behind it, so Home opens. */
export function useGoBack(): () => void {
  const router = useRouter();
  return () => (router.canGoBack() ? router.back() : router.replace('/'));
}
