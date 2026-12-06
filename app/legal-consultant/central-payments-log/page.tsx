'use client';

import React, { useState, useEffect } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { useUser, useFirestore } from '@/app/firebase/provider';
import { useRouter } from 'next/navigation';

import { Card, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Loader2, ShieldAlert, Wallet, DollarSign, Timer, Users, ShieldCheck } from 'lucide-react';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import { useLanguage } from '@/components/language-switcher';

// المعرّف الوحيد للسوبر أدمن
const SUPER_ADMIN_ID = 'XHRJQedcrcVNpSHGCwUWiCwlQdq2';

const formatDurationTotal = (totalSeconds: number) => {
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    return `${h} ساعة و ${m} دقيقة`;
};

type KashierBalances = {
  availableBalance: number;
  totalBalance: number;
  ongoingTransfers: number;
  holdBalance: number;
  currency: string;
};

export default function CentralPaymentsLogPage() {
  const { user, isUserLoading } = useUser();
  const firestore = useFirestore();
  const router = useRouter();
  const { t, language } = useLanguage();

  const [isLoadingPage, setIsLoadingPage] = useState(true);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [isLoadingData, setIsLoadingData] = useState(true);

  // إجماليات العدادات الداخلية
  const [totalWalletsBalance, setTotalWalletsBalance] = useState(0);
  const [totalUnpaidSessionValue, setTotalUnpaidSessionValue] = useState(0);
  const [totalUnpaidSeconds, setTotalUnpaidSeconds] = useState(0);
  const [totalAdminsCount, setTotalAdminsCount] = useState(0);
  const [totalPlatformUsers, setTotalPlatformUsers] = useState(0);

  // بيانات كاشير المباشرة
  const [kashierData, setKashierData] = useState<KashierBalances | null>(null);
  const [isLoadingKashier, setIsLoadingKashier] = useState(true);

  // حالة نشاط الصفحة (هل هي ظاهرة قدام اليوزر ولا في الخلفية)
  const [isPageVisible, setIsPageVisible] = useState(true);

  // رصد حالة رؤية الصفحة (Visibility API)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) {
        setIsPageVisible(false); // الصفحة بقت في الخلفية
      } else {
        setIsPageVisible(true);  // الصفحة رجعت نشطة قدام اليوزر
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // التحقق القاطع من صلاحية السوبر أدمن
  useEffect(() => {
    const checkAuth = async () => {
      if (isUserLoading) return;
      if (!user) {
        router.push('/login');
        return;
      }

      if (user.uid === SUPER_ADMIN_ID) {
        setIsAuthorized(true);
      } else {
        setIsAuthorized(false);
      }
      setIsLoadingPage(false);
    };

    checkAuth();
  }, [user, isUserLoading, router]);

  // جلب رصيد كاشير المباشر من الـ API Route
  useEffect(() => {
    const loadKashierData = async () => {
      try {
        setIsLoadingKashier(true);
        const res = await fetch('/api/kashier-balance');
        const data = await res.json();
        
        if (data && data.success) {
          setKashierData({
            availableBalance: data.availableBalance,
            totalBalance: data.totalBalance,
            ongoingTransfers: data.ongoingTransfers,
            holdBalance: data.holdBalance,
            currency: data.currency || 'EGP',
          });
        }
      } catch (err) {
        console.error('خطأ في جلب بيانات كاشير:', err);
      } finally {
        setIsLoadingKashier(false);
      }
    };
  
    if (isAuthorized && isPageVisible) {
      loadKashierData();
    }
  }, [isAuthorized, isPageVisible]);

  // الاستماع اللحظي (Real-time) يعمل فقط عندما تكون الصفحة ظاهرة ونشطة (isPageVisible === true)
  useEffect(() => {
    if (!isAuthorized || !user || isUserLoading || !firestore || !isPageVisible) return;

    let salaryUnsubscribes: (() => void)[] = [];
    setIsLoadingData(true);

    const unsubscribeUsers = onSnapshot(collection(firestore, 'users'), (usersSnap) => {
      let walletsSum = 0;
      let adminsCount = 0;
      let usersCount = usersSnap.size;

      salaryUnsubscribes.forEach(unsub => unsub());
      salaryUnsubscribes = [];

      const userSalaryData: { [key: string]: { secs: number; value: number } } = {};

      const recalculateTotalSalaries = () => {
        let totalSecs = 0;
        let totalVal = 0;
        Object.values(userSalaryData).forEach(item => {
          totalSecs += item.secs;
          totalVal += item.value;
        });
        setTotalUnpaidSeconds(totalSecs);
        setTotalUnpaidSessionValue(totalVal);
      };

      usersSnap.docs.forEach(userDoc => {
        const userData = userDoc.data();
        const userId = userDoc.id;
        const hourlyRate = Number(userData.hourlyRate) || 50;

        walletsSum += Number(userData.walletBalance) || 0;

        const isAdmin = userData.userType === 'admin' || userData.userType === 'manager' || userData.isAdmin;
        if (isAdmin) {
          adminsCount++;
        }

        const salaryRef = collection(firestore, 'users', userId, 'adminSalaryCount');
        const unsubSalary = onSnapshot(salaryRef, (salarySnap) => {
          let userSecs = 0;
          salarySnap.forEach(docItem => {
            const sData = docItem.data();
            if (sData.paid === false || !sData.paid) {
              userSecs += (Number(sData.activeHours) || 0) * 3600 +
                          (Number(sData.activeMinutes) || 0) * 60 +
                          (Number(sData.activeSeconds) || 0);
            }
          });

          userSalaryData[userId] = {
            secs: userSecs,
            value: (userSecs / 3600) * hourlyRate
          };

          recalculateTotalSalaries();
        }, (err) => {
          console.error(`Error listening to salary count for user ${userId}:`, err);
        });

        salaryUnsubscribes.push(unsubSalary);
      });

      setTotalWalletsBalance(walletsSum);
      setTotalAdminsCount(adminsCount);
      setTotalPlatformUsers(usersCount);
      setIsLoadingData(false);
    }, (error) => {
      console.error("Error setting up realtime users metrics:", error);
      setIsLoadingData(false);
    });

    return () => {
      if (unsubscribeUsers) unsubscribeUsers();
      salaryUnsubscribes.forEach(unsub => unsub());
    };
  }, [isAuthorized, user, isUserLoading, firestore, isPageVisible]);

  if (isLoadingPage || isUserLoading || !user) {
    return (
      <div className="h-screen flex items-center justify-center bg-slate-50">
        <Loader2 className="animate-spin h-8 w-8 text-rose-600" />
      </div>
    );
  }

  if (!isAuthorized) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-slate-50 p-4" dir="rtl">
        <Alert variant="destructive" className="max-w-lg rounded-3xl border-none shadow-lg">
          <ShieldAlert className="h-5 w-5" />
          <AlertTitle className="font-black text-base">منطقة محظورة - المستشار القانوني فقط</AlertTitle>
          <AlertDescription className="text-xs font-bold mt-1">
            عذراً، هذه اللوحة مخصصة للمستشار القانوني (السوبر أدمن) فقط لمراقبة العدادات والماليات المركزية.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="container mx-auto p-3 sm:p-6 lg:p-8 pt-20" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <Card className="shadow-sm border-slate-100 rounded-3xl bg-white mb-5">
        <CardHeader className="space-y-2 p-4 sm:p-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl overflow-hidden shadow-md bg-black border border-slate-900 flex items-center justify-center flex-shrink-0">
              <img src="/logo.jpg" alt="LawyerLive Logo" className="w-full h-full object-contain" />
            </div>
            <div>
              <CardTitle className="font-headline text-lg sm:text-xl md:text-2xl font-black text-slate-900">
                {t('سنترال بايمينتس لوج (Central Payments Log)')}
              </CardTitle>
              <CardDescription className="text-[11px] sm:text-xs text-slate-500 font-bold mt-0.5">
                {t('العدادات والمؤشرات المالية المركزية الشاملة للمنصة تحت إشراف المستشار القانوني')}
              </CardDescription>
            </div>
          </div>
        </CardHeader>
      </Card>

      {/* شبكة العدادات الإحصائية الكبرى */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
        
        {/* قسم عدادات حساب كاشير المباشر */}
        <div className="col-span-1 sm:col-span-2 lg:col-span-3 mb-1">
          <div className="flex items-center gap-2 mb-3">
            <div className="w-2.5 h-2.5 rounded-full bg-blue-600 animate-pulse"></div>
            <h3 className="text-sm font-black text-slate-800">
              {t('عدادات كاشير المباشرة (Kashier Account Balances)')}
            </h3>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {/* 1. الرصيد المتاح */}
            <Card className="rounded-3xl border-none shadow-sm bg-gradient-to-br from-blue-600 to-indigo-700 text-white p-3.5 sm:p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-bold opacity-80">{t('AVAILABLE BALANCE')}</span>
                <div className="p-1.5 bg-white/20 rounded-lg">
                  <Wallet size={14} />
                </div>
              </div>
              {isLoadingKashier ? (
                <Skeleton className="h-6 w-20 bg-white/20" />
              ) : (
                <h4 className="text-lg sm:text-xl font-black tracking-tight">
                  {kashierData?.availableBalance.toLocaleString() || 0} <span className="text-xs font-bold">{kashierData?.currency || 'EGP'}</span>
                </h4>
              )}
              <p className="text-[9px] opacity-75 mt-1 font-bold">{t('الرصيد المتاح للسحب')}</p>
            </Card>

            {/* 2. إجمالي الرصيد */}
            <Card className="rounded-3xl border-none shadow-sm bg-white p-3.5 sm:p-4 border border-slate-100">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-black text-slate-400">{t('TOTAL BALANCE')}</span>
                <div className="p-1.5 bg-slate-100 text-slate-700 rounded-lg">
                  <DollarSign size={14} />
                </div>
              </div>
              {isLoadingKashier ? (
                <Skeleton className="h-6 w-20" />
              ) : (
                <h4 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                  {kashierData?.totalBalance.toLocaleString() || 0} <span className="text-xs font-bold text-slate-500">{kashierData?.currency || 'EGP'}</span>
                </h4>
              )}
              <p className="text-[9px] text-slate-400 mt-1 font-bold">{t('إجمالي رصيد الحساب')}</p>
            </Card>

            {/* 3. التحويلات الجارية */}
            <Card className="rounded-3xl border-none shadow-sm bg-white p-3.5 sm:p-4 border border-slate-100">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-black text-slate-400">{t('ONGOING TRANSFERS')}</span>
                <div className="p-1.5 bg-amber-50 text-amber-600 rounded-lg">
                  <Timer size={14} />
                </div>
              </div>
              {isLoadingKashier ? (
                <Skeleton className="h-6 w-20" />
              ) : (
                <h4 className="text-lg sm:text-xl font-black text-amber-600 tracking-tight">
                  {kashierData?.ongoingTransfers.toLocaleString() || 0} <span className="text-xs font-bold">{kashierData?.currency || 'EGP'}</span>
                </h4>
              )}
              <p className="text-[9px] text-slate-400 mt-1 font-bold">{t('تحويلات في الطريق')}</p>
            </Card>

            {/* 4. الرصيد المعلق */}
            <Card className="rounded-3xl border-none shadow-sm bg-white p-3.5 sm:p-4 border border-slate-100">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-black text-slate-400">{t('HOLD BALANCE')}</span>
                <div className="p-1.5 bg-rose-50 text-rose-600 rounded-lg">
                  <ShieldAlert size={14} />
                </div>
              </div>
              {isLoadingKashier ? (
                <Skeleton className="h-6 w-20" />
              ) : (
                <h4 className="text-lg sm:text-xl font-black text-rose-600 tracking-tight">
                  {kashierData?.holdBalance.toLocaleString() || 0} <span className="text-xs font-bold">{kashierData?.currency || 'EGP'}</span>
                </h4>
              )}
              <p className="text-[9px] text-slate-400 mt-1 font-bold">{t('مبالغ معلقة موقتاً')}</p>
            </Card>
          </div>
        </div>

        {/* كارت 1: إجمالي أرصدة المحافظ */}
        <Card className="rounded-3xl border-none shadow-sm bg-gradient-to-br from-indigo-50/80 to-white p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[10px] sm:text-xs font-black text-indigo-600 bg-indigo-100 px-2.5 py-0.5 rounded-full">
              {t('إجمالي المحافظ')}
            </span>
            <div className="p-2 sm:p-2.5 bg-indigo-600 text-white rounded-xl shadow-sm">
              <Wallet size={16} className="sm:w-[18px] sm:h-[18px]" />
            </div>
          </div>
          <div>
            {isLoadingData ? (
              <Skeleton className="h-7 w-28 mb-1" />
            ) : (
              <h2 className="text-xl sm:text-2xl md:text-3xl font-black text-indigo-900 mb-1 tracking-tight">
                {totalWalletsBalance.toLocaleString()} <span className="text-xs sm:text-sm font-bold text-indigo-600">{t('جنيه')}</span>
              </h2>
            )}
            <p className="text-[10px] sm:text-[11px] font-bold text-slate-400">
              {t('إجمالي السيولة المتاحة في محافظ جميع مستخدمي المنصة')}
            </p>
          </div>
        </Card>

        {/* كارت 2: إجمالي قيمة الجلسات غير المدفوعة */}
        <Card className="rounded-3xl border-none shadow-sm bg-gradient-to-br from-emerald-50/80 to-white p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[10px] sm:text-xs font-black text-emerald-600 bg-emerald-100 px-2.5 py-0.5 rounded-full">
              {t('مستحقات الجلسات')}
            </span>
            <div className="p-2 sm:p-2.5 bg-emerald-600 text-white rounded-xl shadow-sm">
              <DollarSign size={16} className="sm:w-[18px] sm:h-[18px]" />
            </div>
          </div>
          <div>
            {isLoadingData ? (
              <Skeleton className="h-7 w-28 mb-1" />
            ) : (
              <h2 className="text-xl sm:text-2xl md:text-3xl font-black text-emerald-900 mb-1 tracking-tight">
                {totalUnpaidSessionValue.toFixed(2)} <span className="text-xs sm:text-sm font-bold text-emerald-600">{t('جنيه')}</span>
              </h2>
            )}
            <p className="text-[10px] sm:text-[11px] font-bold text-slate-400">
              {t('إجمالي قيمة ساعات العمل غير المدفوعة حتى الآن')}
            </p>
          </div>
        </Card>

        {/* كارت 3: إجمالي ساعات العمل غير المدفوعة */}
        <Card className="rounded-3xl border-none shadow-sm bg-gradient-to-br from-rose-50/80 to-white p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[10px] sm:text-xs font-black text-rose-600 bg-rose-100 px-2.5 py-0.5 rounded-full">
              {t('إجمالي الساعات المعلقة')}
            </span>
            <div className="p-2 sm:p-2.5 bg-rose-600 text-white rounded-xl shadow-sm">
              <Timer size={16} className="sm:w-[18px] sm:h-[18px]" />
            </div>
          </div>
          <div>
            {isLoadingData ? (
              <Skeleton className="h-7 w-28 mb-1" />
            ) : (
              <h2 className="text-base sm:text-lg md:text-xl font-black text-rose-900 mb-1 tracking-tight">
                {formatDurationTotal(totalUnpaidSeconds)}
              </h2>
            )}
            <p className="text-[10px] sm:text-[11px] font-bold text-slate-400">
              {t('إجمالي الوقت المسجل للجلسات غير المحاسب عليها')}
            </p>
          </div>
        </Card>

        {/* كارت 4: إجمالي عدد الأدمنز */}
        <Card className="rounded-3xl border-none shadow-sm bg-gradient-to-br from-amber-50/80 to-white p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[10px] sm:text-xs font-black text-amber-600 bg-amber-100 px-2.5 py-0.5 rounded-full">
              {t('طاقم الإدارة')}
            </span>
            <div className="p-2 sm:p-2.5 bg-amber-600 text-white rounded-xl shadow-sm">
              <ShieldCheck size={16} className="sm:w-[18px] sm:h-[18px]" />
            </div>
          </div>
          <div>
            {isLoadingData ? (
              <Skeleton className="h-7 w-20 mb-1" />
            ) : (
              <h2 className="text-xl sm:text-2xl md:text-3xl font-black text-amber-900 mb-1 tracking-tight">
                {totalAdminsCount} <span className="text-xs sm:text-sm font-bold text-amber-600">{t('مدير')}</span>
              </h2>
            )}
            <p className="text-[10px] sm:text-[11px] font-bold text-slate-400">
              {t('إجمالي عدد المديرين النشطين في المنصة')}
            </p>
          </div>
        </Card>

        {/* كارت 5: إجمالي مستخدمي المنصة */}
        <Card className="rounded-3xl border-none shadow-sm bg-gradient-to-br from-slate-100 to-white p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[10px] sm:text-xs font-black text-slate-600 bg-slate-200 px-2.5 py-0.5 rounded-full">
              {t('إجمالي المستخدمين')}
            </span>
            <div className="p-2 sm:p-2.5 bg-slate-800 text-white rounded-xl shadow-sm">
              <Users size={16} className="sm:w-[18px] sm:h-[18px]" />
            </div>
          </div>
          <div>
            {isLoadingData ? (
              <Skeleton className="h-7 w-20 mb-1" />
            ) : (
              <h2 className="text-xl sm:text-2xl md:text-3xl font-black text-slate-900 mb-1 tracking-tight">
                {totalPlatformUsers} <span className="text-xs sm:text-sm font-bold text-slate-600">{t('مستخدم')}</span>
              </h2>
            )}
            <p className="text-[10px] sm:text-[11px] font-bold text-slate-400">
              {t('إجمالي الحسابات المسجلة في قاعدة البيانات')}
            </p>
          </div>
        </Card>

      </div>
    </div>
  );
}