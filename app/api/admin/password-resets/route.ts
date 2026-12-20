import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/db/requireAdmin';
import { getAllResetRequests } from '@/lib/db/repositories/passwordReset';

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, ['staff.reset_passwords', 'staff.view', 'staff.manage']);
    if (!auth.ok) return auth.response;

    const requests = await getAllResetRequests();
    return NextResponse.json({
      success: true,
      count: requests.length,
      requests,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Server error fetching reset requests';
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}
