import { WrappedLandingPage, wrappedLandingMetadata } from "@/components/wrapped/wrapped-landing";

export const metadata = wrappedLandingMetadata("crypto");

export default function CryptoWrappedPage() {
  return <WrappedLandingPage variant="crypto" />;
}
