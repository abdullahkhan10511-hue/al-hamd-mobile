import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/db/requireAdmin';
import {
  getAllInquiriesFromDb,
  getInquiriesStatsFromDb,
} from '@/lib/db/repositories/inquiries';
import { InquiryStatus, InquiryPriority, InquiryType, CustomerInquiry } from '@/types/admin';
import fs from 'fs';
import { getDataFilePath } from '@/lib/storage/dataDir';

function readFallbackInquiriesJsonl(): CustomerInquiry[] {
  try {
    const filePath = getDataFilePath('inquiries-fallback.jsonl');
    if (!fs.existsSync(filePath)) return [];
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/).filter((l) => l.trim().length > 0);
    const items: CustomerInquiry[] = [];
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line);
        if (parsed && parsed.id) items.push(parsed);
      } catch {}
    }
    return items.reverse();
  } catch {
    return [];
  }
}

export async function GET(request: NextRequest) {
  let fallbackInquiries: CustomerInquiry[] = [];
  try {
    const auth = await requireAdmin(request, ['inquiries.view', 'inquiries.manage', 'customers.view', 'orders.view']);
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search') || undefined;
    const status = (searchParams.get('status') as InquiryStatus) || undefined;
    const priority = (searchParams.get('priority') as InquiryPriority) || undefined;
    const inquiryType = (searchParams.get('type') || searchParams.get('inquiryType')) as InquiryType || undefined;
    const page = parseInt(searchParams.get('page') || '1', 10);
    const limit = parseInt(searchParams.get('limit') || '50', 10);

    fallbackInquiries = readFallbackInquiriesJsonl().filter((item) => {
      if (status && status !== ('ALL' as any) && item.status !== status) return false;
      if (priority && priority !== ('ALL' as any) && item.priority !== priority) return false;
      if (inquiryType && inquiryType !== ('ALL' as any) && item.inquiryType !== inquiryType) return false;
      if (search && search.trim()) {
        const q = search.trim().toLowerCase();
        const hit =
          item.name?.toLowerCase().includes(q) ||
          item.phone?.toLowerCase().includes(q) ||
          item.email?.toLowerCase().includes(q) ||
          item.subject?.toLowerCase().includes(q) ||
          item.referenceNo?.toLowerCase().includes(q) ||
          item.orderNumber?.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    const [{ inquiries, total }, stats] = await Promise.all([
      getAllInquiriesFromDb({
        search,
        status,
        priority,
        inquiryType,
        page,
        limit,
      }),
      getInquiriesStatsFromDb(),
    ]);

    const merged = [...fallbackInquiries, ...inquiries];
    return NextResponse.json({
      success: true,
      inquiries: merged,
      total: total + fallbackInquiries.length,
      page,
      limit,
      stats,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err: any) {
    console.error('Error fetching admin inquiries:', err);
    const isMissingTable =
      err?.code === 'ER_NO_SUCH_TABLE' ||
      err?.errno === 1146 ||
      /doesn't exist/i.test(err?.message || '');
    if (isMissingTable) {
      return NextResponse.json({
        success: true,
        inquiries: fallbackInquiries,
        total: fallbackInquiries.length,
        page: 1,
        limit: 50,
        stats: {
          totalCount: fallbackInquiries.length,
          newCount: fallbackInquiries.length,
          inProgressCount: 0,
          resolvedCount: 0,
          highOrUrgentCount: 0,
        },
        setupRequired: true,
        warning:
          'The customer_inquiries table is missing in the database. Run scripts/migrations/add_customer_inquiries.sql in phpMyAdmin to enable inquiries. Any fallback file submissions are shown below.',
      }, { headers: { 'Cache-Control': 'no-store' } });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to fetch inquiries.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
