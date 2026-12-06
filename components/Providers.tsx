'use client';
import React from 'react';
import { AppProgressBar as ProgressBar } from 'next-nprogress-bar';
import { LanguageProvider } from '@/components/language-switcher';
import { FirebaseProvider } from '@/app/firebase/provider';
import { firebaseApp, db, auth } from '@/lib/firebase';

const Providers = ({ children }: { children: React.ReactNode }) => {
  return (
    <FirebaseProvider firebaseApp={firebaseApp} firestore={db} auth={auth}>
      <LanguageProvider>
        <ProgressBar height="4px" color="#4f46e5" options={{ showSpinner: false }} shallowRouting />
        {children}
      </LanguageProvider>
    </FirebaseProvider>
  );
};

export default Providers;