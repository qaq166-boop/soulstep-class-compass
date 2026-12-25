/**
 * A random temporary password for a teacher-initiated parent password reset.
 * Letters and digits only, without look-alikes (0/O, 1/l/I) so it survives
 * being read off a phone screen or a LINE message. The database requires
 * 12 to 72 characters; the default is 16.
 */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
// Largest multiple of the alphabet size below 256, so rejection sampling is unbiased.
const UNBIASED_LIMIT = Math.floor(256 / ALPHABET.length) * ALPHABET.length;

export function generateTemporaryPassword(length = 16): string {
  let password = "";
  while (password.length < length) {
    const bytes = new Uint8Array(length - password.length);
    crypto.getRandomValues(bytes);
    for (const byte of bytes) {
      if (byte < UNBIASED_LIMIT) password += ALPHABET[byte % ALPHABET.length]!;
    }
  }
  return password;
}
