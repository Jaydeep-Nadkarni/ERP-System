import { browserSupportsWebAuthn, platformAuthenticatorIsAvailable, startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { errorMessage, post } from './api';

/**
 * Fingerprint / face sign-in in the browser (passkeys: Windows Hello, Touch ID, Android / iPhone screen lock).
 * Only a note of who uses it on this browser is kept here; the key itself stays in the device.
 */
const KEY = 'erp.passkey'; // { username, fullName, id }
const SKIP = 'erp.passkey.skip'; // usernames that answered "Not now" on this browser
const read = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };

export const passkeyStore = {
  get: () => read(KEY, null),
  set: (user, id) => localStorage.setItem(KEY, JSON.stringify({ username: user.username, fullName: user.fullName, id })),
  clear: () => localStorage.removeItem(KEY),
  skipped: (username) => read(SKIP, []).includes(username),
  skip: (username) => localStorage.setItem(SKIP, JSON.stringify([...new Set([...read(SKIP, []), username])])),
};

export async function passkeyAvailable() {
  try { return browserSupportsWebAuthn() && await platformAuthenticatorIsAvailable(); } catch { return false; }
}

/** The user closed the fingerprint window, or it timed out. */
export const isCancelled = (e) => ['NotAllowedError', 'AbortError'].includes(e?.name);
export const passkeyError = (e) => (isCancelled(e) ? 'Fingerprint was cancelled. Try again or use your password.' : e?.response || e?.isAxiosError ? errorMessage(e) : 'Fingerprint sign-in did not work on this device. Use your password.');

/** Turn it on for this browser. `password` is needed when the sign-in is more than a few minutes old. */
export async function enablePasskey(user, password) {
  const { flowId, options } = await post('/auth/credentials/passkey/options', password ? { password } : {});
  let response;
  try {
    response = await startRegistration({ optionsJSON: options });
  } catch (e) {
    if (e?.name !== 'InvalidStateError') throw e;
    passkeyStore.set(user, null); // this device already holds a passkey for the account: just use it
    return null;
  }
  const saved = await post('/auth/credentials/passkey', { flowId, response });
  passkeyStore.set(user, saved.credentialId);
  return saved;
}

/** Returns the same result as a password login. */
export async function signInWithPasskey() {
  const known = passkeyStore.get();
  const { flowId, options } = await post('/auth/login/passkey/options');
  // go straight to this device's own fingerprint prompt instead of a list of options
  const optionsJSON = known?.id ? { ...options, allowCredentials: [{ id: known.id, type: 'public-key', transports: ['internal'] }] } : options;
  const response = await startAuthentication({ optionsJSON });
  try {
    return await post('/auth/login/passkey', { flowId, response });
  } catch (e) {
    if (e?.response?.status === 401) passkeyStore.clear(); // removed on the server (password reset, device removed)
    throw e;
  }
}
