import { NextRequest, NextResponse } from 'next/server';
import { getHomeCarouselData } from '@/lib/db/homeCarousel';
import { getCustomerSession } from '@/lib/db/customerSession';
import { sanitizeProductForPublic } from '@/lib/productSanitizer';

export async function GET(request: NextRequest) {
  try {
    const session = await getCustomerSession(request).catch(() => null);
    const tier =
      session?.customerType === 'SUPER_WHOLESALE'
        ? 'SUPER_WHOLESALE'
        : session?.customerType === 'WHOLESALE'
          ? 'WHOLESALE'
          : 'RETAIL';

    if (tier === 'RETAIL') {
      const data = await getHomeCarouselData();
      const sanitized = data.products.map((p) => sanitizeProductForPublic(p, 'RETAIL'));
      return NextResponse.json(
        {
          success: true,
          heading: data.heading,
          mode: data.mode,
          count: data.count,
          products: sanitized,
        },
        {
          headers: {
            'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=60',
          },
        }
      );
    }

    // Authenticated wholesale/super-wholesale customer: overlay tier pricing safely without caching publicly
    const rawData = await getHomeCarouselData({ projectPublic: false });
    const sanitized = rawData.products.map((p) => sanitizeProductForPublic(p, tier));
    return NextResponse.json(
      {
        success: true,
        heading: rawData.heading,
        mode: rawData.mode,
        count: rawData.count,
        products: sanitized,
      },
      {
        headers: {
          'Cache-Control': 'private, no-store',
        },
      }
    );
  } catch (err) {
    console.error('Error in GET /api/home-carousel:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load home carousel.' },
      { status: 500 }
    );
  }
}

