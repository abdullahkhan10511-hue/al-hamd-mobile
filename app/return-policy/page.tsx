import { permanentRedirect } from 'next/navigation';

export default function ReturnPolicyRedirectPage() {
  permanentRedirect('/refund-policy');
}

