import { secp256k1 } from "@noble/curves/secp256k1.js";
import {
  formatUnits,
  hexToBytes,
  keccak256,
  maxUint256,
  parseSignature,
  parseUnits,
  serializeTransaction,
  type Hex,
} from "viem";
import { publicKeyToAddress } from "viem/accounts";
import type { EvmTransactionPayload } from "./payload.ts";
import { evmSerializable } from "./serialize.ts";

/** ERC-20 calls that grant a spender an allowance, keyed by 4-byte selector. */
const ALLOWANCE_SELECTORS = {
  "095ea7b3": "approve", // approve(address,uint256)
  "39509351": "increaseAllowance", // increaseAllowance(address,uint256)
} as const;

export type AllowanceMethod = (typeof ALLOWANCE_SELECTORS)[keyof typeof ALLOWANCE_SELECTORS];

export interface AllowanceCall {
  method: AllowanceMethod;
  /** Checksum-free 0x address of the spender. */
  spender: string;
  /** Amount in the token's base units. */
  amount: bigint;
}

export const UNLIMITED_ALLOWANCE = maxUint256;

// Hex-character offsets into calldata without its 0x prefix.
const SELECTOR_END = 8;
const SPENDER_END = SELECTOR_END + 64;
const AMOUNT_END = SPENDER_END + 64;

function stripHex(data: string): string | undefined {
  const body = data.startsWith("0x") || data.startsWith("0X") ? data.slice(2) : data;
  return /^[0-9a-fA-F]*$/.test(body) ? body : undefined;
}

/**
 * Recognize an ERC-20 `approve` / `increaseAllowance` call. Trailing bytes
 * after the two ABI words (e.g. referral tags) are allowed: the token ignores
 * them, and editing preserves them.
 */
export function decodeAllowanceCall(data: string | undefined): AllowanceCall | undefined {
  if (!data) return undefined;
  const body = stripHex(data);
  if (!body || body.length < AMOUNT_END || body.length % 2 !== 0) return undefined;
  const method =
    ALLOWANCE_SELECTORS[
      body.slice(0, SELECTOR_END).toLowerCase() as keyof typeof ALLOWANCE_SELECTORS
    ];
  if (!method) return undefined;
  const spenderWord = body.slice(SELECTOR_END, SPENDER_END);
  // An ABI-encoded address is left-padded with 12 zero bytes.
  if (!/^0{24}$/.test(spenderWord.slice(0, 24))) return undefined;
  return {
    method,
    spender: `0x${spenderWord.slice(24).toLowerCase()}`,
    amount: BigInt(`0x${body.slice(SPENDER_END, AMOUNT_END)}`),
  };
}

/** Replace the amount word of an allowance call, keeping every other byte. */
export function withAllowanceAmount(data: string, amount: bigint): Hex {
  if (!decodeAllowanceCall(data)) throw new Error("Not an ERC-20 allowance call");
  if (amount < 0n || amount > UNLIMITED_ALLOWANCE) throw new Error("Allowance out of range");
  const body = stripHex(data)!;
  const word = amount.toString(16).padStart(64, "0");
  return `0x${body.slice(0, SPENDER_END)}${word}${body.slice(AMOUNT_END)}`;
}

/** The transaction with its allowance amount replaced; all other fields kept. */
export function editTransactionAllowance(
  tx: EvmTransactionPayload,
  amount: bigint,
): EvmTransactionPayload {
  return { ...tx, data: withAllowanceAmount(tx.data ?? "", amount) };
}

export function isUnlimitedAllowance(amount: bigint): boolean {
  return amount === UNLIMITED_ALLOWANCE;
}

/** Human-readable amount: "Unlimited", or units scaled by decimals when known. */
export function formatAllowance(
  amount: bigint,
  token?: { decimals?: number; symbol?: string },
): string {
  if (isUnlimitedAllowance(amount)) return "Unlimited";
  if (token?.decimals === undefined) return amount.toString();
  const value = formatUnits(amount, token.decimals);
  return token.symbol ? `${value} ${token.symbol}` : value;
}

/**
 * Parse a user-entered allowance. With known decimals the input is in whole
 * token units (e.g. "12.5"); otherwise it is an integer in base units.
 */
export function parseAllowanceInput(input: string, decimals?: number): bigint {
  const text = input.trim().replaceAll(",", "").replaceAll("_", "");
  if (!text) throw new Error("Enter an amount");
  let amount: bigint;
  if (decimals === undefined) {
    if (!/^\d+$/.test(text)) throw new Error("Enter a whole number");
    amount = BigInt(text);
  } else {
    if (!/^\d*\.?\d*$/.test(text) || text === ".") throw new Error("Enter a number");
    const fraction = text.split(".")[1] ?? "";
    if (fraction.length > decimals) {
      throw new Error(`At most ${decimals} decimal places`);
    }
    amount = parseUnits(text, decimals);
  }
  if (amount > UNLIMITED_ALLOWANCE) throw new Error("Amount is too large");
  return amount;
}

/**
 * The address that produced `signature` over the transaction described by
 * `tx`. Used to catch a signature made for a different version of a request
 * (for instance, before its allowance was edited).
 *
 * Does not use viem's recover functions: they load their crypto through a
 * dynamic `import()`, which browsers forbid in extension service workers.
 */
export async function recoverEvmTransactionSigner(
  tx: EvmTransactionPayload,
  chainId: string,
  signature: Hex,
): Promise<string> {
  const { r, s, yParity } = parseSignature(signature);
  const recoverable = new secp256k1.Signature(BigInt(r), BigInt(s), yParity);
  // EIP-2: nodes reject transaction signatures with a high `s`.
  if (recoverable.hasHighS()) throw new Error("Signature has a high s value");
  const hash = keccak256(serializeTransaction(evmSerializable(tx, chainId)));
  const publicKey = recoverable.recoverPublicKey(hexToBytes(hash));
  return publicKeyToAddress(`0x${publicKey.toHex(false)}`);
}
