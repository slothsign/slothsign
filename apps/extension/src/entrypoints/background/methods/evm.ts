import {
  evmRequestToSignerRequest,
  payloadToTx,
  recoverEvmTransactionSigner,
  serializeSignedEvmTransaction,
} from "@slothsign/chain-evm";
import { createPublicClient, createWalletClient, http, toHex, type Hex } from "viem";
import { evmGasStateFor } from "../../../lib/evm-gas.ts";
import { getEvmChain, getEvmRpcUrl } from "../../../lib/evmChains.ts";
import { log } from "../../../lib/log.ts";
import type { SignPendingRequest } from "../../../lib/requests.ts";
import { fetchAllowanceToken } from "../../../webext/evm-allowance.ts";
import { refreshEvmGas } from "../../../webext/evm-gas.ts";
import { readRpcUrls } from "../../../webext/storage.ts";
import { registerMethod } from "./registry.ts";

registerMethod("ethereum", "eth_sendTransaction", {
  async prepare(params, chainId) {
    const prepared = await prepareEvmTxParams(params, chainId);
    return { params: prepared, gas: evmGasStateFor(prepared) };
  },
  toSignerRequest: (params, chainId) =>
    evmRequestToSignerRequest("eth_sendTransaction", params, chainId),
  onCreated(request) {
    if (request.gas?.fetching) void refreshEvmGas(request.id);
    void fetchAllowanceToken(request.id).catch(() => undefined);
  },
  verify: assertEvmTransactionSignature,
  finalize: sendEvmTransaction,
});

for (const method of ["personal_sign", "eth_signTypedData_v4"] as const) {
  registerMethod("ethereum", method, {
    toSignerRequest: (params, chainId) => evmRequestToSignerRequest(method, params, chainId),
    finalize: async (_request, signature) => signature,
  });
}

/**
 * Reject an EVM transaction signature that was not made by the request's
 * address over the transaction as it stands now — for instance a signature
 * produced before the allowance was edited.
 */
async function assertEvmTransactionSignature(
  request: SignPendingRequest,
  signature: string,
): Promise<void> {
  const { chainId, payload } = request.signerRequest;
  let signer: string;
  try {
    signer = await recoverEvmTransactionSigner(payloadToTx(payload), chainId, signature as Hex);
  } catch (error) {
    log?.error("transaction signature recovery failed:", error, {
      signer: request.signer,
      signature,
      chainId,
      payload,
    });
    throw new Error("SlothSign: invalid transaction signature");
  }
  if (signer.toLowerCase() !== request.address.toLowerCase()) {
    log?.error("transaction signature address mismatch:", {
      signer: request.signer,
      signature,
      recovered: signer,
      expected: request.address,
      chainId,
      payload,
    });
    throw new Error(
      "This signature does not match the current transaction. Sign the request shown here again.",
    );
  }
}

/** Broadcast an EVM transaction and return its hash. */
async function sendEvmTransaction(request: SignPendingRequest, signature: string): Promise<Hex> {
  const { chainId, payload } = request.signerRequest;
  const chain = getEvmChain(chainId);
  const url = chain && getEvmRpcUrl(chain, await readRpcUrls());
  if (!url) throw new Error("SlothSign: no RPC endpoint for this chain");
  return createWalletClient({ chain, transport: http(url) }).sendRawTransaction({
    serializedTransaction: serializeSignedEvmTransaction(
      payloadToTx(payload),
      chainId,
      signature as Hex,
    ),
  });
}

/**
 * Fill missing nonce and gas fees on an eth_sendTransaction request before it
 * is shown to the signer, so the signature is produced with the correct nonce.
 */
async function prepareEvmTxParams(params: unknown[], chainId: string): Promise<unknown[]> {
  const tx = params[0];
  if (typeof tx !== "object" || tx === null) return params;
  const record = tx as Record<string, unknown>;
  if (typeof record.from !== "string" || (record.nonce && record.gasPrice)) {
    return params;
  }
  const chain = getEvmChain(chainId);
  const rpcUrls = await readRpcUrls();
  const url = chain ? getEvmRpcUrl(chain, rpcUrls) : undefined;
  if (!url) return params;
  const client = createPublicClient({ chain, transport: http(url) });
  const next = { ...record };
  try {
    if (!next.nonce) {
      const nonce = await client.getTransactionCount({
        address: record.from as `0x${string}`,
        blockTag: "pending",
      });
      next.nonce = toHex(nonce);
    }
    if (!next.gasPrice && !next.maxFeePerGas) {
      const fees = await client.estimateFeesPerGas();
      if (fees.maxFeePerGas !== undefined) {
        next.maxFeePerGas = toHex(fees.maxFeePerGas);
        next.maxPriorityFeePerGas = toHex(fees.maxPriorityFeePerGas);
      } else if (fees.gasPrice !== undefined) {
        next.gasPrice = toHex(fees.gasPrice);
      }
    }
  } catch (e) {
    log?.error("prepareEvmTxParams failed:", e);
    return params;
  }
  return [next, ...params.slice(1)];
}
