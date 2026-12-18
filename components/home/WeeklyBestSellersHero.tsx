'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
import type { Product } from '@/types';
import { formatPrice, DEFAULT_PRODUCT_IMAGE } from '@/lib/utils';
import { getCategoryPlaceholder } from '@/lib/placeholders';
import { useCustomerAuth } from '@/context/CustomerAuthContext';
import { getProductEffectivePrice } from '@/lib/wholesale';

interface WeeklyBestSellersHeroProps {
  heading: string;
  initialProducts: Product[];
}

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
    }, 3600);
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

  const stepDeg = 360 / count;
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
      className="relative w-full overflow-hidden bg-neutral-950 text-white pt-20 sm:pt-24 pb-10 sm:pb-14 min-h-[540px] sm:min-h-[600px] lg:min-h-[640px] flex flex-col justify-between select-none focus:outline-none"
    >
      {/* Subtle ambient spotlight behind front card */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(255,255,255,0.12)_0%,rgba(23,23,23,0.4)_45%,rgba(10,10,10,1)_80%)]"
      />

      {/* Section Heading */}
      <div className="relative z-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold uppercase tracking-widest text-neutral-200 mb-2.5">
          <Sparkles className="w-3 h-3 text-amber-400" />
          <span>AL-HAMD SHOP</span>
        </div>
        <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-white">
          {displayHeading}
        </h1>
      </div>

      {/* 3D Ring Stage (fixed height to prevent layout shift) */}
      <div className="relative z-10 w-full max-w-6xl mx-auto px-4 flex items-center justify-center my-4 sm:my-6">
        {/* Left Arrow */}
        {count > 1 && (
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous product"
            className="absolute left-2 sm:left-4 lg:left-6 z-40 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 text-white backdrop-blur-md flex items-center justify-center transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        {/* 3D Perspective Container */}
        <div
          className="relative w-full h-[330px] sm:h-[370px] lg:h-[400px] flex items-center justify-center [--ring-radius:190px] sm:[--ring-radius:310px] lg:[--ring-radius:410px]"
          style={{ perspective: '1200px' }}
        >
          <div
            className="relative w-[210px] sm:w-[245px] lg:w-[265px] h-[300px] sm:h-[340px] lg:h-[365px]"
            style={{ transformStyle: 'preserve-3d' }}
          >
            {products.map((product, index) => {
              let diff = (index - activeIndex) % count;
              if (diff < 0) diff += count;
              if (diff > count / 2) diff -= count;

              const absDiff = Math.abs(diff);
              const angleDeg = diff * stepDeg;
              const rad = (angleDeg * Math.PI) / 180;
              const depth = Math.cos(rad); // 1 at front, -1 at back

              const isFront = absDiff === 0;
              const isNearSide = absDiff === 1;
              const isMidSide = absDiff === 2;

              const scale = isFront ? 1 : Math.max(0.62, 0.64 + 0.3 * ((depth + 1) / 2));
              const opacity = isFront ? 1 : isNearSide ? 0.72 : isMidSide ? 0.36 : 0.12;
              const brightness = isFront ? 1 : isNearSide ? 0.75 : isMidSide ? 0.5 : 0.35;
              const zIndex = Math.round((depth + 1) * 20) + (isFront ? 20 : 0);

              const rawImg = getCardImageSrc(product);
              const placeholderSrc = getCategoryPlaceholder(
                product.categorySlug || product.category,
                product.name
              );
              const imageSrc = rawImg && !failedImages[product.id] ? rawImg : placeholderSrc;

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
                  aria-hidden={!isFront && !isNearSide}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    transform: `rotateY(${angleDeg}deg) translateZ(var(--ring-radius)) scale(${scale})`,
                    opacity,
                    filter: `brightness(${brightness})`,
                    zIndex,
                    pointerEvents: absDiff <= 2 ? 'auto' : 'none',
                    transition: prefersReducedMotion
                      ? 'none'
                      : 'transform 650ms cubic-bezier(0.22, 1, 0.36, 1), opacity 550ms ease, filter 550ms ease',
                    willChange: 'transform, opacity',
                  }}
                >
                  <Link
                    href={href}
                    draggable={false}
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
                    className={`group flex flex-col h-full w-full rounded-3xl overflow-hidden bg-white text-neutral-950 border transition-shadow ${
                      isFront
                        ? 'border-white/80 shadow-[0_24px_60px_rgba(0,0,0,0.65)] ring-1 ring-white/30'
                        : 'border-white/20 shadow-lg'
                    }`}
                  >
                    {/* Product Image */}
                    <div className="relative w-full aspect-square bg-neutral-100 overflow-hidden shrink-0">
                      <Image
                        src={imageSrc}
                        alt={product.name}
                        fill
                        priority={isFront}
                        loading={isFront ? 'eager' : 'lazy'}
                        sizes="(max-width: 640px) 210px, (max-width: 1024px) 245px, 265px"
                        className="object-contain p-3 sm:p-4 transition-transform duration-300 group-hover:scale-105"
                        onError={() => {
                          setFailedImages((prev) => ({ ...prev, [product.id]: true }));
                        }}
                      />
                    </div>

                    {/* Product Name & Price */}
                    <div className="flex-1 flex flex-col justify-between p-3.5 sm:p-4 bg-white">
                      <h2 className="text-xs sm:text-sm font-bold text-neutral-950 line-clamp-2 leading-snug">
                        {product.name}
                      </h2>

                      <div className="mt-2 flex items-baseline gap-2 flex-wrap">
                        {isPriceOnRequest ? (
                          <span className="text-xs font-semibold text-neutral-600">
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
            className="absolute right-2 sm:right-4 lg:right-6 z-40 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 text-white backdrop-blur-md flex items-center justify-center transition-colors cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Dot Indicators */}
      {count > 1 && (
        <div className="relative z-20 flex items-center justify-center gap-2 px-4">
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

