'use client';

import { useState, useEffect } from 'react';
import { db } from '@/lib/firebase';
import { collection, query, orderBy, onSnapshot, limit } from 'firebase/firestore';
import { Shield, Smartphone, User, ArrowLeftRight, Clock, MapPin, Wallet } from 'lucide-react';
import { useLanguage } from '@/components/language-switcher';

interface AuditLogItem {
  id: string;
  timestamp?: any;
  action?: string;
  userId?: string;
  userName?: string;
  userRole?: string;
  nationalId?: string;
  activeDeviceId?: string;
  isGuest?: boolean;
  
  amount?: number;
  fromUser?: string;
  toUser?: string;
  walletBalanceAfter?: number;

  collectionName?: string;
  targetDocId?: string;
  oldStatus?: string;
  newStatus?: string;
  details?: string;
  location?: string | { lat: number; lng: number };
}

export default function ProtectionMonitoring() {
  const { t, language } = useLanguage();
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    if (!db) return;

    const logsRef = collection(db, 'audit_logs');
    const q = query(logsRef, orderBy('timestamp', 'desc'), limit(100));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const fetchedLogs = snapshot.docs.map((doc) => {
          const data = doc.data();
          return {
            id: doc.id,
            ...data,
          } as AuditLogItem;
        });
        setLogs(fetchedLogs);
        setLoading(false);
      },
      (error) => {
        console.error('خطأ في جلب سجلات المراقبة:', error);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, []);

  const formatTime = (ts: any) => {
    if (!ts) return t('غير محدد');
    try {
      const date = ts.toDate ? ts.toDate() : new Date(ts);
      return date.toLocaleString(language === 'ar' ? 'ar-EG' : 'en-US', {
        dateStyle: 'medium',
        timeStyle: 'medium',
      });
    } catch {
      return t('تاريخ غير صالح');
    }
  };

  return (
    <div className="p-6 bg-gray-900 text-white min-h-screen space-y-6" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <div className="flex items-center justify-between border-b border-gray-700 pb-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-emerald-400">
            <Shield size={26} />
          </div>
          <div>
            <h1 className="text-xl font-black text-white">{t('غرفة الحماية والمراقبة (تتبع الأنشطة والثغرات)')}</h1>
            <p className="text-xs text-gray-400 font-medium mt-0.5">{t('تسجيل حيوية كافة تحركات النظام، الأجهزة، والمشتركين لحظياً')}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 bg-emerald-900/30 border border-emerald-500/30 px-3 py-1.5 rounded-full">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping"></span>
          <span className="text-xs font-bold text-emerald-400">{t('البث المباشر نشط')}</span>
        </div>
      </div>

      {loading ? (
        <div className="p-12 text-center text-gray-400 text-sm font-bold animate-pulse">
          {t('جاري فتح قناة البث المباشر لمراقبة السجلات...')}
        </div>
      ) : logs.length === 0 ? (
        <div className="p-12 text-center text-gray-500 text-sm font-bold bg-gray-800/50 rounded-2xl border border-gray-800">
          {t('لا توجد سجلات مراقبة مسجلة حالياً في قاعدة البيانات.')}
        </div>
      ) : (
        <div className="space-y-4">
          {logs.map((log) => {
            const isGuestUser = log.isGuest || !log.userId || log.userRole === 'guest';
            
            const locationStr = typeof log.location === 'object' && log.location !== null
              ? `${t('خط عرض')}: ${log.location.lat}, ${t('خط طول')}: ${log.location.lng}`
              : (log.location ? String(log.location) : t('لم يتغير / غير متاح'));

            return (
              <div 
                key={log.id} 
                className="bg-gray-800 p-4 rounded-xl border-r-4 border-emerald-500 shadow-lg hover:border-emerald-400 transition-all space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-700/60 pb-2.5 text-xs">
                  <div className="flex items-center gap-2 text-gray-400">
                    <Clock size={14} className="text-emerald-400" />
                    <span className="font-mono text-gray-300">{formatTime(log.timestamp)}</span>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-1.5 bg-gray-900/80 px-2.5 py-1 rounded-lg border border-gray-700 text-gray-300 font-mono">
                      <Smartphone size={13} className="text-sky-400" />
                      <span>Device ID: {log.activeDeviceId || t('غير معرف')}</span>
                    </div>

                    <div className="bg-gray-900/80 px-2.5 py-1 rounded-lg border border-gray-700 text-gray-300 font-mono">
                      {t('الرقم القومي')}: <strong className="text-amber-400">{log.nationalId || 'N/A'}</strong>
                    </div>
                  </div>
                </div>

                <div className="bg-gray-900 p-4 rounded-xl border border-gray-700/80 space-y-2.5">
                  <div className="flex items-start gap-2">
                    {isGuestUser ? (
                      <span className="bg-amber-500/10 text-amber-400 border border-amber-500/20 text-[11px] font-black px-2 py-0.5 rounded-md flex-shrink-0 mt-0.5">
                        {t('زائر (Guest)')}
                      </span>
                    ) : (
                      <span className="bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[11px] font-black px-2 py-0.5 rounded-md flex-shrink-0 mt-0.5">
                        {log.userRole || t('مستخدم مسجل')}
                      </span>
                    )}

                    <p className="text-white text-sm font-medium leading-relaxed">
                      {t('بتاريخ')} <strong className="text-emerald-400">{formatTime(log.timestamp)}</strong>، 
                      {t('قام المستخدم')} <strong className="text-sky-300">{log.userName || (isGuestUser ? t('زائر غير مسجل') : 'N/A')}</strong> 
                      {(log.userId) && <span className="text-gray-400 font-mono text-xs"> (ID: {log.userId})</span>}
                      {log.collectionName && <>{t('في جدول')} <strong className="text-amber-300">{log.collectionName}</strong></>}
                      {log.details ? ` ${t('بإجراء')}: ${log.details}` : ` ${t('بتنفيذ عملية في النظام.')}`}
                    </p>
                  </div>

                  {(log.amount !== undefined || log.walletBalanceAfter !== undefined) && (
                    <div className="bg-emerald-950/40 border border-emerald-500/30 p-2.5 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-emerald-300 mt-2">
                      <div className="flex items-center gap-2">
                        <Wallet size={15} className="text-emerald-400" />
                        <span>{t('المبلغ المتعلق بالحركة')}: {log.amount ?? 0} {t('ج.م')}</span>
                        {log.fromUser && <span className="text-gray-400">({t('من')}: {log.fromUser})</span>}
                        {log.toUser && <span className="text-gray-400">({t('إلى')}: {log.toUser})</span>}
                      </div>
                      {log.walletBalanceAfter !== undefined && (
                        <span className="text-amber-400">{t('رصيد المحفظة الافتراضية بعد الحركة')}: {log.walletBalanceAfter} {t('ج.م')}</span>
                      )}
                    </div>
                  )}

                  <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-xs border-t border-gray-800 mt-2">
                    {(log.oldStatus || log.newStatus) ? (
                      <p className="text-blue-400 font-semibold flex items-center gap-1.5">
                        <span>{t('تغيير الحالة')}:</span>
                        <span className="line-through text-gray-500">{log.oldStatus || t('لا يوجد')}</span>
                        <ArrowLeftRight size={12} className="text-blue-400" />
                        <span className="text-emerald-400 font-bold">{log.newStatus || t('جديد')}</span>
                      </p>
                    ) : (
                      <p className="text-gray-500 text-xs">{t('الحالة: بدون تعديل مباشر للحالة')}</p>
                    )}

                    <p className="text-yellow-500 font-medium flex items-center gap-1">
                      <MapPin size={13} />
                      <span>{t('الموقع')}: {locationStr}</span>
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}