'use client';

import { useState, useEffect } from 'react';
// تصحيح المسار للوصول إلى الـ emitter الذي صلحناه
import { errorEmitter } from '@/app/firebase/error-emitter';

/**
 * مكون خفي يراقب أخطاء قاعدة البيانات ويقوم بتمريرها للنظام
 */
export function FirebaseErrorListener() {
  // استخدام النوع Any مؤقتاً لتفادي تعارض الملفات المفقودة
  const [error, setError] = useState<any>(null);

  useEffect(() => {
    const handleError = (err: any) => {
      console.error("Firebase Error Caught by Listener:", err);
      setError(err);
    };

    // الاشتراك في أحداث الأخطاء
    errorEmitter.on('permission-error', handleError);

    return () => {
      errorEmitter.off('permission-error', handleError);
    };
  }, []);

  // إذا تم رصد خطأ، نقوم بـ "رميه" ليتم التقاطه بواسطة Next.js Error Boundary
  if (error) {
    throw error;
  }

  return null;
}