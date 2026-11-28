export const AZERBAIJANI_LATIN_NAME_PATTERN = /^[A-Za-zÇçĞğİıÖöŞşÜüƏə]+$/u;

const DISALLOWED_AZERBAIJANI_LATIN_NAME_CHARACTERS = /[^A-Za-zÇçĞğİıÖöŞşÜüƏə]/gu;

export function normalizeAzerbaijaniLatinName(value: string): string {
  return value.normalize('NFC').trim();
}


export function sanitizeGoogleProfileName(value: string | null | undefined, fallback = 'xxx'): string {
  const sanitized = normalizeAzerbaijaniLatinName(value ?? '')
    .replace(DISALLOWED_AZERBAIJANI_LATIN_NAME_CHARACTERS, '')
    .slice(0, 200);

  return sanitized || fallback;
}
