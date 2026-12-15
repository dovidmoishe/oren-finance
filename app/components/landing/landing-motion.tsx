"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";

gsap.registerPlugin(useGSAP, ScrollTrigger, SplitText);

/** One ease for the whole page: a long, soft landing. */
const EASE = "expo.out";
const MOTION_OK = "(prefers-reduced-motion: no-preference)";

const all = <T extends Element = HTMLElement>(selector: string) => gsap.utils.toArray<T>(selector);

/** Split a heading into masked lines that rise into place. Returns the line elements. */
function maskedLines(heading: HTMLElement) {
  const split = SplitText.create(heading, { type: "lines", mask: "lines", linesClass: "motion-line", autoSplit: true });
  return split;
}

function hero() {
  const title = document.querySelector<HTMLElement>("[data-motion='hero-title']");
  const frame = document.querySelector<HTMLElement>("[data-motion='hero-frame']");
  const timeline = gsap.timeline({ defaults: { ease: EASE } });
  if (title) {
    const split = SplitText.create(title, { type: "words,lines", mask: "lines", linesClass: "motion-line", autoSplit: true });
    gsap.set(title, { autoAlpha: 1 });
    timeline.from(split.words, { yPercent: 110, duration: 1.4, stagger: 0.06 }, 0.1);
  }
  timeline.from(all("[data-motion='hero-fade']"), { autoAlpha: 0, y: 14, duration: 1.2, stagger: 0.08 }, 0.45);
  if (frame) {
    const scene = frame.querySelector(".ridge-scene");
    timeline.fromTo(frame, { clipPath: "inset(9% 7% 0% 7% round 36px)" }, { clipPath: "inset(0% 0% 0% 0% round 28px)", duration: 1.8, ease: "expo.inOut" }, 0.2);
    if (scene) {
      timeline.from(scene, { scale: 1.16, duration: 2.4, ease: "expo.out", transformOrigin: "50% 60%" }, 0.2);
      // As the hero leaves, the camera pushes into the painting and the words step back.
      const leave = { trigger: frame, start: "top top+=96", end: "bottom top+=96", scrub: 0.6 };
      // Explicit start values: the intro hides these first, and scrolling back up must return to shown,
      // not to the hidden state the intro started from.
      gsap.fromTo(scene, { scale: 1, yPercent: 0 }, { scale: 1.12, yPercent: 4, ease: "none", immediateRender: false, scrollTrigger: leave });
      gsap.fromTo(all("[data-motion='hero-title'], [data-motion='hero-fade']:not(.ridge-caption)"), { autoAlpha: 1, y: 0 }, { autoAlpha: 0, y: -24, ease: "none", immediateRender: false, scrollTrigger: { ...leave, start: "top top+=200", end: "center top+=96" } });
    }
  }
}

/** Section headings rise line by line as they come into view. */
function headings() {
  for (const heading of all("[data-motion='heading']")) {
    const split = maskedLines(heading);
    gsap.from(split.lines, { yPercent: 105, duration: 1, ease: EASE, stagger: 0.08, scrollTrigger: { trigger: heading, start: "top 85%", once: true } });
  }
}

/** Children of a group arrive one after another. */
function staggers() {
  for (const group of all("[data-motion='stagger']")) {
    gsap.from(group.children, { autoAlpha: 0, y: 12, duration: 0.8, ease: "power3.out", stagger: 0.05, scrollTrigger: { trigger: group, start: "top 88%", once: true } });
  }
}

/** A painted frame opens from a smaller window and the painting settles inside it while scrolling. */
function frames() {
  for (const frame of all("[data-motion='frame']")) {
    // Every art layer scales from the same origin, so painted figures stay in place on the painting.
    const art = frame.querySelectorAll("[data-motion-art]");
    const scroll = { trigger: frame, start: "top bottom", end: "top 35%", scrub: 0.8 };
    gsap.fromTo(frame, { clipPath: "inset(10% 8% 10% 8% round 40px)" }, { clipPath: "inset(0% 0% 0% 0% round 28px)", ease: "none", scrollTrigger: scroll });
    if (art.length) gsap.fromTo(art, { scale: 1.2 }, { scale: 1, ease: "none", transformOrigin: "50% 50%", scrollTrigger: scroll });
  }
}

/**
 * Page motion for the landing, opted into with `data-motion` attributes. Content is fully visible
 * without JavaScript, and nothing moves for visitors who prefer reduced motion.
 */
export function LandingMotion() {
  useGSAP(() => {
    const media = gsap.matchMedia();
    media.add(MOTION_OK, () => {
      hero();
      headings();
      staggers();
      frames();
    });
    // Without motion the hero title is shown as-is.
    media.add("(prefers-reduced-motion: reduce)", () => {
      gsap.set("[data-motion='hero-title']", { autoAlpha: 1 });
    });
    // Late images and fonts change the layout; measure again once everything has loaded.
    const refresh = () => ScrollTrigger.refresh();
    window.addEventListener("load", refresh);
    return () => window.removeEventListener("load", refresh);
  });
  return null;
}
