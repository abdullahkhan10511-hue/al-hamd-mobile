import { assertSameOrigin, createCsrfForbiddenResponse } from '@/lib/security/csrf';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/db/requireAdmin';
import { revokeResetToken } from '@/lib/db/repositories/passwordReset';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!assertSameOrigin(request).ok) {
      return createCsrfForbiddenResponse();
    }
    const auth = await requireAdmin(request, ['staff.reset_passwords', 'staff.manage']);
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!id) {
      return NextResponse.json({ success: false, error: 'Missing token ID' }, { status: 400 });
    }

    const success = await revokeResetToken(id);
    return NextResponse.json({ success, message: 'Password reset link has been revoked.' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Server error revoking reset token';
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}
