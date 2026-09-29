/**
 * Byte / hex / text conversions. AT traffic is handled as latin1 so every
 * byte the modem sends maps to exactly one character and back.
 */

export function bytesToHex(bytes: Uint8Array | number[]): string {
  let out = '';
  for (const b of bytes) out += b.toString(16).padStart(2, '0');
  return out.toUpperCase();
}

/** Parses hex digits, ignoring whitespace; throws on anything else. */
export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/\s+/g, '');
  if (!/^(?:[0-9A-Fa-f]{2})*$/.test(clean)) {
    throw new Error(`Not a hex byte string: "${hex}" — expected pairs of hex digits such as 41 54 0D`);
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function textToBytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff;
  return out;
}

export function bytesToText(bytes: Uint8Array | number[]): string {
  let out = '';
  for (const b of bytes) out += String.fromCharCode(b);
  return out;
}

/** "0D0A4F4B" -> "0D 0A 4F 4B" */
export function spacedHex(hex: string): string {
  return (hex.replace(/\s+/g, '').toUpperCase().match(/.{1,2}/g) ?? []).join(' ');
}
