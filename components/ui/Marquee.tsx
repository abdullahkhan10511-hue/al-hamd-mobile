'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { wrapMarqueeOffset } from '@/lib/homeCarouselLogic';

export { wrapMarqueeOffset };

export interface MarqueeProps {
  items: React.ReactNode[];
  style?: 'continuous' | 'step' | 'static';
  direction?: 'ltr' | 'rtl';
  speed?: number; // Visual speed in pixels per second (px/s, e.g. 10 - 150 px/s, default ~35)
  stepSeconds?: number; // interval between steps in 'step' mode
  pauseOnHover?: boolean;
  pauseOnFocus?: boolean;
  edgeFade?: boolean;
  ariaLabel?: string;
  className?: string;
  gapClassName?: string;
}

const DRAG_THRESHOLD_PX = 8;
const RESUME_DELAY_MS = 3000;

/**
 * Recursively clone a React node to ensure accessibility safety on duplicate copies:
 * - Injects tabIndex={-1} on all interactive elements (links, buttons, inputs)
 * - Injects aria-hidden="true" so screen readers completely ignore duplicates
 */
function makeAriaHidden(node: React.ReactNode): React.ReactNode {
  if (!React.isValidElement(node)) return node;

  const element = node as React.ReactElement<any>;
  const overrideProps: Record<string, any> = {
    'aria-hidden': 'true',
    tabIndex: -1,
  };

  if (element.props && element.props.children) {
    overrideProps.children = React.Children.map(element.props.children, makeAriaHidden);
  }

  return React.cloneElement(element, overrideProps);
}

