'use client';

import { useState, useEffect } from 'react';
import Script from 'next/script';
import { Toaster } from './ui/toaster';
import { LanguageContext } from './language-switcher';
// تصحيح المسار ليتوافق مع مكان ملف الـ Provider الجديد
import { FirebaseClientProvider } from '@/app/firebase/client-provider'; 
import { SplashScreen } from './splash-screen';
import { Header } from './landing/header';

export function RootClientLayout({ children }: { children: React.ReactNode }) {
  const [language, setLanguage] = useState('ar');
  const [showSplash, setShowSplash] = useState(true);

  useEffect(() => {
    // تحديث اتجاه الصفحة بناءً على اللغة
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    
    // إخفاء شاشة الترحيب بعد ثانيتين
    const timer = setTimeout(() => setShowSplash(false), 2000);
    return () => clearTimeout(timer);
  }, [language]);

  return (
    <LanguageContext.Provider value={{ language, setLanguage }}>
      <FirebaseClientProvider>
        {showSplash && <SplashScreen />}
        <div style={{ visibility: showSplash ? 'hidden' : 'visible', minHeight: '100vh' }}>
          <Header />
          <main>{children}</main>
        </div>
        <Toaster />
        <Script
          src={`https://maps.googleapis.com/maps/api/js?key=${process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY}&libraries=places`}
          strategy="lazyOnload" // تم تغييره لضمان عدم تعليق التحميل الأساسي
        />
      </FirebaseClientProvider>
    </LanguageContext.Provider>
  );
}