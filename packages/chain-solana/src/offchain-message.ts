import { PublicKey } from "@solana/web3.js";

const SIGNING_DOMAIN = Uint8Array.from([0xff, ...new TextEncoder().encode("solana offchain")]);
const VERSION = 1;

/**
 * Wrap a message in the version 1 Solana off-chain message envelope for a
 * single signer. Messages are only ever signed in this form: transactions are
 * signed as bare bytes, so a bare message could be a transaction in disguise,
 * while no transaction can start with the envelope's first byte.
 */
export function offchainMessageBytes(message: Uint8Array, signer: string): Uint8Array {
  return Uint8Array.from([
    ...SIGNING_DOMAIN,
    VERSION,
    1, // signer count
    ...new PublicKey(signer).toBytes(),
    ...message,
  ]);
}
