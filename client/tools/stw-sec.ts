/** Decode the payload of a validated STW SEC envelope without executing it. */
export function decodeStwSecPayload(payload: Uint8Array, encoding = "gb18030"): {text: string; encoding: string; key: number} {
  const decoder = new TextDecoder(encoding, {fatal: true, ignoreBOM: true});
  if (payload.length === 0 || payload.length % 4 === 1) throw new Error("Invalid STW SEC payload length.");

  // Every symbol is a six-bit value shifted by 0x3c, then XORed with a file key.
  // Filter against distinct bytes first, so large scripts do not require 256 passes.
  const symbols = new Set(payload);
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const candidates: {text: string; encoding: string; key: number}[] = [];
  for (let key = 0; key < 256; key++) {
    if ([...symbols].some(byte => (byte ^ key) < 0x3c || (byte ^ key) > 0x7b)) continue;
    const last = (payload[payload.length - 1] ^ key) - 0x3c;
    if ((payload.length % 4 === 2 && (last & 15)) || (payload.length % 4 === 3 && (last & 3))) continue;
    const encoded = Buffer.allocUnsafe(payload.length);
    for (let i = 0; i < payload.length; i++) encoded[i] = alphabet.charCodeAt((payload[i] ^ key) - 0x3c);
    let text: string;
    try { text = decoder.decode(Buffer.from(encoded.toString("ascii"), "base64")); }
    catch { continue; }
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) continue;
    candidates.push({text, encoding: decoder.encoding, key});
  }
  if (candidates.length !== 1) throw new Error(`STW SEC payload has ${candidates.length} valid decodings.`);
  return candidates[0];
}
