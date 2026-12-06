// Lawyer_live_ai_sync/useSuperAdminRouteTracker.ts

'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { registerRouteForSuperAdmin } from './syncConfig';

/**
 * هوك خفيف جداً وموفر للأداء لتتبع وتسجيل المسارات تلقائياً
 */
export function useSuperAdminRouteTracker(isSuperAdmin: boolean = true) {
  const pathname = usePathname();

  useEffect(() => {
    if (pathname) {
      registerRouteForSuperAdmin(pathname, isSuperAdmin);
    }
  }, [pathname, isSuperAdmin]);
}