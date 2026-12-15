import {
  base64ToBytes,
  bytesToBase64,
  offchainMessageBytes,
  payloadToMessage,
  signTransactionWithDetachedSignature,
} from "@slothsign/chain-solana";
import type { SignerMode } from "./types.ts";

const DETACHED_SIGNATURE_BYTES = 64;

/** A signed message, as returned to the provider. Both fields are base64-encoded. */
export interface SolanaSignedMessage {
  signature: string;
  /** The exact bytes the signature covers: the message in its off-chain envelope. */
  signedMessage: string;
}

/**
 * Turn a submitted Solana transaction result into the signed transaction.
 * keystone-qr and trezor always return a detached signature. address-qr returns either
 * the full signed transaction (pasted from the CLI) or a detached signature
 * (scanned from the phone); a serialized transaction is always longer than 64
 * bytes, so the length tells them apart.
 */
export async function signedSolanaTransaction(
  signer: SignerMode,
  serialized: Uint8Array,
  result: Uint8Array,
  address: string,
): Promise<Uint8Array> {
  const detached =
    signer === "keystone-qr" ||
    signer === "trezor" ||
    (signer === "address-qr" && result.length === DETACHED_SIGNATURE_BYTES);
  return detached ? signTransactionWithDetachedSignature(serialized, result, address) : result;
}

/** Pair a message signature with the enveloped bytes it covers. */
export function signedSolanaMessage(
  payload: string,
  signature: string,
  address: string,
): SolanaSignedMessage {
  const message = base64ToBytes(payloadToMessage(payload).message);
  return { signature, signedMessage: bytesToBase64(offchainMessageBytes(message, address)) };
}
