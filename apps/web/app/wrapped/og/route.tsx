import { renderWrappedLandingImage } from "@/lib/wrapped-art";

/** The /wrapped link preview for X and everywhere else. */
export async function GET() {
  return renderWrappedLandingImage();
}
