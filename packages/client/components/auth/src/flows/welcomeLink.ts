/**
 * VOF: the email address in a welcome link's hash (base64url), if it holds one
 */
export function emailFromHash(hash: string): string | undefined {
  try {
    const email = atob(hash.slice(1).replaceAll("-", "+").replaceAll("_", "/"));
    return /^[\w.%+-]+@[\w.-]+\.[a-z]{2,}$/i.test(email) ? email : undefined;
  } catch {
    return undefined;
  }
}
