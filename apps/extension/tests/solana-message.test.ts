import { describe, expect, test } from "bun:test";
import {
  base64ToBytes,
  bytesToBase64,
  keypairFromMnemonic,
  offchainMessageBytes,
  signOffchainMessageFromPayload,
  solanaRequestToSignerRequest,
} from "@slothsign/chain-solana";
import { signedSolanaMessage } from "../src/lib/solana-result.ts";

const keypair = keypairFromMnemonic("test test test test test test test test test test test junk");
const address = keypair.publicKey.toBase58();
const text = new TextEncoder().encode("Sign in");

describe("Solana messages", () => {
  test("returns a signer's signature with the enveloped bytes it covers", async () => {
    const { payload } = solanaRequestToSignerRequest("signOffchainMessage", {
      publicKey: address,
      message: text,
    });
    const signature = bytesToBase64(await signOffchainMessageFromPayload(keypair, payload));
    const result = signedSolanaMessage(payload, signature, address);
    expect(result.signature).toBe(signature);
    expect(base64ToBytes(result.signedMessage)).toEqual(offchainMessageBytes(text, address));
  });
});
