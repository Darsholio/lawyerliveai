'use client';

import React, { useMemo, type ReactNode } from 'react';
// تم تصحيح المسار ليرى ملف provider.tsx الذي بجانبه
import { FirebaseProvider } from './provider'; 
import { initializeFirebase } from '@/lib/firebase'; 

export function FirebaseClientProvider({ children }: { children: ReactNode }) {
  const firebaseServices = useMemo(() => initializeFirebase(), []);

  return (
    <FirebaseProvider
      firebaseApp={firebaseServices.app} 
      auth={firebaseServices.auth}
      firestore={firebaseServices.firestore}
    >
      {children}
    </FirebaseProvider>
  );
}