import type { Chain, SignerRequest } from "@slothsign/core";
import type { EvmGasState, SignPendingRequest } from "../../../lib/requests.ts";

/** Everything the background needs to know about one signing method. */
export interface MethodHandler {
  /** Throw if the method cannot be completed right now. Runs before the user is asked to sign. */
  assertReady?(): Promise<void>;
  /** Fill in what the dApp left out, before the request is shown. */
  prepare?(
    params: unknown[],
    chainId: string,
  ): Promise<{ params: unknown[]; gas?: EvmGasState | undefined }>;
  toSignerRequest(params: unknown[], chainId: string): SignerRequest;
  /** Start background work for a request that was just stored. */
  onCreated?(request: SignPendingRequest): void;
  /** Throw if the signature is not for the request as it stands now. */
  verify?(request: SignPendingRequest, signature: string): Promise<void>;
  /** Turn the signature into the value the dApp receives. */
  finalize(request: SignPendingRequest, signature: string): Promise<unknown>;
}

const handlers = new Map<string, MethodHandler>();

export function registerMethod(chain: Chain, method: string, handler: MethodHandler): void {
  handlers.set(`${chain}:${method}`, handler);
}

export function methodHandler(chain: Chain, method: string): MethodHandler {
  const handler = handlers.get(`${chain}:${method}`);
  if (!handler) throw new Error(`SlothSign: unsupported method ${method}`);
  return handler;
}