export function Marquee({
  items,
  style = 'continuous',
  direction = 'ltr',
  speed,
  stepSeconds = 2.5,
  pauseOnHover = true,
  pauseOnFocus = true,
  edgeFade = true,
  ariaLabel = 'Showcase',
  className = '',
  gapClassName = 'gap-4 sm:gap-6 pr-4 sm:pr-6',
}: MarqueeProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const primaryGroupRef = useRef<HTMLDivElement>(null);
  const staticScrollRef = useRef<HTMLDivElement>(null);

  const [isDraggingUI, setIsDraggingUI] = useState(false);
  const [isPausedUI, setIsPausedUI] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  // Mutable animation & gesture state (zero React re-renders per frame)
  const trackWidthRef = useRef<number>(0);
  const offsetRef = useRef<number>(0);
  const velocityRef = useRef<number>(0); // px/ms
  const isInteractingRef = useRef<boolean>(false);
  const isHoveredRef = useRef<boolean>(false);
  const isFocusedRef = useRef<boolean>(false);
  const isVisibleRef = useRef<boolean>(true);
  const resumeAtRef = useRef<number>(0);

  // Pointer drag tracking
  const activePointerIdRef = useRef<number | null>(null);
  const startXRef = useRef<number>(0);
  const startYRef = useRef<number>(0);
  const lastXRef = useRef<number>(0);
  const lastTimeRef = useRef<number>(0);
  const dragDistanceRef = useRef<number>(0);
  const horizontalLockRef = useRef<boolean | null>(null);
  const suppressClickRef = useRef<boolean>(false);
  const suppressTimerRef = useRef<number | null>(null);

  // Step mode target animation
  const nextStepAtRef = useRef<number>(0);
  const stepTargetRef = useRef<number | null>(null);

  // Reduced motion detection
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  // If there are fewer than 8 items, repeat the group inside each half so the ring is always wider than desktop viewports
  const repeatFactor = items.length > 0 && items.length < 8 ? Math.ceil(8 / items.length) : 1;

  // Speed in pixels per second (px/s). Default 35 px/s. Limits: 10 - 150 px/s.
  const pxPerSecond = useMemo(() => {
    const val = typeof speed === 'number' && speed > 0 ? speed : 35;
    return Math.min(150, Math.max(10, val));
  }, [speed]);

  const applyTransform = useCallback((x: number) => {
    const track = trackRef.current;
    if (track) {
      track.style.transform = `translate3d(${x}px, 0, 0)`;
    }
  }, []);

  // Measure primary half width via ResizeObserver
  useEffect(() => {
    const el = primaryGroupRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      const w = rect.width || el.scrollWidth || 0;
      if (w > 0) {
        const prev = trackWidthRef.current;
        trackWidthRef.current = w;
        if (prev === 0 && direction === 'ltr') {
          offsetRef.current = -w / 2;
        } else {
          offsetRef.current = wrapMarqueeOffset(offsetRef.current, w);
        }
        applyTransform(offsetRef.current);
      }
    };

    measure();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => measure());
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, [items, repeatFactor, direction, applyTransform]);

  // Pause auto-scroll when off-screen using IntersectionObserver
  useEffect(() => {
    const el = containerRef.current || staticScrollRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        isVisibleRef.current = entry.isIntersecting;
      },
      { root: null, rootMargin: '100px', threshold: 0 }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [style]);

  // Main requestAnimationFrame loop: handles momentum + auto-scroll (continuous & step)
  useEffect(() => {
    if (style === 'static' || prefersReducedMotion) return;

    let rafId = 0;
    let lastFrame = performance.now();
    const stepIntervalMs = Math.max(1000, (stepSeconds || 2.5) * 1000);
    nextStepAtRef.current = lastFrame + stepIntervalMs;

    const tick = (now: number) => {
      const dt = Math.min(50, Math.max(0, now - lastFrame));
      lastFrame = now;

      const width = trackWidthRef.current;
      const inCooldown = now < resumeAtRef.current;
      const hoverPaused = pauseOnHover && isHoveredRef.current;
      const focusPaused = pauseOnFocus && isFocusedRef.current;
      const isPausedNow = isInteractingRef.current || inCooldown || hoverPaused || focusPaused || !isVisibleRef.current;

      setIsPausedUI((prev) => (prev === isPausedNow ? prev : isPausedNow));

      if (width > 0 && !isInteractingRef.current) {
        // 1. Momentum glide after manual swipe/drag
        if (Math.abs(velocityRef.current) > 0.02) {
          stepTargetRef.current = null;
          offsetRef.current = wrapMarqueeOffset(
            offsetRef.current + velocityRef.current * dt,
            width
          );
          velocityRef.current *= Math.pow(0.92, dt / 16.67);
          applyTransform(offsetRef.current);
        } else {
          velocityRef.current = 0;

          // 2. Auto-scroll when not paused and 3s post-drag cooldown has elapsed
          if (!isPausedNow) {
            const dirSign = direction === 'rtl' ? -1 : 1;
            if (style === 'step') {
              if (stepTargetRef.current !== null) {
                const remaining = stepTargetRef.current - offsetRef.current;
                if (Math.abs(remaining) < 0.8) {
                  offsetRef.current = wrapMarqueeOffset(stepTargetRef.current, width);
                  stepTargetRef.current = null;
                } else {
                  offsetRef.current = offsetRef.current + remaining * Math.min(1, dt / 120);
                }
                applyTransform(wrapMarqueeOffset(offsetRef.current, width));
              } else if (now >= nextStepAtRef.current) {
                stepTargetRef.current = offsetRef.current + dirSign * 220;
                nextStepAtRef.current = now + stepIntervalMs;
              }
            } else {
              // Continuous smooth auto-scroll
              offsetRef.current = wrapMarqueeOffset(
                offsetRef.current + dirSign * pxPerSecond * (dt / 1000),
                width
              );
              applyTransform(offsetRef.current);
            }
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [style, prefersReducedMotion, direction, pxPerSecond, stepSeconds, pauseOnHover, pauseOnFocus, applyTransform]);

  // Global pointer move / up / cancel handlers for smooth mouse drag + touch swipe
  useEffect(() => {
    if (style === 'static' || prefersReducedMotion) return;

    const handlePointerMove = (e: PointerEvent) => {
      if (activePointerIdRef.current !== e.pointerId) return;

      const totalDx = e.clientX - startXRef.current;
      const totalDy = e.clientY - startYRef.current;

      if (horizontalLockRef.current === null) {
        if (Math.abs(totalDx) < 5 && Math.abs(totalDy) < 5) return;
        // On touch, if user is clearly scrolling vertically, release drag so vertical page scroll works
        if (e.pointerType === 'touch' && Math.abs(totalDy) > Math.abs(totalDx) * 1.15) {
          activePointerIdRef.current = null;
          isInteractingRef.current = false;
          setIsDraggingUI(false);
          return;
        }
        horizontalLockRef.current = true;
      }

      if (horizontalLockRef.current) {
        const now = performance.now();
        const deltaX = e.clientX - lastXRef.current;
        const dt = Math.max(4, now - lastTimeRef.current);

        dragDistanceRef.current += Math.abs(deltaX);
        if (dragDistanceRef.current >= DRAG_THRESHOLD_PX) {
          suppressClickRef.current = true;
        }

        const width = trackWidthRef.current;
        if (width > 0) {
          offsetRef.current = wrapMarqueeOffset(offsetRef.current + deltaX, width);
          applyTransform(offsetRef.current);
        }

        const instVelocity = deltaX / dt; // px/ms
        velocityRef.current = velocityRef.current * 0.35 + instVelocity * 0.65;
        lastXRef.current = e.clientX;
        lastTimeRef.current = now;
      }
    };

    const finishGesture = (e: PointerEvent) => {
      if (activePointerIdRef.current !== e.pointerId) return;

      activePointerIdRef.current = null;
      isInteractingRef.current = false;
      horizontalLockRef.current = null;
      setIsDraggingUI(false);

      // Pause auto-scroll for 3 seconds after user finishes touching/dragging
      resumeAtRef.current = performance.now() + RESUME_DELAY_MS;
      nextStepAtRef.current = resumeAtRef.current;

      // Clamp momentum velocity to a pleasant upper bound
      velocityRef.current = Math.max(-2.5, Math.min(2.5, velocityRef.current));

      if (dragDistanceRef.current >= DRAG_THRESHOLD_PX) {
        suppressClickRef.current = true;
        if (suppressTimerRef.current) window.clearTimeout(suppressTimerRef.current);
        suppressTimerRef.current = window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 180);
      } else {
        suppressClickRef.current = false;
        velocityRef.current = 0;
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', finishGesture);
    window.addEventListener('pointercancel', finishGesture);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishGesture);
      window.removeEventListener('pointercancel', finishGesture);
      if (suppressTimerRef.current) window.clearTimeout(suppressTimerRef.current);
    };
  }, [style, prefersReducedMotion, applyTransform]);

  // Guarantee duplicate copies have tabindex="-1" and aria-hidden="true"
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const dupLinks = el.querySelectorAll('.marquee-copy a, .marquee-copy button');
    dupLinks.forEach((link) => {
      link.setAttribute('tabindex', '-1');
      link.setAttribute('aria-hidden', 'true');
    });
  }, [items, style]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Only primary mouse button or touch/pen
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    activePointerIdRef.current = e.pointerId;
    startXRef.current = e.clientX;
    startYRef.current = e.clientY;
    lastXRef.current = e.clientX;
    lastTimeRef.current = performance.now();
    dragDistanceRef.current = 0;
    horizontalLockRef.current = null;
    velocityRef.current = 0;
    stepTargetRef.current = null;
    isInteractingRef.current = true;
    isFocusedRef.current = false;
    suppressClickRef.current = false;
    setIsDraggingUI(true);
  };

  const handleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  if (!items || items.length === 0) {
    return null;
  }

  // Edge fade CSS mask
  const maskStyle = edgeFade
    ? ({
        maskImage:
          'linear-gradient(to right, transparent, black 28px, black calc(100% - 28px), transparent)',
        WebkitMaskImage:
          'linear-gradient(to right, transparent, black 28px, black calc(100% - 28px), transparent)',
      } as React.CSSProperties)
    : undefined;

  // ---------------------------------------------------------------------------
  // STATIC MODE (or fallback when prefers-reduced-motion is true)
  // ---------------------------------------------------------------------------
  if (style === 'static' || prefersReducedMotion) {
    const scrollByAmount = (delta: number) => {
      if (staticScrollRef.current) {
        staticScrollRef.current.scrollBy({ left: delta, behavior: 'smooth' });
      }
    };

    return (
      <div className={`relative group/static w-full select-none ${className}`}>
        <button
          type="button"
          onClick={() => scrollByAmount(-320)}
          aria-label="Scroll left"
          className="hidden md:flex absolute -left-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-white/95 border border-neutral-300 text-neutral-800 shadow-md items-center justify-center opacity-0 group-hover/static:opacity-100 hover:bg-neutral-100 focus:opacity-100 transition-opacity cursor-pointer"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        <div
          ref={staticScrollRef}
          role="region"
          aria-label={ariaLabel}
          style={maskStyle}
          className="w-full overflow-x-auto scrollbar-none scroll-smooth flex items-center py-2 px-2"
        >
          <div className={`flex shrink-0 items-center ${gapClassName}`}>
            {items.map((item, idx) => (
              <div key={`static-${idx}`} className="shrink-0 flex items-center">
                {item}
              </div>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => scrollByAmount(320)}
          aria-label="Scroll right"
          className="hidden md:flex absolute -right-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-white/95 border border-neutral-300 text-neutral-800 shadow-md items-center justify-center opacity-0 group-hover/static:opacity-100 hover:bg-neutral-100 focus:opacity-100 transition-opacity cursor-pointer"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // INTERACTIVE DRAGGABLE / SWIPEABLE MARQUEE (CONTINUOUS & STEP MODES)
  // ---------------------------------------------------------------------------
  const originalHalf: React.ReactNode[] = [];
  for (let r = 0; r < repeatFactor; r++) {
    items.forEach((item, idx) => {
      originalHalf.push(
        <div key={`orig-${r}-${idx}`} className="shrink-0 flex items-center">
          {item}
        </div>
      );
    });
  }

  const duplicateHalf: React.ReactNode[] = [];
  for (let r = 0; r < repeatFactor; r++) {
    items.forEach((item, idx) => {
      duplicateHalf.push(
        <div key={`dup-${r}-${idx}`} className="shrink-0 flex items-center" aria-hidden="true">
          {makeAriaHidden(item)}
        </div>
      );
    });
  }

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label={ariaLabel}
      data-pause-on-hover={pauseOnHover ? 'true' : 'false'}
      data-is-paused={isPausedUI ? 'true' : 'false'}
      data-is-dragging={isDraggingUI ? 'true' : 'false'}
      className={`marquee-container relative w-full overflow-hidden select-none touch-pan-y py-2 ${
        isDraggingUI ? 'cursor-grabbing' : 'cursor-grab'
      } ${className}`}
      onMouseEnter={() => {
        if (pauseOnHover) isHoveredRef.current = true;
      }}
      onMouseLeave={() => {
        isHoveredRef.current = false;
      }}
      onFocusCapture={(e) => {
        if (pauseOnFocus && (e.target as HTMLElement)?.matches?.(':focus-visible')) {
          isFocusedRef.current = true;
        }
      }}
      onBlurCapture={() => {
        isFocusedRef.current = false;
      }}
      onPointerDown={handlePointerDown}
      onClickCapture={handleClickCapture}
      onDragStart={(e) => e.preventDefault()}
      style={maskStyle}
    >
      <div ref={trackRef} className="marquee-track">
        {/* Primary Half */}
        <div ref={primaryGroupRef} className={`marquee-group flex shrink-0 items-center ${gapClassName}`}>
          {originalHalf}
        </div>

        {/* Duplicate Half */}
        <div
          className={`marquee-group marquee-copy flex shrink-0 items-center ${gapClassName}`}
          aria-hidden="true"
        >
          {duplicateHalf}
        </div>
      </div>
    </div>
  );
}
