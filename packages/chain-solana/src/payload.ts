import { z } from "zod";

/**
 * Solana payload codec: binary payloads are base64-encoded strings inside the
 * SignerRequest envelope (transport-safe across QR / clipboard).
 */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export const SolanaMessagePayloadSchema = z.object({
  message: z.string(),
  publicKey: z.string(),
});

export type SolanaMessagePayload = z.infer<typeof SolanaMessagePayloadSchema>;
