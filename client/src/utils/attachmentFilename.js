export function displayAttachmentFilename(value) {
  const filename = String(value || '');
  if (!filename || /[\u0600-\u06ff]/u.test(filename) || !/[ÃÂØÙÐÞ]/u.test(filename)) return filename;

  const codePoints = Array.from(filename, (character) => character.codePointAt(0));
  if (codePoints.some((codePoint) => codePoint > 0xff)) return filename;
  try {
    const restored = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(codePoints));
    return /[\u0600-\u06ff]/u.test(restored) ? restored : filename;
  } catch {
    return filename;
  }
}
