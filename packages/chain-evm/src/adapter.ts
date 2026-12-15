import type { SignerRequest } from "@slothsign/core";
import type { EvmMethod } from "./payload.ts";
import {
  messageToPayload,
  methodToRequestType,
  parseEvmTransaction,
  parseMessageParams,
  txToPayload,
  typedDataToPayload,
} from "./payload.ts";

export type EvmNativeRequest =
  | { method: "eth_sendTransaction"; params: [Record<string, unknown>] }
  | { method: "personal_sign"; params: [string, string] }
  | { method: "eth_signTypedData_v4"; params: [string, string] };

/**
 * Convert a native EIP-1193 signing request into the unified SignerRequest.
 */
export function evmRequestToSignerRequest(
  method: EvmMethod,
  params: unknown[],
  chainId: string,
): SignerRequest {
  let address: string;
  let payload: string;

  switch (method) {
    case "eth_sendTransaction": {
      const tx = parseEvmTransaction(params[0]);
      address = tx.from;
      payload = txToPayload(tx);
      break;
    }
    case "personal_sign": {
      const [message, signer] = parseMessageParams(method, params);
      address = signer;
      payload = messageToPayload(message, signer);
      break;
    }
    case "eth_signTypedData_v4": {
      const [signer, typedData] = parseMessageParams(method, params);
      address = signer;
      payload = typedDataToPayload(signer, JSON.parse(typedData));
      break;
    }
  }

  return {
    version: 1,
    chain: "ethereum",
    chainId,
    address,
    type: methodToRequestType(method),
    payload,
  };
}

/**
 * Convert a SignerRequest back into a native EIP-1193 request (for replay/display).
 */
export function signerRequestToEvmRequest(request: SignerRequest): EvmNativeRequest {
  if (request.chain !== "ethereum") throw new Error("Not an EVM request");
  const { payload } = request;
  switch (request.type) {
    case "transaction": {
      const tx = JSON.parse(payload) as Record<string, unknown>;
      return { method: "eth_sendTransaction", params: [tx] };
    }
    case "message": {
      const { message, address } = JSON.parse(payload) as { message: string; address: string };
      return { method: "personal_sign", params: [message, address] };
    }
    case "typedData": {
      const { address, typedData } = JSON.parse(payload) as {
        address: string;
        typedData: Record<string, unknown>;
      };
      return { method: "eth_signTypedData_v4", params: [address, JSON.stringify(typedData)] };
    }
  }
}
