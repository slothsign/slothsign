import { describe, expect, test } from "bun:test";
import { decodeFunctionData, encodeFunctionData, erc20Abi, maxUint256, parseAbi } from "viem";
import type { SignerRequest } from "@slothsign/core";
import {
  decodeAllowanceCall,
  editTransactionAllowance,
  formatAllowance,
  parseAllowanceInput,
  recoverEvmTransactionSigner,
  UNLIMITED_ALLOWANCE,
  withAllowanceAmount,
} from "./allowance.ts";
import { renderEvmRequest } from "./render.ts";
import { serializeSignedEvmTransaction } from "./serialize.ts";
import { signEvmSignature, type PrivateKey } from "./signer.ts";

const SPENDER = "0x000000000022d473030f116ddee9f6b43ac78ba3";
const privateKey =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as PrivateKey;
const ADDRESS = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";

const approveData = (amount: bigint) =>
  encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [SPENDER, amount] });

const increaseAbi = parseAbi(["function increaseAllowance(address spender, uint256 added)"]);

describe("decodeAllowanceCall", () => {
  test("recognizes an unlimited approve", () => {
    expect(decodeAllowanceCall(approveData(maxUint256))).toEqual({
      method: "approve",
      spender: SPENDER,
      amount: maxUint256,
    });
  });

  test("recognizes increaseAllowance", () => {
    const data = encodeFunctionData({
      abi: increaseAbi,
      functionName: "increaseAllowance",
      args: [SPENDER, 5n],
    });
    expect(decodeAllowanceCall(data)?.method).toBe("increaseAllowance");
    expect(decodeAllowanceCall(data)?.amount).toBe(5n);
  });

  test("accepts trailing bytes", () => {
    expect(decodeAllowanceCall(`${approveData(1n)}deadbeef`)?.amount).toBe(1n);
  });

  test("rejects other calls and malformed data", () => {
    const transfer = encodeFunctionData({
      abi: erc20Abi,
      functionName: "transfer",
      args: [SPENDER, 1n],
    });
    expect(decodeAllowanceCall(transfer)).toBeUndefined();
    expect(decodeAllowanceCall(approveData(1n).slice(0, -2))).toBeUndefined();
    expect(decodeAllowanceCall(`${approveData(1n)}0`)).toBeUndefined();
    expect(decodeAllowanceCall(undefined)).toBeUndefined();
    expect(decodeAllowanceCall("0x")).toBeUndefined();
    // A spender word with non-zero padding is not a valid address.
    const dirty = `0x095ea7b3${"f".repeat(64)}${"0".repeat(64)}`;
    expect(decodeAllowanceCall(dirty)).toBeUndefined();
  });
});

describe("withAllowanceAmount", () => {
  test("re-encodes the amount and nothing else", () => {
    const edited = withAllowanceAmount(approveData(maxUint256), 1_000_000n);
    expect(edited).toBe(approveData(1_000_000n));
    const decoded = decodeFunctionData({ abi: erc20Abi, data: edited });
    expect(decoded.functionName).toBe("approve");
    expect(decoded.args).toEqual([expect.stringMatching(/^0x/i), 1_000_000n]);
  });

  test("keeps trailing bytes", () => {
    expect(withAllowanceAmount(`${approveData(maxUint256)}cafe`, 0n)).toBe(
      `${approveData(0n)}cafe`,
    );
  });

  test("rejects non-allowance data and out-of-range amounts", () => {
    expect(() => withAllowanceAmount("0x1234", 1n)).toThrow();
    expect(() => withAllowanceAmount(approveData(1n), -1n)).toThrow();
    expect(() => withAllowanceAmount(approveData(1n), maxUint256 + 1n)).toThrow();
  });
});

describe("editTransactionAllowance", () => {
  test("only replaces the data field", () => {
    const tx = {
      from: ADDRESS,
      to: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
      data: approveData(maxUint256),
      nonce: "0x1",
      gas: "0x10000",
    };
    expect(editTransactionAllowance(tx, 42n)).toEqual({ ...tx, data: approveData(42n) });
  });
});

