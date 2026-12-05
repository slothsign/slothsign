import { useState } from "react";
import { CheckIcon, PencilIcon, RotateCcw, XIcon } from "lucide-react";
import {
  decodeAllowanceCall,
  formatAllowance,
  isUnlimitedAllowance,
  parseAllowanceInput,
  UNLIMITED_ALLOWANCE,
} from "@slothsign/chain-evm";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { setAllowance } from "@/webext/actions";
import type { SignPendingRequest } from "@/lib/requests";

/** The allowance the dApp originally asked for, from the untouched params. */
function requestedAmount(request: SignPendingRequest): bigint | undefined {
  const tx = request.params[0] as { data?: unknown } | undefined;
  return typeof tx?.data === "string" ? decodeAllowanceCall(tx.data)?.amount : undefined;
}

/**
 * The amount of an approve / increaseAllowance call, shown and entered in the
 * token's base units with its human-readable reading (e.g. "1.23 USDC") at the
 * top right. It is editable only once
 * the contract has been recognized as a token (it reported its decimals);
 * otherwise the raw value is shown read-only, since the same call shape is
 * also used by NFT approvals and arbitrary contracts.
 */
export function AllowanceEditor({
  request,
  amount,
}: {
  request: SignPendingRequest;
  amount: bigint;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const token = request.token;
  const decimals = token?.decimals;
  const editable = decimals !== undefined;
  const requested = requestedAmount(request);
  const original = requested !== undefined && requested !== amount ? requested : undefined;
  const edited = original !== undefined;

  async function apply(next: bigint) {
    setBusy(true);
    setError(undefined);
    try {
      const res = await setAllowance(request.id, next);
      if (!res.ok) throw new Error(res.error ?? "Could not change the amount");
      setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function startEditing() {
    if (!editable) return;
    setDraft(amount.toString());
    setError(undefined);
    setEditing(true);
  }

  function save() {
    if (!editable) return;
    let next: bigint;
    try {
      next = parseAllowanceInput(draft);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return;
    }
    void apply(next);
  }

  // Live human-readable reading of the raw draft, e.g. "1.23 USDC".
  let preview: { text: string; invalid?: boolean } | undefined;
  if (editing && draft.trim()) {
    try {
      preview = { text: formatAllowance(parseAllowanceInput(draft), token) };
    } catch {
      preview = { text: "Invalid amount", invalid: true };
    }
  }

  if (!editing) {
    const unlimited = isUnlimitedAllowance(amount);
    return (
      <div className="space-y-0.5">
        {editable ? (
          <div
            className={`text-right text-xs ${unlimited ? "font-medium text-destructive" : "text-muted-foreground"}`}
          >
            {formatAllowance(amount, token)}
          </div>
        ) : null}
        <div className="flex items-start gap-1">
          <span
            className={`min-w-0 flex-1 break-all font-mono ${unlimited ? "text-destructive" : ""}`}
          >
            {amount.toString()}
          </span>
          {edited ? <Badge variant="secondary">edited</Badge> : null}
          {editable ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Edit amount"
              title="Edit amount"
              disabled={busy}
              onClick={startEditing}
            >
              <PencilIcon />
            </Button>
          ) : null}
          {original !== undefined ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Restore requested amount"
              title="Restore requested amount"
              disabled={busy}
              onClick={() => void apply(original)}
            >
              <RotateCcw />
            </Button>
          ) : null}
        </div>
        {original !== undefined ? (
          <p className="text-xs text-muted-foreground">
            Requested: {formatAllowance(original, token)}
          </p>
        ) : null}
        {!editable && !token?.fetching ? (
          <p className="text-xs text-muted-foreground">
            This contract is not recognized as a token, so the amount can't be changed.
          </p>
        ) : null}
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
      </div>
    );
  }

  return (
    <form
      className="space-y-1"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="flex min-h-4 items-center justify-end gap-2 text-xs">
        <Button
          type="button"
          variant="link"
          disabled={busy}
          className="h-auto p-0 text-xs"
          onClick={() => {
            setDraft(UNLIMITED_ALLOWANCE.toString());
            setError(undefined);
          }}
        >
          Set to unlimited
        </Button>
        <span
          aria-live="polite"
          className={preview?.invalid ? "text-destructive" : "text-muted-foreground"}
        >
          {preview?.text}
        </span>
      </div>
      <div className="flex items-center gap-1">
        <Input
          autoFocus
          inputMode="numeric"
          aria-label="Amount"
          placeholder="Amount"
          value={draft}
          disabled={busy}
          className="h-7 font-mono text-sm"
          onChange={(e) => {
            setDraft(e.target.value);
            setError(undefined);
          }}
        />
        <Button type="submit" variant="ghost" size="icon-xs" aria-label="Save" disabled={busy}>
          <CheckIcon />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Cancel"
          disabled={busy}
          onClick={() => setEditing(false)}
        >
          <XIcon />
        </Button>
      </div>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </form>
  );
}
