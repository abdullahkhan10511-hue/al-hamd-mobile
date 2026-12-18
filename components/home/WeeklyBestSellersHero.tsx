'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Product } from '@/types';
import { formatPrice, DEFAULT_PRODUCT_IMAGE } from '@/lib/utils';
import { useCustomerAuth } from '@/context/CustomerAuthContext';
import { getProductEffectivePrice } from '@/lib/wholesale';

interface WeeklyBestSellersHeroProps {
  heading: string;
  initialProducts: Product[];
}

const FALLBACK_PLACEHOLDER = '/placeholder.png';

function getCardImageSrc(product: Product): string | null {
  if (Array.isArray(product.images)) {
    for (const img of product.images) {
      if (typeof img === 'string' && img.trim() && img.trim() !== DEFAULT_PRODUCT_IMAGE) {
        return img.trim();
      }
    }
  }
  return null;
}

function getProductHref(product: Product): string {
  return product.slug && product.slug.trim()
    ? `/product/${encodeURIComponent(product.slug.trim())}`
    : `/p/${encodeURIComponent(product.id)}`;
}

export function WeeklyBestSellersHero({
  heading,
  initialProducts,
}: WeeklyBestSellersHeroProps) {
  const { isWholesale, isSuperWholesale } = useCustomerAuth();
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const swipedRef = useRef(false);

  const count = products.length;

  // Refresh with tier-specific pricing if a wholesale/super-wholesale customer is logged in
  useEffect(() => {
    if (!isWholesale && !isSuperWholesale) return;
    let active = true;
    fetch('/api/home-carousel', { credentials: 'same-origin', cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.success && Array.isArray(data.products) && data.products.length > 0) {
          setProducts(data.products);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isWholesale, isSuperWholesale]);

  // Respect prefers-reduced-motion
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const goNext = useCallback(() => {
    if (count <= 1) return;
    setActiveIndex((prev) => (prev + 1) % count);
  }, [count]);

  const goPrev = useCallback(() => {
    if (count <= 1) return;
    setActiveIndex((prev) => (prev - 1 + count) % count);
  }, [count]);

  // Slow auto-rotation (pauses on hover/touch/focus and when prefers-reduced-motion is enabled)
  useEffect(() => {
    if (count <= 1 || isPaused || prefersReducedMotion) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % count);
    }, 3800);
    return () => window.clearInterval(timer);
  }, [count, isPaused, prefersReducedMotion]);

  const handleTouchStart = (e: React.TouchEvent) => {
    setIsPaused(true);
    swipedRef.current = false;
    const touch = e.touches[0];
    if (touch) {
      touchStartXRef.current = touch.clientX;
      touchStartYRef.current = touch.clientY;
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const startX = touchStartXRef.current;
    const startY = touchStartYRef.current;
    const touch = e.changedTouches[0];
    if (startX !== null && startY !== null && touch) {
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy)) {
        swipedRef.current = true;
        window.setTimeout(() => {
          swipedRef.current = false;
        }, 250);
        if (dx < 0) {
          goNext();
        } else {
          goPrev();
        }
      }
    }
    touchStartXRef.current = null;
    touchStartYRef.current = null;
    window.setTimeout(() => setIsPaused(false), 1800);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      goNext();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goPrev();
    }
  };

  if (count === 0) {
    return null;
  }

  const customerTier = isSuperWholesale
    ? 'SUPER_WHOLESALE'
    : isWholesale
      ? 'WHOLESALE'
      : 'RETAIL';

  const displayHeading = heading?.trim() || 'Weekly Best Sellers';

  return (
    <section
      aria-roledescription="carousel"
      aria-label={displayHeading}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocusCapture={() => setIsPaused(true)}
      onBlurCapture={() => setIsPaused(false)}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="relative w-full overflow-hidden bg-neutral-950 text-white pt-[78px] sm:pt-[88px] lg:pt-[74px] pb-8 sm:pb-10 lg:pb-5 flex flex-col items-center select-none focus:outline-none"
    >
      {/* Very subtle soft glow behind the front card */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_46%_48%_at_50%_58%,rgba(255,255,255,0.13)_0%,rgba(255,255,255,0.03)_42%,rgba(10,10,10,0)_76%)]"
      />

      {/* Heading strictly ABOVE the carousel (no badge, never overlapping any card) */}
      <div className="relative z-20 w-full max-w-5xl mx-auto px-4 sm:px-6 text-center mb-4 sm:mb-6 lg:mb-3">
        <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-white leading-tight">
          {displayHeading}
        </h1>
      </div>

      {/* 3D Carousel Stage — flat stacking context with per-card perspective so z-index strictly orders front > side > outer */}
      <div className="relative z-10 w-full max-w-[1380px] lg:max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-14 flex items-center justify-center">
        {/* Left Arrow */}
        {count > 1 && (
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous product"
            className="hidden min-[641px]:flex absolute left-2 sm:left-5 lg:left-3 z-[60] w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-white backdrop-blur-md items-center justify-center transition-colors cursor-pointer shadow-lg"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        {/* Stage */}
        <div className="relative w-full h-[270px] min-[641px]:h-[440px] lg:h-[520px] xl:h-[545px] flex items-center justify-center [--card-x1:155px] [--card-x2:265px] sm:[--card-x1:225px] sm:[--card-x2:385px] lg:[--card-x1:260px] lg:[--card-x2:395px] xl:[--card-x1:295px] xl:[--card-x2:440px] min-[1420px]:[--card-x1:330px] min-[1420px]:[--card-x2:495px]">
          <div className="relative w-[230px] h-[256px] min-[641px]:w-[300px] min-[641px]:h-[420px] lg:w-[400px] lg:h-[505px] xl:w-[460px] xl:h-[530px]">
            {products.map((product, index) => {
              let diff = (index - activeIndex) % count;
              if (diff < 0) diff += count;
              if (diff > count / 2) diff -= count;

              const absDiff = Math.abs(diff);
              const isFront = absDiff === 0;
              const isInnerSide = absDiff === 1;
              const isOuterSide = absDiff === 2;
              const isVisibleCard = absDiff <= 2;

              // Per-card perspective in a flat stacking context guarantees strict z-index stacking (front 50 > side 40 > outer 30)
              // Visible cards stay opaque (opacity: 1) and use brightness() dimming so outer cards never bleed through side cards.
              let transform = 'perspective(1200px) translateX(0px) scale(0.5)';
              let opacity = 0;
              let filter = 'none';
              let zIndex = 0;

              if (isFront) {
                transform = 'perspective(1200px) translateX(0px) rotateY(0deg) scale(1)';
                opacity = 1;
                filter = 'none';
                zIndex = 50;
              } else if (isInnerSide) {
                const sign = diff > 0 ? 1 : -1;
                const rotY = diff > 0 ? -25 : 25;
                transform = `perspective(1200px) translateX(calc(${sign} * var(--card-x1))) rotateY(${rotY}deg) scale(0.85)`;
                opacity = 1;
                filter = 'brightness(0.90)';
                zIndex = 40;
              } else if (isOuterSide) {
                const sign = diff > 0 ? 1 : -1;
                const rotY = diff > 0 ? -32 : 32;
                transform = `perspective(1200px) translateX(calc(${sign} * var(--card-x2))) rotateY(${rotY}deg) scale(0.7)`;
                opacity = 1;
                filter = 'brightness(0.62)';
                zIndex = 30;
              }

              const rawImg = getCardImageSrc(product);
              const imageSrc = rawImg && !failedImages[product.id] ? rawImg : FALLBACK_PLACEHOLDER;

              const effectivePrice = getProductEffectivePrice(product, customerTier);
              const isPriceOnRequest = effectivePrice <= 0;
              const showRetailStrikethrough =
                customerTier === 'RETAIL' &&
                typeof product.compareAtPrice === 'number' &&
                Number(product.compareAtPrice) > Number(product.price) &&
                Number(product.price) > 0;
              const showWholesaleStrikethrough =
                customerTier !== 'RETAIL' &&
                !isPriceOnRequest &&
                Number(product.price) > effectivePrice;

              const href = getProductHref(product);

              return (
                <div
                  key={product.id}
                  data-carousel-card=""
                  data-card-index={index}
                  data-is-front={isFront ? 'true' : 'false'}
                  data-card-side={diff === 0 ? 'front' : diff > 0 ? 'right' : 'left'}
                  data-card-visible={isVisibleCard ? 'true' : 'false'}
                  aria-hidden={!isVisibleCard}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    transform,
                    opacity,
                    filter,
                    zIndex,
                    visibility: isVisibleCard ? 'visible' : 'hidden',
                    pointerEvents: isVisibleCard ? 'auto' : 'none',
                    backfaceVisibility: 'hidden',
                    WebkitBackfaceVisibility: 'hidden',
                    transition: prefersReducedMotion
                      ? 'none'
                      : 'transform 550ms cubic-bezier(0.22, 1, 0.36, 1), opacity 450ms ease, filter 450ms ease',
                    willChange: isVisibleCard ? 'transform, opacity, filter' : 'auto',
                  }}
                >
                  <Link
                    href={href}
                    draggable={false}
                    tabIndex={isFront ? 0 : -1}
                    onClick={(e) => {
                      if (swipedRef.current) {
                        e.preventDefault();
                        return;
                      }
                      if (!isFront) {
                        e.preventDefault();
                        setActiveIndex(index);
                      }
                    }}
                    className={`group flex flex-col h-full w-full rounded-2xl sm:rounded-3xl overflow-hidden bg-white text-[#111111] border transition-shadow ${
                      isFront
                        ? 'border-white shadow-[0_24px_60px_rgba(0,0,0,0.65)] ring-1 ring-white/30'
                        : 'border-white/80 shadow-[0_14px_34px_rgba(0,0,0,0.45)]'
                    }`}
                  >
                    {/* White Image Area (compact on <=640px, square on tablet, large low-whitespace frame on desktop) */}
                    <div className="relative w-full h-[172px] min-[641px]:h-auto min-[641px]:aspect-square lg:aspect-auto lg:h-[405px] xl:h-[425px] bg-white overflow-hidden shrink-0 border-b border-neutral-100 flex items-center justify-center">
                      <Image
                        src={imageSrc}
                        alt={product.name}
                        fill
                        priority={isFront}
                        loading={isFront ? 'eager' : 'lazy'}
                        sizes="(max-width: 640px) 230px, (max-width: 1024px) 300px, 460px"
                        className="object-contain object-center p-1.5 min-[641px]:p-4 lg:p-2 transition-transform duration-300 group-hover:scale-105"
                        onError={() => {
                          setFailedImages((prev) => ({ ...prev, [product.id]: true }));
                        }}
                      />
                    </div>

                    {/* Product Name (max 2 lines + ellipsis) & Price */}
                    <div className="flex-1 flex flex-col justify-start gap-1.5 min-[641px]:gap-0 min-[641px]:justify-between px-3 py-2.5 min-[641px]:p-4 lg:px-5 lg:py-3.5 bg-white min-h-0">
                      <h2 className="text-xs sm:text-sm lg:text-base font-bold text-[#111111] line-clamp-2 overflow-hidden text-ellipsis leading-snug">
                        {product.name}
                      </h2>

                      <div className="pt-0 min-[641px]:pt-2 lg:pt-1.5 flex items-baseline gap-2 flex-wrap">
                        {isPriceOnRequest ? (
                          <span className="text-xs sm:text-sm lg:text-base font-semibold text-neutral-600">
                            Price on Request
                          </span>
                        ) : (
                          <>
                            <span className="text-sm sm:text-base lg:text-lg font-extrabold text-[#111111]">
                              {formatPrice(effectivePrice)}
                            </span>
                            {showRetailStrikethrough && (
                              <span className="text-[11px] text-neutral-400 line-through">
                                {formatPrice(Number(product.compareAtPrice))}
                              </span>
                            )}
                            {showWholesaleStrikethrough && (
                              <span className="text-[11px] text-neutral-400 line-through">
                                {formatPrice(Number(product.price))}
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </Link>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Arrow */}
        {count > 1 && (
          <button
            type="button"
            onClick={goNext}
            aria-label="Next product"
            className="hidden min-[641px]:flex absolute right-2 sm:right-5 lg:right-3 z-[60] w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-white backdrop-blur-md items-center justify-center transition-colors cursor-pointer shadow-lg"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Dot Indicators */}
      {count > 1 && (
        <div className="relative z-20 mt-4 sm:mt-5 lg:mt-3 flex items-center justify-center gap-2 px-4">
          {products.map((product, idx) => {
            const active = idx === activeIndex;
            return (
              <button
                key={product.id}
                type="button"
                onClick={() => setActiveIndex(idx)}
                aria-label={`Show ${product.name}`}
                aria-current={active ? 'true' : undefined}
                className={`h-2 rounded-full transition-all cursor-pointer ${
                  active ? 'w-6 bg-white' : 'w-2 bg-white/30 hover:bg-white/60'
                }`}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}
