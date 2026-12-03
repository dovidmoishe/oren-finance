import { WrappedLandingPage, wrappedLandingMetadata } from "@/components/wrapped/wrapped-landing";

export const metadata = wrappedLandingMetadata("all");

export default function WrappedPage() {
  return <WrappedLandingPage variant="all" />;
}
