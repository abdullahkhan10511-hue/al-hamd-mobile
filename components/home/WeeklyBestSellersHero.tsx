'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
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
      className="relative w-full overflow-hidden bg-neutral-950 text-white pt-[74px] sm:pt-[84px] pb-6 sm:pb-8 flex flex-col items-center select-none focus:outline-none"
    >
      {/* Subtle ambient spotlight behind the carousel */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center_60%,rgba(255,255,255,0.1)_0%,rgba(23,23,23,0.45)_45%,rgba(10,10,10,1)_80%)]"
      />

      {/* Badge & Heading strictly ABOVE the carousel (never overlapping any card) */}
      <div className="relative z-20 w-full max-w-5xl mx-auto px-4 sm:px-6 text-center mb-4 sm:mb-6">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold uppercase tracking-widest text-neutral-200 mb-2">
          <Sparkles className="w-3 h-3 text-amber-400" />
          <span>AL-HAMD SHOP</span>
        </div>
        <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-white leading-tight">
          {displayHeading}
        </h1>
      </div>

      {/* 3D Carousel Stage — sized to fit cleanly inside viewport below header */}
      <div className="relative z-10 w-full max-w-[1380px] mx-auto px-4 sm:px-8 flex items-center justify-center">
        {/* Left Arrow */}
        {count > 1 && (
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous product"
            className="absolute left-2 sm:left-5 lg:left-8 z-40 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-white backdrop-blur-md flex items-center justify-center transition-colors cursor-pointer shadow-lg"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        {/* 3D Perspective Stage */}
        <div
          className="relative w-full h-[346px] sm:h-[440px] flex items-center justify-center [--card-x1:155px] [--card-x2:265px] sm:[--card-x1:225px] sm:[--card-x2:385px] lg:[--card-x1:280px] lg:[--card-x2:485px]"
          style={{ perspective: '1200px' }}
        >
          <div
            className="relative w-[230px] h-[330px] sm:w-[300px] sm:h-[420px]"
            style={{ transformStyle: 'preserve-3d' }}
          >
            {products.map((product, index) => {
              let diff = (index - activeIndex) % count;
              if (diff < 0) diff += count;
              if (diff > count / 2) diff -= count;

              const absDiff = Math.abs(diff);
              const isFront = absDiff === 0;
              const isInnerSide = absDiff === 1;
              const isOuterSide = absDiff === 2;
              const isVisibleCard = absDiff <= 2;

              // Exact 5-card coverflow geometry: front + 2 on each side; all others hidden
              let transform = 'translate3d(0, 0, -240px) scale(0.5)';
              let opacity = 0;
              let zIndex = 0;

              if (isFront) {
                transform = 'translate3d(0px, 0px, 0px) rotateY(0deg) scale(1)';
                opacity = 1;
                zIndex = 30;
              } else if (isInnerSide) {
                const sign = diff > 0 ? 1 : -1;
                const rotY = diff > 0 ? -25 : 25;
                transform = `translate3d(calc(${sign} * var(--card-x1)), 0px, -40px) rotateY(${rotY}deg) scale(0.85)`;
                opacity = 0.7;
                zIndex = 20;
              } else if (isOuterSide) {
                const sign = diff > 0 ? 1 : -1;
                const rotY = diff > 0 ? -32 : 32;
                transform = `translate3d(calc(${sign} * var(--card-x2)), 0px, -100px) rotateY(${rotY}deg) scale(0.7)`;
                opacity = 0.35;
                zIndex = 10;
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
                    zIndex,
                    visibility: isVisibleCard ? 'visible' : 'hidden',
                    pointerEvents: isVisibleCard ? 'auto' : 'none',
                    backfaceVisibility: 'hidden',
                    WebkitBackfaceVisibility: 'hidden',
                    transition: prefersReducedMotion
                      ? 'none'
                      : 'transform 550ms cubic-bezier(0.22, 1, 0.36, 1), opacity 450ms ease',
                    willChange: isVisibleCard ? 'transform, opacity' : 'auto',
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
                    className={`group flex flex-col h-full w-full rounded-2xl sm:rounded-3xl overflow-hidden bg-white text-neutral-950 border transition-shadow ${
                      isFront
                        ? 'border-white/90 shadow-[0_24px_60px_rgba(0,0,0,0.65)] ring-1 ring-white/30'
                        : 'border-white/25 shadow-xl'
                    }`}
                  >
                    {/* Square White Image Area */}
                    <div className="relative w-full aspect-square bg-white overflow-hidden shrink-0 border-b border-neutral-100 flex items-center justify-center">
                      <Image
                        src={imageSrc}
                        alt={product.name}
                        fill
                        priority={isFront}
                        loading={isFront ? 'eager' : 'lazy'}
                        sizes="(max-width: 640px) 230px, 300px"
                        className="object-contain object-center p-3 sm:p-4 transition-transform duration-300 group-hover:scale-105"
                        onError={() => {
                          setFailedImages((prev) => ({ ...prev, [product.id]: true }));
                        }}
                      />
                    </div>

                    {/* Product Name (max 2 lines + ellipsis) & Price */}
                    <div className="flex-1 flex flex-col justify-between p-3 sm:p-4 bg-white min-h-0">
                      <h2 className="text-xs sm:text-sm font-bold text-neutral-950 line-clamp-2 overflow-hidden text-ellipsis leading-snug">
                        {product.name}
                      </h2>

                      <div className="pt-2 flex items-baseline gap-2 flex-wrap">
                        {isPriceOnRequest ? (
                          <span className="text-xs sm:text-sm font-semibold text-neutral-600">
                            Price on Request
                          </span>
                        ) : (
                          <>
                            <span className="text-sm sm:text-base font-extrabold text-neutral-950">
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
            className="absolute right-2 sm:right-5 lg:right-8 z-40 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-white backdrop-blur-md flex items-center justify-center transition-colors cursor-pointer shadow-lg"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Dot Indicators */}
      {count > 1 && (
        <div className="relative z-20 mt-4 sm:mt-5 flex items-center justify-center gap-2 px-4">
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
