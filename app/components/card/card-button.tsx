import { LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
import { Button, buttonClassName } from "@/components/ui/button";

/** The card pages' main call to action: the shared primary Button, with a busy spinner. */
export function CardButton({ children, busy = false, disabled = false, onClick, className, type = "button" }: { children: ReactNode; busy?: boolean; disabled?: boolean; onClick?: () => void; className?: string; type?: "button" | "submit" }) {
  return (
    <Button aria-busy={busy || undefined} className={className} disabled={disabled || busy} onClick={onClick} shape="pill" size="xl" type={type} variant="primary">
      {busy ? <LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> : null}
      {children}
    </Button>
  );
}

/** Button classes for links that must stay plain anchors (downloads, X intents). */
export const cardPrimaryLink = buttonClassName("primary", "xl", "pill", "at-most-767:flex-1");
export const cardSecondaryLink = buttonClassName("white", "xl", "pill");
export const cardMenuLink = buttonClassName("white", "xl", "pill", "at-most-767:w-full at-most-767:justify-start at-most-767:rounded-lg at-most-767:px-3 at-most-767:shadow-none");
