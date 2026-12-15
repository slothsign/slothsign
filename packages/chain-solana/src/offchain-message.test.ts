import { ed25519 } from "@noble/curves/ed25519.js";
import { describe, expect, test } from "bun:test";
import { PublicKey } from "@solana/web3.js";
import { offchainMessageBytes } from "./offchain-message.ts";

const bytes = (text: string) => new TextEncoder().encode(text);
const fromHex = (hex: string) => Uint8Array.from(Buffer.from(hex, "hex"));

// Signed by Trezor firmware; taken from the Trezor Connect test fixtures.
const VECTORS = [
  {
    message: "Hello, Trezor!",
    signer: "d1699dcb1811b50bb0055f13044463128242e37a463b52f6c97a1f6eef88ad",
    signature:
      "f2580d7f82bf2f9737925e7817d5b04cfe8b5e9b1f3c138517a9c55f2bb1f95524db937ec2a1dfebf67a1dc3ab27ef80629854ee2af5cb0ceb40568bc1bdb503",
    signedData:
      "ff736f6c616e61206f6666636861696e010100d1699dcb1811b50bb0055f13044463128242e37a463b52f6c97a1f6eef88ad48656c6c6f2c205472657a6f7221",
  },
  {
    message: "Test message",
    signer: "3398f0abc4f8ec2f62435a78d8f4f3219b47b04f268798d2ed2260da0b4de45f",
    signature:
      "8b68c182627e84a0919372d809089e3a516de7ed90b1764aafdd995ef2fd39874929a5205d4e4eb360d260073e3316959571a5baf32a58f82bdbff83253abf06",
    signedData:
      "ff736f6c616e61206f6666636861696e01013398f0abc4f8ec2f62435a78d8f4f3219b47b04f268798d2ed2260da0b4de45f54657374206d657373616765",
  },
].map((v) => ({
  ...v,
  signer: new PublicKey(fromHex(v.signer.padStart(64, "0"))).toBase58(),
  signature: fromHex(v.signature),
}));

describe("offchain messages", () => {
  test.each(VECTORS)("matches what a Trezor signs for $message", (v) => {
    const signed = offchainMessageBytes(bytes(v.message), v.signer);
    expect(Buffer.from(signed).toString("hex")).toBe(v.signedData);
    expect(ed25519.verify(v.signature, signed, new PublicKey(v.signer).toBytes())).toBe(true);
  });

  test("the envelope differs from the bare message", () => {
    expect(offchainMessageBytes(bytes("hi"), VECTORS[0]!.signer).length).toBe(16 + 2 + 32 + 2);
  });
});
