import { WrappedLandingPage, wrappedLandingMetadata } from "@/components/wrapped/wrapped-landing";

export const metadata = wrappedLandingMetadata("stocks");

export default function StocksWrappedPage() {
  return <WrappedLandingPage variant="stocks" />;
}
