import { getTranslations } from "next-intl/server";
import { fairWidgetUrl } from "@/lib/fairwidget";

export async function FairScaleReviews() {
  const t = await getTranslations("landing");
  return (
    <section id="fairwidget" aria-labelledby="reviews-heading" className="mx-auto grid max-w-[1280px] scroll-mt-32 grid-cols-[.8fr_1.4fr] items-center gap-[80px] px-[48px] py-[110px] at-most-1023:gap-[44px] at-most-1023:px-[32px] at-most-1023:py-[80px] at-most-700:block at-most-700:px-[20px] at-most-700:py-[65px]">
      <h2 id="reviews-heading" data-motion="heading" className="text-balance text-[clamp(2rem,3.4vw,3.1rem)] font-medium leading-[1.02] tracking-[-.05em] text-valley-ink at-most-700:mb-[26px] at-most-767:text-[28px]">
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
