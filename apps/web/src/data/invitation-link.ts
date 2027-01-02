import { pendingInvitation } from './settings';

/**
 * An invitation token is after the `#`, which browsers never send to a server. It is taken out of
 * the address at once, before anything else reads it, so that it is not copied by accident.
 */
if (location.pathname === '/join' && location.hash.length > 1) {
  pendingInvitation.set(location.hash.slice(1));
  history.replaceState(null, '', '/join');
}
