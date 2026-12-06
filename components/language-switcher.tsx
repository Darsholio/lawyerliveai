'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { Languages } from 'lucide-react';
import { Button } from './ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '@/lib/firebase';

type LanguageType = 'ar' | 'en';

type LanguageContextType = {
  language: LanguageType;
  setLanguage: (language: LanguageType) => void;
  t: (text: string) => string;
  refreshCache: () => Promise<void>;
};

export const LanguageContext = createContext<LanguageContextType | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const CACHE_KEY = 'lawyer_live_ai_dictionary';
  const TIME_KEY = 'lawyer_live_ai_dict_time';

  // تعريف اللغة مرة واحدة بـ Initializer Function عشان تقرأ من localStorage فوراً من غير Flicker
  const [language, setLanguageState] = useState<LanguageType>(() => {
    if (typeof window !== 'undefined') {
      const savedLang = localStorage.getItem('lawyer_live_lang') as LanguageType;
      if (savedLang === 'ar' || savedLang === 'en') return savedLang;
    }
    return 'ar';
  });

  // تعريف القاموس بـ Initializer Function عشان يحمل الكاش فوراً من أول رندرة
  const [dictionary, setDictionary] = useState<Record<string, string>>(() => {
    if (typeof window !== 'undefined') {
      const cachedDict = localStorage.getItem(CACHE_KEY);
      if (cachedDict) {
        try {
          return JSON.parse(cachedDict);
        } catch (e) {
          return {};
        }
      }
    }
    return {};
  });

  const getCacheDuration = () => {
    try {
      const savedSettings = localStorage.getItem('lawyer_live_sync_settings');
      if (savedSettings) {
        const parsed = JSON.parse(savedSettings);
        const interval = parsed.interval; // 'realtime' | 'weekly' | 'monthly' | 'yearly'
        
        if (interval === 'realtime') return 0;
        if (interval === 'weekly') return 7 * 24 * 60 * 60 * 1000;
        if (interval === 'monthly') return 30 * 24 * 60 * 60 * 1000;
        if (interval === 'yearly') return 365 * 24 * 60 * 60 * 1000;
      }
    } catch (e) {
      console.error("Error reading sync interval:", e);
    }
    return 0;
  };

  const fetchDictionary = async (forceRefresh = false) => {
    const cachedDict = localStorage.getItem(CACHE_KEY);
    const cachedTime = localStorage.getItem(TIME_KEY);
    const now = Date.now();
    const currentDuration = getCacheDuration();

    if (!forceRefresh && currentDuration > 0 && cachedDict && cachedTime && (now - Number(cachedTime) < currentDuration)) {
      try {
        setDictionary(JSON.parse(cachedDict));
        return;
      } catch (err) {
        console.error("Error parsing cached dictionary:", err);
      }
    }

    try {
      const querySnapshot = await getDocs(collection(db, 'manage_translation'));
      const dictMap: Record<string, string> = {};
      
      querySnapshot.forEach((docSnap) => {
        const data = docSnap.data();
        if (data.ar && data.en) {
          dictMap[data.ar.trim()] = data.en.trim();
        }
      });

      setDictionary(dictMap);
      localStorage.setItem(CACHE_KEY, JSON.stringify(dictMap));
      localStorage.setItem(TIME_KEY, now.toString());
    } catch (error) {
      console.error("Error fetching translations from Firestore:", error);
      if (cachedDict) {
        try {
          setDictionary(JSON.parse(cachedDict));
        } catch (e) {
          console.error("Error fallback cache:", e);
        }
      }
    }
  };
  
  const refreshCache = async () => {
    localStorage.removeItem(CACHE_KEY);
    localStorage.removeItem(TIME_KEY);
    await fetchDictionary(true);
  };

  useEffect(() => {
    fetchDictionary();

    const handleStorageChange = () => {
      fetchDictionary(true);
    };
    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  useEffect(() => {
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = language;
  }, [language]);

  const setLanguage = (lang: LanguageType) => {
    setLanguageState(lang);
    localStorage.setItem('lawyer_live_lang', lang);
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
  };

  const t = (text: string) => {
    if (!text) return '';
    if (language === 'ar') return text;
    
    const trimmedText = text.trim();
    if (dictionary[trimmedText]) {
      return dictionary[trimmedText];
    }

    const lowerKey = trimmedText.toLowerCase();
    const foundKey = Object.keys(dictionary).find(k => k.toLowerCase() === lowerKey);
    if (foundKey) {
      return dictionary[foundKey];
    }

    return text;
  };

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t, refreshCache }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function LanguageSwitcher() {
  const context = useContext(LanguageContext);
  if (!context) return null;

  const { language, setLanguage } = context;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="rounded-2xl bg-slate-100 hover:bg-slate-200">
          <Languages className="h-5 w-5 text-slate-800" />
          <span className="sr-only">Toggle language</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="rounded-xl shadow-lg border-slate-100">
        <DropdownMenuItem 
          onClick={() => setLanguage('ar')}
          className={`cursor-pointer font-bold ${language === 'ar' ? 'text-indigo-600 bg-indigo-50' : ''}`}
        >
          العربية (AR)
        </DropdownMenuItem>
        <DropdownMenuItem 
          onClick={() => setLanguage('en')}
          className={`cursor-pointer font-bold ${language === 'en' ? 'text-indigo-600 bg-indigo-50' : ''}`}
        >
          English (EN)
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
}