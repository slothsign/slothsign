import {
  base64ToBytes,
  broadcastTransaction,
  bytesToBase64,
  extractSignature,
  payloadToTransactionBytes,
  solanaRequestToSignerRequest,
  type SolanaBroadcastOptions,
} from "@slothsign/chain-solana";
import type { SignerRequest } from "@slothsign/core";
import type { SignPendingRequest } from "../../../lib/requests.ts";
import { signedSolanaMessage, signedSolanaTransaction } from "../../../lib/solana-result.ts";
import { readRpcUrls, SOLANA_RPC_KEY } from "../../../webext/storage.ts";
import { registerMethod } from "./registry.ts";

registerMethod("solana", "signTransaction", {
  toSignerRequest: transactionRequest,
  finalize: async (request, signature) =>
    bytesToBase64(await signedTransaction(request, signature)),
});

registerMethod("solana", "signAndSendTransaction", {
  async assertReady() {
    if (!(await readRpcUrls())[SOLANA_RPC_KEY]) {
      throw new Error(
        "SlothSign: no custom Solana RPC endpoint configured; signAndSendTransaction is disabled",
      );
    }
  },
  toSignerRequest: transactionRequest,
  finalize: async (request, signature) =>
    sendSolanaTransaction(request, await signedTransaction(request, signature)),
});

registerMethod("solana", "signOffchainMessage", {
  toSignerRequest(params) {
    const [publicKey, input] = params as [string, { message: string }];
    return solanaRequestToSignerRequest("signOffchainMessage", {
      publicKey,
      message: base64ToBytes(input.message),
    });
  },
  finalize: async (request, signature) =>
    signedSolanaMessage(request.signerRequest.payload, signature, request.address),
});

function transactionRequest(params: unknown[]): SignerRequest {
  const [publicKey, input] = params as [string, { transaction: string }];
  return solanaRequestToSignerRequest("signTransaction", {
    publicKey,
    transaction: base64ToBytes(input.transaction),
  });
}

function signedTransaction(request: SignPendingRequest, signature: string): Promise<Uint8Array> {
  return signedSolanaTransaction(
    request.signer,
    payloadToTransactionBytes(request.signerRequest.payload),
    base64ToBytes(signature),
    request.address,
  );
}

/** Broadcast a signed Solana transaction and return its base64 signature. */
async function sendSolanaTransaction(
  request: SignPendingRequest,
  signed: Uint8Array,
): Promise<string> {
  const rpcUrls = await readRpcUrls();
  // assertReady only lets requests through while an endpoint is configured.
  await broadcastTransaction(
    rpcUrls[SOLANA_RPC_KEY]!,
    signed,
    readSolanaSendOptions(request.params),
  );
  return bytesToBase64(extractSignature(signed));
}

function readSolanaSendOptions(params: unknown[]): SolanaBroadcastOptions | undefined {
  const input = params[1] as { options?: Record<string, unknown> } | undefined;
  const options = input?.options;
  if (typeof options !== "object" || options === null) return undefined;
  const commitment = options.commitment ?? options.preflightCommitment;
  return {
    ...(typeof commitment === "string"
      ? { commitment: commitment as SolanaBroadcastOptions["commitment"] }
      : {}),
    ...(typeof options.skipPreflight === "boolean" ? { skipPreflight: options.skipPreflight } : {}),
    ...(typeof options.maxRetries === "number" ? { maxRetries: options.maxRetries } : {}),
  };
}
