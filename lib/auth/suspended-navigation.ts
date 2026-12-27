/**
 * A FULL page load: the app's state, sockets and cached data of the suspended account go with it.
 * Its own module so tests can assert it without jsdom's unimplemented navigation.
 */
import { ACCOUNT_SUSPENDED_PATH } from '@/lib/auth/account-suspended';

export function goToSuspendedPage(): void {
  window.location.replace(ACCOUNT_SUSPENDED_PATH);
}
