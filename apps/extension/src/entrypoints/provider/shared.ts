import * as z from "zod/mini";
import slothSvg from "@/assets/sloth.svg?raw";

// This code runs in the page's MAIN world and must be fully self-contained
// (crxjs builds it as a single IIFE: no code splitting, no dynamic import).
// Every page loads it, so it uses the small zod/mini build rather than the
// schemas from @/lib, which pull in all of zod.

// Compiling schemas needs eval, which pages with a strict CSP would report.
z.config({ jitless: true });

export const WINDOW_CHANNEL = "slothsign";

export const ICON = `data:image/svg+xml;base64,${btoa(slothSvg)}`;

export interface WindowRequest {
  channel: string;
  id: string;
  type:
    | "sign"
    | "accounts"
    | "connect"
    | "disconnect"
    | "chainId"
    | "switchChain"
    | "rpc"
    | "rpcConfig";
  chain: "ethereum" | "solana";
  method?: string;
  params?: unknown[];
}

const WindowResponseSchema = z.object({
  channel: z.literal(WINDOW_CHANNEL),
  id: z.string(),
  ok: z.boolean(),
  result: z.optional(z.unknown()),
  error: z.optional(
    z.object({
      code: z.optional(z.number()),
      message: z.optional(z.string()),
      data: z.optional(z.unknown()),
    }),
  ),
});

export type WindowResponse = z.infer<typeof WindowResponseSchema>;

const WindowNotificationSchema = z.object({
  channel: z.literal(WINDOW_CHANNEL),
  type: z.enum(["chainChanged", "accountsChanged", "disconnected"]),
  chain: z.optional(z.string()),
  chainId: z.optional(z.string()),
  accounts: z.optional(z.array(z.string())),
});

export type WindowNotification = z.infer<typeof WindowNotificationSchema>;

export function isWindowResponse(data: unknown): data is WindowResponse {
  return WindowResponseSchema.safeParse(data).success;
}

export function isWindowNotification(data: unknown): data is WindowNotification {
  return WindowNotificationSchema.safeParse(data).success;
}

export function postToBridge(request: WindowRequest): void {
  window.postMessage(request, "*");
}

export function bridgeRequest<T>(
  type:
    | "sign"
    | "accounts"
    | "connect"
    | "disconnect"
    | "chainId"
    | "switchChain"
    | "rpc"
    | "rpcConfig",
  chain: "ethereum" | "solana",
  method?: string,
  params?: unknown[],
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = crypto.randomUUID();
    const handler = (event: MessageEvent) => {
      if (event.source !== window) return;
      if (!isWindowResponse(event.data)) return;
      if (event.data.id !== id) return;
      window.removeEventListener("message", handler);
      if (event.data.ok) resolve(event.data.result as T);
      else reject(bridgeError(event.data.error));
    };
    window.addEventListener("message", handler);
    postToBridge({ channel: WINDOW_CHANNEL, id, type, chain, method, params });
  });
}

function bridgeError(
  error: { code?: number; message?: string; data?: unknown } | undefined,
): Error {
  const err = new Error(error?.message ?? "SlothSign: request failed");
  if (error?.code != null) (err as { code?: number }).code = error.code;
  if (error?.data !== undefined) (err as { data?: unknown }).data = error.data;
  return err;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
