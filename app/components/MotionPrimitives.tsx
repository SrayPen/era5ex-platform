"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Smoothly animates the first numeric token inside a formatted metric string
 * (e.g. "+1.18 °C", "62.34 days", "2021 (17.54 °C)") using an ease-out curve.
 * Falls back immediately to the final value on prefers-reduced-motion.
 */
export function AnimatedMetricValue({
  text,
  durationMs = 680,
}: {
  text: string;
  durationMs?: number;
}) {
  const [rendered, setRendered] = useState(text);

  useEffect(() => {
    const match = text.match(/^([^0-9+\-−]*?)([+\-−]?\d+(?:\.\d+)?)(.*)$/);
    if (!match) {
      queueMicrotask(() => setRendered(text));
      return;
    }

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reducedMotion) {
      queueMicrotask(() => setRendered(text));
      return;
    }

    const [, prefix, numRaw, suffix] = match;
    const isUnicodeMinus = numRaw.startsWith("−");
    const hasExplicitPlus = numRaw.startsWith("+");
    const normalized = numRaw.replace("−", "-");
    const target = Number.parseFloat(normalized);
    if (!Number.isFinite(target)) {
      queueMicrotask(() => setRendered(text));
      return;
    }

    const decimals = normalized.includes(".")
      ? normalized.split(".")[1].length
      : 0;
    const start = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = target * eased;
      let formatted = Math.abs(current).toFixed(decimals);
      if (current < 0 || (target < 0 && progress < 1)) {
        formatted = `${isUnicodeMinus ? "−" : "-"}${formatted}`;
      } else if (hasExplicitPlus && target >= 0) {
        formatted = `+${formatted}`;
      }
      setRendered(`${prefix}${formatted}${suffix}`);
      if (progress < 1) {
        raf = window.requestAnimationFrame(tick);
      } else {
        setRendered(text);
      }
    };

    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [durationMs, text]);

  return <>{rendered}</>;
}

/**
 * IntersectionObserver-powered editorial reveal for sections & cards.
 */
export function RevealOnScroll({
  children,
  className = "",
  delayMs = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (
      typeof IntersectionObserver === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      queueMicrotask(() => setVisible(true));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.14, rootMargin: "0px 0px -40px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`reveal-block${visible ? " is-revealed" : ""} ${className}`.trim()}
      style={delayMs ? { transitionDelay: `${delayMs}ms` } : undefined}
    >
      {children}
    </div>
  );
}
