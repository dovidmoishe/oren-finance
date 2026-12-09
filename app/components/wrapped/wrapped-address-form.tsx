"use client";

import { FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { parseSolanaAddress } from "@/lib/solana-address";

/** Paste a Solana address and open its Wrapped. No wallet connection. */
export function WrappedAddressForm({
  onLookup,
  error,
  disabled,
}: {
  onLookup: (address: string) => void;
  error?: string;
  disabled?: boolean;
}) {
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);
  const message = invalid ? "That doesn't look like a Solana address." : error;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const address = parseSolanaAddress(value);
    if (!address) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    onLookup(address);
  };

  return (
    <form className="mt-5 w-full max-w-[440px] at-most-1023:mx-auto" onSubmit={submit}>
      <label className="text-[13px] text-valley-muted" htmlFor="wrapped-address">
        Or paste a Solana address
      </label>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <input
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          className="min-h-11 min-w-0 flex-1 rounded-[10px] bg-white/85 px-4 font-mono text-[14px] text-valley-ink shadow-[0_0_0_1px_rgb(40_30_20/.1)] outline-none placeholder:text-valley-muted/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          disabled={disabled}
          id="wrapped-address"
          inputMode="text"
          name="address"
          onChange={(event) => {
            setValue(event.target.value);
            setInvalid(false);
          }}
          placeholder="Address"
          spellCheck={false}
          value={value}
        />
        <Button disabled={disabled} size="xl" type="submit" variant="secondary">
          View Wrapped
        </Button>
      </div>
      <p className="mt-2 text-[12.5px] leading-[1.5] text-valley-muted">
        No wallet to connect. Three different addresses a day from this network. Opening one again doesn&apos;t use another.
      </p>
      {message ? (
        <p className="mt-2 text-[13.5px] leading-[1.5] text-[#9a3b2f]" role="alert">
          {message}
        </p>
      ) : null}
    </form>
  );
}
