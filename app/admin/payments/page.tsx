import { redirect } from 'next/navigation';

/**
 * Payment Verification is now part of Orders (one orders system).
 * Old links / bookmarks land on the "Payment pending" tab. No data is affected.
 */
export default function PaymentsRedirectPage() {
  redirect('/admin/orders?tab=payment-pending');
}
