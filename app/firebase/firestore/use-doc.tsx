'use client';
    
import { useState, useEffect } from 'react';
import {
  DocumentReference,
  onSnapshot,
  DocumentData,
  FirestoreError,
  DocumentSnapshot,
} from 'firebase/firestore';

// تصحيح المسار للوصول إلى نظام الإنذار الذي صلحناه
import { errorEmitter } from '../error-emitter';

/** إضافة حقل المعرف ID للبيانات */
type WithId<T> = T & { id: string };

export interface UseDocResult<T> {
  data: WithId<T> | null;
  isLoading: boolean;
  error: FirestoreError | Error | null;
}

/** تعريف الخطأ محلياً لتجنب مشاكل الملفات المفقودة */
const createPermissionError = (path: string) => {
  return {
    message: `Permission denied (get) at ${path}`,
    code: 'permission-denied',
    operation: 'get',
    path
  };
};

export function useDoc<T = any>(
  memoizedDocRef: DocumentReference<DocumentData> | null | undefined,
): UseDocResult<T> {
  const [data, setData] = useState<WithId<T> | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<FirestoreError | Error | null>(null);

  useEffect(() => {
    if (!memoizedDocRef) {
      setData(null);
      setIsLoading(false);
      setError(null);
      return;
    }

    setIsLoading(true);
    setError(null);

    const unsubscribe = onSnapshot(
      memoizedDocRef,
      (snapshot: DocumentSnapshot<DocumentData>) => {
        if (snapshot.exists()) {
          setData({ ...(snapshot.data() as T), id: snapshot.id });
        } else {
          setData(null);
        }
        setError(null);
        setIsLoading(false);
      },
      (err: FirestoreError) => {
        // إنشاء الخطأ السياقي باستخدام الدالة المحلية
        const contextualError = createPermissionError(memoizedDocRef.path);

        setError(contextualError as any);
        setData(null);
        setIsLoading(false);

        // إطلاق التنبيه في النظام العالمي
        errorEmitter.emit('permission-error', contextualError as any);
      }
    );

    return () => unsubscribe();
  }, [memoizedDocRef]);

  return { data, isLoading, error };
}