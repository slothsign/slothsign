import { useMemo, useState } from "react";
import { Usb } from "lucide-react";
import { base64ToBytes, payloadToMessage } from "@slothsign/chain-solana";
import { Button } from "@/components/ui/button";
import { cancelRequest, trezorSign } from "@/webext/actions";
import { defaultPath } from "@/lib/derivation";
import { evmGasInfo, gasBlockedReason } from "@/lib/evm-gas";
import type { SignPendingRequest } from "@/lib/requests";
import type { WalletConfig } from "@/lib/types";

function solanaMessageText(request: SignPendingRequest): string | undefined {
  if (request.chain !== "solana" || request.signerRequest?.type !== "message") return undefined;
  const { message } = payloadToMessage(request.signerRequest.payload);
  return new TextDecoder().decode(base64ToBytes(message));
}

export function TrezorView({
  request,
  wallet,
}: {
  request: SignPendingRequest;
  wallet?: WalletConfig;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  const rawJson = useMemo(
    () => JSON.stringify(request.signerRequest, null, 2),
    [request.signerRequest],
  );

  const solanaMessage = useMemo(() => solanaMessageText(request), [request]);
  const gasBlocked = gasBlockedReason(evmGasInfo(request));

  async function sign() {
    if (pending) return;
    setPending(true);
    setError(undefined);
    try {
      const res = await trezorSign(request.id);
      if (!res.ok) throw new Error(res.error ?? "Trezor signing failed");
      // On success the background resolves the request and this window closes.
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPending(false);
    }
  }

  return (
    <div className="space-y-3">
      {solanaMessage !== undefined ? (
        <p className="max-h-48 overflow-auto rounded-md border border-border p-2 text-sm break-words whitespace-pre-wrap">
          {solanaMessage}
        </p>
      ) : null}
      <details className="rounded-md border border-border p-2">
        <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
          Raw data
        </summary>
        <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono text-xs leading-snug text-muted-foreground">
          {rawJson}
        </pre>
      </details>
      {gasBlocked ? (
        <div className="rounded-md border border-border px-3 py-2 text-sm text-muted-foreground">
          {gasBlocked}
        </div>
      ) : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      <Button
        size="lg"
        className="w-full"
        disabled={pending || gasBlocked !== undefined}
        onClick={() => void sign()}
      >
        <Usb className="size-4" />
        {pending ? "Waiting for Trezor…" : "Sign with Trezor"}
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        Check the request above, then confirm on your device · path{" "}
        <span className="font-mono">{wallet?.path || defaultPath(request.chain)}</span>
      </p>
      <Button variant="outline" className="w-full" onClick={() => cancelRequest(request.id)}>
        Cancel
      </Button>
    </div>
  );
}
