import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/db/requireAdmin';
import { assertSameOrigin, createCsrfForbiddenResponse } from '@/lib/security/csrf';
import { HomeCarouselSettingsSchema } from '@/lib/db/siteUiSettings';
import {
  getHomeCarouselSettings,
  saveHomeCarouselSettings,
} from '@/lib/db/repositories/siteUiSettings';
import {
  getHomeCarouselData,
  invalidateHomeCarouselCache,
} from '@/lib/db/homeCarousel';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, [
      'content.homepage',
      'settings.appearance',
      'settings.view',
      'settings.edit',
    ]);
    if (!auth.ok) return auth.response;

    const [{ settings, source, tableExists }, preview] = await Promise.all([
      getHomeCarouselSettings(),
      getHomeCarouselData({ bypassCache: true }),
    ]);

    return NextResponse.json(
      {
        success: true,
        settings,
        previewProducts: preview.products,
        heading: preview.heading,
        source,
        tableExists,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('Error in GET /api/admin/home-carousel:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load Home Carousel settings.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

async function handleSave(request: NextRequest) {
  try {
    if (!assertSameOrigin(request).ok) {
      return createCsrfForbiddenResponse();
    }

    const auth = await requireAdmin(request, [
      'content.homepage',
      'settings.appearance',
      'settings.edit',
    ]);
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON request payload.' },
        { status: 400 }
      );
    }

    const parsed = HomeCarouselSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'Invalid Home Carousel settings.',
        },
        { status: 400 }
      );
    }

    const saveResult = await saveHomeCarouselSettings(parsed.data, auth.session.email);
    if (!saveResult.success) {
      return NextResponse.json(
        { success: false, error: saveResult.error || 'Failed to save settings.' },
        { status: 500 }
      );
    }

    // Clear the 5-minute public server cache immediately when admin saves
    invalidateHomeCarouselCache();

    const preview = await getHomeCarouselData({ bypassCache: true });

    return NextResponse.json(
      {
        success: true,
        settings: saveResult.settings || parsed.data,
        previewProducts: preview.products,
        heading: preview.heading,
        message: 'Home Carousel settings saved and cache cleared.',
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('Error in POST /api/admin/home-carousel:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to save Home Carousel settings.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  return handleSave(request);
}

export async function PUT(request: NextRequest) {
  return handleSave(request);
}

