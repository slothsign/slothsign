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
import { z } from "zod";
import type { SignPendingRequest } from "../../../lib/requests.ts";
import { signedSolanaMessage, signedSolanaTransaction } from "../../../lib/solana-result.ts";
import { readRpcUrls, SOLANA_RPC_KEY } from "../../../webext/storage.ts";
import { registerMethod } from "./registry.ts";

const CommitmentSchema = z.enum(["processed", "confirmed", "finalized"]).optional();

/** Send options are only hints from the dApp, so invalid ones are ignored. */
const SendInputSchema = z.object({
  options: z
    .object({
      commitment: CommitmentSchema.catch(undefined),
      preflightCommitment: CommitmentSchema.catch(undefined),
      skipPreflight: z.boolean().optional().catch(undefined),
      maxRetries: z.int().optional().catch(undefined),
    })
    .catch({}),
});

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

function readSolanaSendOptions(params: unknown[]): SolanaBroadcastOptions {
  const { commitment, preflightCommitment, ...options } = SendInputSchema.parse(params[1]).options;
  return { ...options, commitment: commitment ?? preflightCommitment };
}
