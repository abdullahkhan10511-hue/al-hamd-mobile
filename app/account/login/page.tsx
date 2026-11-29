'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function AccountLoginRedirect() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/login');
  }, [router]);

  return (
    <div className="min-h-screen bg-white flex items-center justify-center text-xs text-neutral-500">
      Redirecting to AL-HAMD Customer Sign In...
    </div>
  );
}
