import React from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';

export interface PageHeaderBreadcrumbItem {
  label: string;
  href?: string;
}

export interface PageHeaderProps {
  title: string;
  subtitle?: string | null;
  eyebrow?: string;
  breadcrumb?: PageHeaderBreadcrumbItem[];
  count?: string | number | null;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}

/**
 * Shared light page header extracted from /shop.
 * Server-renderable (no client state) to prevent layout shift or dark-banner flash.
 */
export function PageHeader({
  title,
  subtitle,
  eyebrow,
  breadcrumb,
  count,
  actions,
  children,
  className = '',
}: PageHeaderProps) {
  const cleanSubtitle = typeof subtitle === 'string' ? subtitle.trim() : '';
  const hasCount = count !== undefined && count !== null && String(count).trim() !== '';

  return (
    <div className={`mb-8 ${className}`}>
      {breadcrumb && breadcrumb.length > 0 ? (
        <nav
          aria-label="Breadcrumb"
          className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-neutral-400 uppercase flex-wrap"
        >
          {breadcrumb.map((item, idx) => {
            const isLast = idx === breadcrumb.length - 1;
            return (
              <React.Fragment key={`${item.label}-${idx}`}>
                {idx > 0 && <ChevronRight className="w-3.5 h-3.5 shrink-0 text-neutral-300" />}
                {item.href && !isLast ? (
                  <Link href={item.href} className="hover:text-neutral-950 transition-colors">
                    {item.label}
                  </Link>
                ) : (
                  <span className={isLast ? 'text-neutral-700' : undefined}>{item.label}</span>
                )}
              </React.Fragment>
            );
          })}
        </nav>
      ) : eyebrow ? (
        <p className="text-xs font-semibold tracking-wider text-neutral-400 uppercase">
          {eyebrow}
        </p>
      ) : null}

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mt-1">
        <div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-neutral-950">
            {title}
          </h1>
          {(cleanSubtitle || hasCount) && (
            <p className="text-sm text-neutral-500 mt-1 max-w-2xl">
              {cleanSubtitle}
              {cleanSubtitle && hasCount ? (
                <span className="text-neutral-400"> · {count}</span>
              ) : !cleanSubtitle && hasCount ? (
                count
              ) : null}
            </p>
          )}
        </div>

        {actions ? <div className="flex items-center gap-3 shrink-0">{actions}</div> : null}
      </div>

      {children}
    </div>
  );
}

