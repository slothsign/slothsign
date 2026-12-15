import type { Hex, TransactionSerializable } from "viem";
import { parseSignature, serializeTransaction } from "viem";
import type { EvmTransactionPayload } from "./payload.ts";

export function evmSerializable(
  tx: EvmTransactionPayload,
  chainId: string,
): TransactionSerializable {
  const typed = isTypedTransaction(tx);
  const base = {
    chainId: Number(BigInt(chainId)),
    nonce: numField(tx.nonce),
    gas: numField(tx.gas ?? tx.gasLimit),
    to: hexField(tx.to),
    value: numField(tx.value) ?? 0n,
    data: hexField(tx.data, "0x0"),
  };
  return (
    typed
      ? {
          ...base,
          type: "eip1559",
          maxFeePerGas: numField(tx.maxFeePerGas),
          maxPriorityFeePerGas: numField(tx.maxPriorityFeePerGas),
        }
      : {
          ...base,
          type: "legacy",
          gasPrice: numField(tx.gasPrice),
        }
  ) as TransactionSerializable;
}

export function serializeEvmTransaction(tx: EvmTransactionPayload, chainId: string): string {
  return serializeTransaction(evmSerializable(tx, chainId)).slice(2);
}

/**
 * Combine a transaction with its detached 65-byte signature into the raw
 * signed transaction. The recovery byte may be a bare y-parity (0/1) or 27/28:
 * viem needs `v` to serialize legacy transactions but leaves it out when
 * parsing a bare y-parity, so it is always filled in here.
 */
export function serializeSignedEvmTransaction(
  tx: EvmTransactionPayload,
  chainId: string,
  signature: Hex,
): Hex {
  const { r, s, yParity } = parseSignature(signature);
  return serializeTransaction(evmSerializable(tx, chainId), {
    r,
    s,
    yParity,
    v: yParity === 0 ? 27n : 28n,
  });
}

export function isTypedTransaction(tx: EvmTransactionPayload): boolean {
  if (tx.type === "0x2" || tx.type === "0x02") return true;
  if (tx.type === "0x0" || tx.type === "0x1" || tx.type === "0x00" || tx.type === "0x01") {
    return false;
  }
  return tx.maxFeePerGas !== undefined || tx.maxPriorityFeePerGas !== undefined;
}

/**
 * Reject incomplete transactions before signing or broadcasting. The offline
 * signer cannot fill missing fields, so a missing gas limit, nonce, or fee
 * set would produce a valid signature over an unbroadcastable transaction.
 * `to` stays optional (contract creation).
 */
export function assertSignableEvmTransaction(tx: EvmTransactionPayload): void {
  const missing: string[] = [];
  if (!tx.nonce) missing.push("nonce");
  if (!tx.gas && !tx.gasLimit) missing.push("gas");
  if (isTypedTransaction(tx)) {
    if (!tx.maxFeePerGas) missing.push("maxFeePerGas");
    if (!tx.maxPriorityFeePerGas) missing.push("maxPriorityFeePerGas");
  } else if (!tx.gasPrice) {
    missing.push("gasPrice");
  }
  if (missing.length > 0) {
    throw new Error(`Incomplete EVM transaction: missing ${missing.join(", ")}`);
  }
}

export function numField(value: string | undefined): bigint | undefined {
  if (!value) return undefined;
  return BigInt(value.startsWith("0x") ? value : `0x${value}`);
}

export function hexField(value: string | undefined, fallback?: string): Hex | undefined {
  if (!value) return fallback as Hex | undefined;
  return value.startsWith("0x") ? (value as Hex) : (`0x${value}` as Hex);
}
