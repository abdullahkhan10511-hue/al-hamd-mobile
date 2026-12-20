import { NextRequest, NextResponse } from 'next/server';
import { isDbConfigured } from '@/lib/db/mysql';
import { getActivityLogs, logActivity } from '@/lib/db/repositories/activity';
import { requireAdmin } from '@/lib/db/requireAdmin';
import { getAdminSessionAsync, unauthorizedResponse, forbiddenResponse, hasAdminPermission } from '@/lib/db/adminAuth';

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, ['dashboard.view', 'staff.view', 'settings.view']);
    if (!auth.ok) return auth.response;
    const session = auth.session;

    if (!isDbConfigured()) {
      return NextResponse.json({ success: true, count: 0, logs: [] });
    }

    const { searchParams } = new URL(request.url);
    const limit = parseInt(searchParams.get('limit') || '150', 10);

    const logs = await getActivityLogs(limit);
    return NextResponse.json({ success: true, count: logs.length, logs });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Server error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAdmin(request);
    if (!auth.ok) return auth.response;
    const session = auth.session;
    if (!session.isOwner && (!Array.isArray(session.permissions) || session.permissions.length === 0)) {
      return forbiddenResponse('Forbidden: Insufficient permissions to record activity logs.');
    }

    const body = await request.json();
    const log = await logActivity({
      adminEmail: session.email,
      action: body.action || 'System Action',
      target: body.target || 'General',
      details: body.details,
    });

    return NextResponse.json({ success: true, log }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to record activity log' }, { status: 500 });
  }
}
