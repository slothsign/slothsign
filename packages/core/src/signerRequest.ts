import { z } from "zod";

/**
 * Unified cross-chain signing request envelope.
 * Chain adapters convert native requests to / from this shape.
 */
export const SignerRequestSchema = z.object({
  version: z.literal(1),
  chain: z.enum(["ethereum", "solana"]),
  /** EVM address or Solana public key (base58) */
  address: z.string(),
  chainId: z.string(),
  type: z.enum(["transaction", "message", "typedData"]),
  /** chain-specific, opaque payload (base64 for binary, JSON string for structured) */
  payload: z.string(),
});

export type SignerRequest = z.infer<typeof SignerRequestSchema>;

export type RequestType = SignerRequest["type"];

export function isSignerRequest(value: unknown): value is SignerRequest {
  return SignerRequestSchema.safeParse(value).success;
}
