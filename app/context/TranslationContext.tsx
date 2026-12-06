'use client';

import React, { createContext, useContext, useState, useEffect, useTransition } from 'react';
import { useFirestore } from '@/app/firebase/provider';
import { collection, getDocs } from 'firebase/firestore';

interface TranslationContextType {
  currentLang: 'ar' | 'en';
  setLang: (lang: 'ar' | 'en') => void;
  t: (text: string) => string;
  loading: boolean;
}

const TranslationContext = createContext<TranslationContextType | undefined>(undefined);

export function TranslationProvider({ children }: { children: React.ReactNode }) {
  const db = useFirestore();
  const [translations, setTranslations] = useState<Record<string, { ar: string, en: string }>>({});
  const [, startTransition] = useTransition();
  
  // استرجاع اللغة المخزنة من الـ localStorage لمنع رجوعها عند الـ Refresh
  const [currentLang, setCurrentLang] = useState<'ar' | 'en'>(() => {
    if (typeof window !== 'undefined') {
      const savedLang = localStorage.getItem('app_lang');
      if (savedLang === 'en' || savedLang === 'ar') {
        return savedLang;
      }
    }
    return 'ar';
  });

  const [loading, setLoading] = useState(true);

  // تحديث اتجاه الصفحة والـ lang مع كل تغيير للغة لحظياً
  useEffect(() => {
    document.documentElement.dir = currentLang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = currentLang;
  }, [currentLang]);

  // جلب الترجمات من مجموعة manage_translation في الفايرستور
  useEffect(() => {
    if (!db) return;
    const fetchAll = async () => {
      try {
        const querySnapshot = await getDocs(collection(db, 'manage_translation'));
        const map: Record<string, { ar: string, en: string }> = {};
        querySnapshot.forEach((docSnap) => {
          const data = docSnap.data();
          const docId = docSnap.id.trim();
          
          map[docId] = {
            ar: data.ar || docId.replace(/_/g, ' '),
            en: data.en || docId,
          };
          
          const spacedKey = docId.replace(/_/g, ' ');
          map[spacedKey] = map[docId];

          if (data.ar) {
            const cleanAr = data.ar.trim();
            map[cleanAr] = map[docId];
            map[cleanAr.replace(/\s+/g, '_')] = map[docId];
          }
        });
        setTranslations(map);
      } catch (error) {
        console.error("Error loading translations:", error);
      } finally {
        setLoading(false);
      }
    };
    fetchAll();
  }, [db]);

  // دالة الترجمة اللحظية الفورية
  const t = (text: string): string => {
    if (!text) return '';
    const cleanText = text.trim();
    if (currentLang === 'ar') {
      return cleanText;
    }

    const keyWithUnderscore = cleanText.replace(/\s+/g, '_');
    const keyWithSpaces = cleanText.replace(/_/g, ' ');

    if (translations[cleanText]) {
      return translations[cleanText].en;
    }
    if (translations[keyWithUnderscore]) {
      return translations[keyWithUnderscore].en;
    }
    if (translations[keyWithSpaces]) {
      return translations[keyWithSpaces].en;
    }

    return cleanText; 
  };

  const setLang = (lang: 'ar' | 'en') => {
    startTransition(() => {
      setCurrentLang(lang);
      if (typeof window !== 'undefined') {
        localStorage.setItem('app_lang', lang);
      }
      document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
      document.documentElement.lang = lang;
    });
  };

  return (
    <TranslationContext.Provider value={{ currentLang, setLang, t, loading }}>
      {children}
    </TranslationContext.Provider>
  );
}

export function useTranslation() {
  const context = useContext(TranslationContext);
  if (!context) {
    throw new Error('useTranslation must be used within a TranslationProvider');
  }
  return context;
}