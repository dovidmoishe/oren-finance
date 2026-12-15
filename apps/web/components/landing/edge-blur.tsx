"use client";

import { useEffect, useState } from "react";

/** Five stacked blurs, each stronger and starting lower, so content softens as it nears the bottom edge. */
const LAYERS = [
  "backdrop-blur-[.5px] mask-[linear-gradient(transparent_0%,#000_25%)]",
  "backdrop-blur-[1px] mask-[linear-gradient(transparent_20%,#000_45%)]",
  "backdrop-blur-[2px] mask-[linear-gradient(transparent_40%,#000_65%)]",
  "backdrop-blur-[4px] mask-[linear-gradient(transparent_60%,#000_82%)]",
  "backdrop-blur-[8px] mask-[linear-gradient(transparent_78%,#000_100%)]",
];

/**
 * A soft progressive blur fixed to the bottom of the viewport. It fades out once
 * the element with `untilId` (the footer) scrolls into view, so the page ends crisp.
 */
export function EdgeBlur({ untilId = "footer" }: { untilId?: string }) {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const target = document.getElementById(untilId);
    if (!target) return;
    const observer = new IntersectionObserver(([entry]) => setHidden(entry.isIntersecting), { rootMargin: "0px 0px 80px 0px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, [untilId]);

  return (
    <div aria-hidden className={`pointer-events-none fixed inset-x-0 bottom-0 z-[8] h-[120px] transition-opacity duration-200 ease-[cubic-bezier(.23,1,.32,1)] print:hidden ${hidden ? "opacity-0" : "opacity-100"}`}>
      {LAYERS.map((layer) => <i className={`absolute inset-0 ${layer}`} key={layer} />)}
    </div>
  );
}
