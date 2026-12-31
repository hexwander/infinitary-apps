import { constants, deflateRawSync } from "node:zlib";
import type { PerMessageDeflateOptions } from "ws";

/** The shortest message worth compressing: a shorter one saves too little for the trouble. */
const LEAST_BYTES = 1024;

/**
 * How messages between computers are compressed (docs/connection.md,
 * "Compression"): both ends offer it, and a connection either end does not
 * offer it on carries messages as they are, so an older version needs
 * nothing.
 *
 * Nothing is kept between messages, on either side. A message packed
 * against the ones before it is shorter when it repeats them, so its length
 * would tell someone watching the encrypted link what they held.
 *
 * Level 1 is zlib's fastest, since every long message waits for its packing.
 * The local door (`localDoor.ts`) never leaves its computer and standby
 * copies (`standby/peers.ts`) are packed already, so neither uses this.
 */
export const MESSAGE_COMPRESSION = {
  threshold: LEAST_BYTES,
  zlibDeflateOptions: { level: constants.Z_BEST_SPEED },
  serverNoContextTakeover: true,
  clientNoContextTakeover: true,
} satisfies PerMessageDeflateOptions;

/** How much of a long piece `sizeOnWire` packs: under a tenth of a millisecond's work, spread over the piece. */
const SAMPLES = 8;
const SAMPLE_BYTES = 1024;

/**
 * About how many bytes `data` takes on a connection that compresses, for
 * pacing: the socket packs it later and never says how long it came out. A
 * long piece is judged by samples across it, so this costs the same however
 * long it is.
 */
export function sizeOnWire(data: Buffer): number {
  if (data.length < LEAST_BYTES) return data.length;
  let sample = data;
  if (data.length > SAMPLES * SAMPLE_BYTES) {
    const step = (data.length - SAMPLE_BYTES) / (SAMPLES - 1);
    sample = Buffer.concat(
      Array.from({ length: SAMPLES }, (_, n) => {
        const at = Math.floor(n * step);
        return data.subarray(at, at + SAMPLE_BYTES);
      }),
    );
  }
  const packed = deflateRawSync(sample, MESSAGE_COMPRESSION.zlibDeflateOptions).length;
  return Math.min(data.length, Math.ceil((packed / sample.length) * data.length));
}
