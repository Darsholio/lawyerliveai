'use client';

import React, { useEffect, useState } from 'react';
import { useFirestore } from '@/app/firebase/provider';
import { collection, query, orderBy, onSnapshot } from 'firebase/firestore';
import { useLanguage } from '@/components/language-switcher';
import { Bug, Clock, User, AlertTriangle } from 'lucide-react';

interface SystemErrorItem {
  id: string;
  errorMessage: string;
  errorStack?: string;
  userId?: string;
  userEmail?: string;
  createdAt: any;
  path?: string;
}

export default function SystemErrorsPage() {
  const db = useFirestore();
  const { t, language } = useLanguage();
  const [errors, setErrors] = useState<SystemErrorItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    if (!db) return;
    const q = query(
      collection(db, 'system_telemetry_errors'),
      orderBy('createdAt', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const fetchedErrors: SystemErrorItem[] = snapshot.docs.map(docSnap => ({
        id: docSnap.id,
        ...docSnap.data()
      } as SystemErrorItem));
      setErrors(fetchedErrors);
      setLoading(false);
    }, (error) => {
      console.error("Error fetching system errors:", error);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [db]);

  return (
    <div className="min-h-screen bg-slate-50 p-6 pt-24" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <div className="max-w-4xl mx-auto space-y-6">
        
        {/* هيدر الصفحة */}
        <div className="bg-white p-6 rounded-[2.2rem] shadow-sm border border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shadow-sm">
              <Bug size={24} strokeWidth={2.5} />
            </div>
            <div>
              <h1 className="text-xl font-black text-slate-900">{t('أخطاء النظام')}</h1>
              <p className="text-slate-500 text-xs mt-0.5 text-start">{t('رصد الأخطاء')}</p>
            </div>
          </div>
        </div>

        {/* قائمة الأخطاء */}
        <div className="space-y-3">
          {loading ? (
            <div className="flex justify-center items-center py-20 text-rose-600">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-rose-600"></div>
            </div>
          ) : errors.length === 0 ? (
            <div className="text-center py-20 bg-white rounded-3xl border border-slate-200 shadow-sm p-8">
              <AlertTriangle className="w-12 h-12 text-emerald-500 mx-auto mb-3 opacity-80" />
              <h3 className="text-lg font-bold text-slate-900">{t('لا توجد أخطاء مسجلة حتى الآن')}</h3>
              <p className="text-slate-500 text-sm mt-1">{t('الدنيا تمام ومنظومة العمل سارية بكفاءة عالية')}</p>
            </div>
          ) : (
            errors.map((err) => {
              const dateObj = err.createdAt?.seconds ? new Date(err.createdAt.seconds * 1000) : new Date();
              return (
                <div key={err.id} className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <div className="p-2 bg-rose-50 text-rose-600 rounded-xl mt-1">
                        <Bug size={18} />
                      </div>
                      <div>
                        <h2 className="font-bold text-slate-900 text-sm sm:text-base break-words">
                          {err.errorMessage}
                        </h2>
                        {err.path && (
                          <span className="inline-block mt-1 px-2 py-0.5 bg-slate-100 text-slate-600 text-[10px] font-mono rounded-md">
                            Path: {err.path}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 text-xs text-slate-500">
                    <div className="flex items-center gap-1.5">
                      <User size={14} />
                      <span>{err.userId ? `UID: ${err.userId.substring(0, 8)}...` : t('زائر')}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-amber-700 font-medium">
                      <Clock size={14} />
                      <span>{dateObj.toLocaleString('ar-EG')}</span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

      </div>
    </div>
  );
}