describe("formatAllowance / parseAllowanceInput", () => {
  test("formats unlimited and scaled amounts", () => {
    expect(formatAllowance(UNLIMITED_ALLOWANCE, { decimals: 6, symbol: "USDC" })).toBe("Unlimited");
    expect(formatAllowance(12_500_000n, { decimals: 6, symbol: "USDC" })).toBe("12.5 USDC");
    expect(formatAllowance(12_500_000n, { decimals: 6 })).toBe("12.5");
    expect(formatAllowance(12_500_000n)).toBe("12500000");
  });

  test("parses whole token units with decimals", () => {
    expect(parseAllowanceInput("12.5", 6)).toBe(12_500_000n);
    expect(parseAllowanceInput("1,000", 6)).toBe(1_000_000_000n);
    expect(parseAllowanceInput(".5", 2)).toBe(50n);
    expect(parseAllowanceInput("0", 18)).toBe(0n);
  });

  test("parses base units without decimals", () => {
    expect(parseAllowanceInput("123456")).toBe(123456n);
    expect(() => parseAllowanceInput("1.5")).toThrow();
  });

  test("rejects bad input", () => {
    expect(() => parseAllowanceInput("", 6)).toThrow();
    expect(() => parseAllowanceInput("abc", 6)).toThrow();
    expect(() => parseAllowanceInput("-1", 6)).toThrow();
    expect(() => parseAllowanceInput("1.1234567", 6)).toThrow();
    expect(() => parseAllowanceInput((maxUint256 + 1n).toString())).toThrow();
  });
});

describe("renderEvmRequest allowance", () => {
  test("surfaces the allowance call", () => {
    const request: SignerRequest = {
      version: 1,
      chain: "ethereum",
      chainId: "1",
      address: ADDRESS,
      type: "transaction",
      payload: JSON.stringify({ from: ADDRESS, to: SPENDER, data: approveData(maxUint256) }),
    };
    expect(renderEvmRequest(request).intent?.allowance).toEqual({
      method: "approve",
      spender: SPENDER,
      amount: maxUint256.toString(),
    });
  });
});

describe("recoverEvmTransactionSigner", () => {
  const tx = {
    from: ADDRESS,
    to: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
    data: approveData(maxUint256),
    nonce: "0x1",
    gas: "0x10000",
    maxFeePerGas: "0x3b9aca00",
    maxPriorityFeePerGas: "0x1",
  };

  test("recovers the signer of the signed transaction", async () => {
    const signature = await signEvmSignature(privateKey, tx, "1");
    const signer = await recoverEvmTransactionSigner(tx, "1", signature);
    expect(signer.toLowerCase()).toBe(ADDRESS.toLowerCase());
  });

  // Trezor signatures end in a bare y-parity byte instead of 27/28.
  test.each(["legacy", "eip1559"])("accepts a bare y-parity on %s transactions", async (type) => {
    const { maxFeePerGas, maxPriorityFeePerGas, ...rest } = tx;
    const fees =
      type === "legacy" ? { gasPrice: "0x3b9aca00" } : { maxFeePerGas, maxPriorityFeePerGas };
    const parities = new Set<string>();
    for (let nonce = 1; nonce <= 16; nonce++) {
      const candidate = { ...rest, ...fees, nonce: `0x${nonce.toString(16)}` };
      const signature = await signEvmSignature(privateKey, candidate, "0x2105");
      const parity = signature.endsWith("1b") ? "00" : "01";
      parities.add(parity);
      const bare = `${signature.slice(0, -2)}${parity}` as `0x${string}`;
      const signer = await recoverEvmTransactionSigner(candidate, "0x2105", bare);
      expect(signer.toLowerCase()).toBe(ADDRESS.toLowerCase());
      expect(serializeSignedEvmTransaction(candidate, "0x2105", bare)).toBe(
        serializeSignedEvmTransaction(candidate, "0x2105", signature),
      );
    }
    expect(parities.size).toBe(2);
  });

  test("rejects a high s value", async () => {
    const signature = await signEvmSignature(privateKey, tx, "1");
    const order = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
    const highS = (order - BigInt(`0x${signature.slice(66, 130)}`)).toString(16).padStart(64, "0");
    const flipped = signature.endsWith("1b") ? "1c" : "1b";
    const malleated = `${signature.slice(0, 66)}${highS}${flipped}` as `0x${string}`;
    expect(recoverEvmTransactionSigner(tx, "1", malleated)).rejects.toThrow("high s");
  });

  test("a signature over the unedited transaction does not match the edited one", async () => {
    const signature = await signEvmSignature(privateKey, tx, "1");
    const edited = editTransactionAllowance(tx, 1n);
    const signer = await recoverEvmTransactionSigner(edited, "1", signature);
    expect(signer.toLowerCase()).not.toBe(ADDRESS.toLowerCase());
  });
});
