/**
 * The short code a parent sends to the Official Account to bind their LINE.
 * A LINE user ID is not visible to anyone in the LINE app, so nobody ever
 * types one: the parent copies this code from their home page into the OA
 * chat, and the webhook looks the code up and stores the sender's user ID.
 *
 * The alphabet skips look-alikes (0/O, 1/I) so the code survives being read
 * off a phone screen. Six characters from 31 symbols is ~887 million
 * combinations; a code is single-use, expires in 30 days, and the webhook
 * only acts on an exact match, so guessing one is not a realistic attack.
 */

/** Uppercase letters and digits without look-alikes. */
export const LINK_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const LINK_CODE_LENGTH = 6;
// Largest multiple of the alphabet size below 256, so rejection sampling is unbiased.
const UNBIASED_LIMIT = Math.floor(256 / LINK_CODE_ALPHABET.length) * LINK_CODE_ALPHABET.length;

export function generateLineLinkCode(length: number = LINK_CODE_LENGTH): string {
  let code = "";
  while (code.length < length) {
    const bytes = new Uint8Array(length - code.length);
    crypto.getRandomValues(bytes);
    for (const byte of bytes) {
      if (byte < UNBIASED_LIMIT) code += LINK_CODE_ALPHABET[byte % LINK_CODE_ALPHABET.length]!;
    }
  }
  return code;
}

/** What the parent typed, cleaned up for lookup: no spaces, uppercased. */
export function normalizeLineLinkCode(text: string): string {
  return text.replace(/\s+/g, "").toUpperCase();
}

/** True when the text could be a linking code (exactly six code characters). */
export function isLineLinkCodeShape(text: string): boolean {
  return new RegExp(`^[${LINK_CODE_ALPHABET}]{${LINK_CODE_LENGTH}}$`).test(
    normalizeLineLinkCode(text),
  );
}
