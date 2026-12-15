import { getTranslations } from "next-intl/server";
import { fairWidgetUrl } from "@/lib/fairwidget";

export async function FairScaleReviews() {
  const t = await getTranslations("landing");
  return (
    <section id="fairwidget" aria-labelledby="reviews-heading" className="scroll-mt-32 px-3 pb-16 text-center md:pb-24">
      <h2 id="reviews-heading" className="mb-7 text-balance text-[clamp(1.75rem,3vw,2.5rem)] font-medium leading-[1.15] tracking-[-.045em] text-valley-ink">
        {t("reviewsHeading")}
      </h2>
      <iframe
        src={fairWidgetUrl}
        title={t("reviewsTitle")}
        loading="lazy"
        referrerPolicy="no-referrer"
        className="mx-auto block h-[360px] w-full max-w-[380px] rounded-[22px] border-0 sm:h-[340px]"
      />
    </section>
  );
}
