import { encodeRequest } from "@slothsign/core";
import {
  decodeAllowanceCall,
  editTransactionAllowance,
  payloadToTx,
  txToPayload,
} from "@slothsign/chain-evm";
import { createPublicClient, erc20Abi, http, type Address } from "viem";
import { getEvmChain, getEvmRpcUrl } from "../lib/evmChains.ts";
import { log } from "../lib/log.ts";
import type { RequestPatch, SignPendingRequest } from "../lib/requests.ts";
import { getRequest, updateRequest } from "./request-store.ts";
import { refreshEvmGas } from "./evm-gas.ts";
import { readRpcUrls } from "./storage.ts";

/** The ERC-20 allowance call carried by a pending request, if any. */
export function allowanceTarget(
  request: SignPendingRequest,
): { token: string; amount: bigint } | undefined {
  if (request.chain !== "ethereum" || request.signerRequest?.type !== "transaction") {
    return undefined;
  }
  try {
    const tx = payloadToTx(request.signerRequest.payload);
    const call = decodeAllowanceCall(tx.data);
    return call && tx.to ? { token: tx.to, amount: call.amount } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Read the token's decimals and symbol so the allowance can be shown and
 * edited in whole units. Failures leave the amount in base units.
 */
export async function fetchAllowanceToken(id: string): Promise<void> {
  const request = await getRequest(id);
  if (!request || request.kind !== "sign") return;
  const target = allowanceTarget(request);
  if (!target) return;
  const chain = getEvmChain(request.signerRequest!.chainId);
  const url = chain ? getEvmRpcUrl(chain, await readRpcUrls()) : undefined;
  if (!chain || !url) return;
  await updateRequest(id, { token: { fetching: true } });
  const client = createPublicClient({ chain, transport: http(url) });
  const address = target.token as Address;
  const [decimals, symbol] = await Promise.allSettled([
    client.readContract({ address, abi: erc20Abi, functionName: "decimals" }),
    client.readContract({ address, abi: erc20Abi, functionName: "symbol" }),
  ]);
  if (decimals.status === "rejected") log?.warn("token decimals lookup failed:", decimals.reason);
  await updateRequest(id, {
    token: {
      fetching: false,
      ...(decimals.status === "fulfilled" && decimals.value <= 255
        ? { decimals: Number(decimals.value) }
        : {}),
      ...(symbol.status === "fulfilled" && typeof symbol.value === "string"
        ? { symbol: symbol.value.slice(0, 16) }
        : {}),
    },
  });
}

/**
 * Rewrite the allowance amount of a pending ERC-20 approval, provided the
 * contract was recognized as a token. Only the amount
 * word of the calldata changes; the QR transport is rebuilt so every signer
 * path signs the edited transaction. A gas limit SlothSign estimated is
 * re-estimated for the new calldata; one the dApp supplied is kept.
 */
export async function setEvmAllowance(
  id: string,
  amount: bigint,
): Promise<{ ok: boolean; error?: string }> {
  const request = await getRequest(id);
  if (!request || request.kind !== "sign" || request.status !== "pending") {
    return { ok: false, error: "Request not found" };
  }
  const signerRequest = request.signerRequest;
  if (!signerRequest || !allowanceTarget(request)) {
    return { ok: false, error: "This request has no editable allowance" };
  }
  // The selector alone does not make a contract a token: ERC-721's
  // approve(address,uint256) shares it, with a token id as the argument.
  // Only edit when the contract answered decimals(), as ERC-20 tokens do.
  if (request.token?.decimals === undefined) {
    return { ok: false, error: "This contract is not recognized as a token" };
  }
  const tx = editTransactionAllowance(payloadToTx(signerRequest.payload), amount);
  const nextRequest = { ...signerRequest, payload: txToPayload(tx) };
  const patch: RequestPatch = { signerRequest: nextRequest };
  if (request.signer === "keystone-qr" || request.signer === "address-qr") {
    patch.transport = encodeRequest(nextRequest);
  }
  await updateRequest(id, patch);
  if (request.gas?.source === "estimated") void refreshEvmGas(id);
  return { ok: true };
}
