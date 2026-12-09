"use client";

import { FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { parseSolanaAddress } from "@/lib/solana-address";

/** Paste a Solana address and open its Wrapped. This is the only way in. */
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
    <form className="w-full max-w-[520px] at-most-1023:mx-auto" onSubmit={submit}>
      <label className="sr-only" htmlFor="wrapped-address">
        Paste your Solana wallet address
      </label>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          className="h-11 min-w-0 flex-1 rounded-[10px] bg-white px-[18px] font-mono text-[14px] text-valley-ink shadow-[0_0_0_1px_rgb(40_30_20/.16),0_1px_2px_rgb(23_23_23/.12)] outline-none placeholder:font-sans placeholder:text-[14px] placeholder:text-valley-muted/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          disabled={disabled}
          id="wrapped-address"
          inputMode="text"
          name="address"
          onChange={(event) => {
            setValue(event.target.value);
            setInvalid(false);
          }}
          placeholder="Paste your Solana wallet address"
          spellCheck={false}
          value={value}
        />
        <Button disabled={disabled} size="xl" type="submit" variant="primary">
          View Wrapped
        </Button>
      </div>
      <p className="mt-3 text-[13px] leading-[1.5] text-valley-muted">
        A few addresses a day from this network. Opening one again doesn&apos;t use another.
      </p>
      {message ? (
        <p className="mt-2 text-[13.5px] leading-[1.5] text-[#9a3b2f]" role="alert">
          {message}
        </p>
      ) : null}
    </form>
  );
}
