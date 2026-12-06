'use client';

import React, { useEffect, useState } from 'react';
import { Card } from '@/components/ui/card';
import { 
  Users, 
  Wallet, 
  CreditCard, 
  Settings, 
  ShieldCheck, 
  RefreshCw,
  Loader2,
  Eye,
  Languages,
  Clock,
  Handshake,
  Camera ,
  Bug,
  MessageSquare
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useUser, useFirestore } from '@/app/firebase/provider';
import { doc, updateDoc, collection, query, where, onSnapshot, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import PlatformSyncButton from '@/Lawyer_live_ai_sync/PlatformSyncButton';
import { useToast } from '@/app/hooks/use-toast';
import { useLanguage } from '@/components/language-switcher';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export default function ConsultantDashboard() {
  const router = useRouter();
  const { toast } = useToast();
  const { user, isUserLoading } = useUser();
  const db = useFirestore();
  const { t, language } = useLanguage();

  const [pendingAdminsCount, setPendingAdminsCount] = useState<number>(0);
  const [pendingPayoutsCount, setPendingPayoutsCount] = useState<number>(0);
  const [pendingPhotosCount, setPendingPhotosCount] = useState<number>(0);
  const [unreadErrorsCount, setUnreadErrorsCount] = useState<number>(0);
  const [whatsappOtpEnabled, setWhatsappOtpEnabled] = useState<boolean>(true);
  const [isTogglingWhatsappOtp, setIsTogglingWhatsappOtp] = useState<boolean>(false);
  const [selectedPreset, setSelectedPreset] = useState<string>('15');
  const [customMinutes, setCustomMinutes] = useState<string>('15');
  const [isLocationModalOpen, setIsLocationModalOpen] = useState<boolean>(false);
  const [isSavingLocation, setIsSavingLocation] = useState<boolean>(false);

  // الاستماع لإعداد تفعيل أو إيقاف تحقق واتساب في التسجيل
  useEffect(() => {
    if (!db) return;
    const unsubscribe = onSnapshot(doc(db, 'settings', 'global_config'), (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        setWhatsappOtpEnabled(data?.whatsappOtpEnabled !== false);
      }
    });
    return () => unsubscribe();
  }, [db]);

  // الاستماع لطلبات المديرين المعلقة
  useEffect(() => {
    if (!db) return;
    const q = query(
      collection(db, 'users'),
      where('userType', '==', 'admin'),
      where('accountStatus', '==', 'pending')
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setPendingAdminsCount(snapshot.size);
    });
    return () => unsubscribe();
  }, [db]);

  // الاستماع لأخطاء النظام غير المقروءة
  useEffect(() => {
    if (!db) return;
    const q = query(
      collection(db, 'system_telemetry_errors'),
      where('isRead', '==', false)
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setUnreadErrorsCount(snapshot.size);
    });
    return () => unsubscribe();
  }, [db]);

  // الاستماع لطلبات سحب الأرباح المعلقة (Payouts)
  useEffect(() => {
    if (!db) return;
    const q = query(
      collection(db, 'payout_requests'),
      where('status', '==', 'pending')
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setPendingPayoutsCount(snapshot.size);
    });
    return () => unsubscribe();
  }, [db]);

  // الاستماع لطلبات مراجعة الصور المعلقة للمحامين
  useEffect(() => {
    if (!db) return;
    const q = query(
      collection(db, 'users'),
      where('userType', '==', 'lawyer'),
      where('photoStatus', '==', 'pending')
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setPendingPhotosCount(snapshot.size);
    });
    return () => unsubscribe();
  }, [db]);

  useEffect(() => {
    if (!db || !isLocationModalOpen) return;
    const fetchLocationSettings = async () => {
      try {
        const configSnap = await getDoc(doc(db, 'settings', 'global_config'));
        if (configSnap.exists()) {
          const data = configSnap.data();
          const minutes = data.locationUpdateIntervalMinutes?.toString() || '15';
          if (['1', '15', '60'].includes(minutes)) {
            setSelectedPreset(minutes);
          } else {
            setSelectedPreset('custom');
            setCustomMinutes(minutes);
          }
        }
      } catch (err) {
        console.error("Error fetching location config:", err);
      }
    };
    fetchLocationSettings();
  }, [db, isLocationModalOpen]);

  const handleToggleWhatsappOtp = async () => {
    if (!db || isTogglingWhatsappOtp) return;
    const nextValue = !whatsappOtpEnabled;
    setIsTogglingWhatsappOtp(true);
    try {
      await setDoc(doc(db, 'settings', 'global_config'), {
        whatsappOtpEnabled: nextValue,
        updatedAt: serverTimestamp(),
      }, { merge: true });

      setWhatsappOtpEnabled(nextValue);
      toast({
        title: t("تم حفظ الإعدادات ✅"),
        description: nextValue
          ? t("تم تشغيل تحقق واتساب عند التسجيل")
          : t("تم إيقاف تحقق واتساب عند التسجيل"),
      });
    } catch (err) {
      console.error("Error toggling whatsappOtpEnabled:", err);
      toast({
        variant: "destructive",
        title: t("خطأ"),
        description: t("تعذر حفظ الإعدادات"),
      });
    } finally {
      setIsTogglingWhatsappOtp(false);
    }
  };

  const handleSaveLocationSettings = async () => {
    if (!db) return;
    setIsSavingLocation(true);
    try {
      const finalMinutes = selectedPreset === 'custom' 
        ? Math.max(1, Number(customMinutes) || 15) 
        : Number(selectedPreset);

      await setDoc(doc(db, 'settings', 'global_config'), {
        locationUpdateIntervalMinutes: finalMinutes,
        updatedAt: serverTimestamp()
      }, { merge: true });

      toast({
        title: t("تم حفظ الإعدادات ✅"),
        description: `${t("معدل تحديث الموقع الحالي")} ${finalMinutes} ${t("دقيقة")}`
      });
      setIsLocationModalOpen(false);
    } catch (err) {
      console.error("Error saving location config:", err);
      toast({
        variant: "destructive",
        title: t("خطأ"),
        description: t("تعذر حفظ الإعدادات")
      });
    } finally {
      setIsSavingLocation(false);
    }
  };

  if (isUserLoading) {
    return (
      <div className="h-screen flex items-center justify-center bg-slate-50">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-black"></div>
      </div>
    );
  }

  if (!user) {
    router.replace('/login');
    return null;
  }
  
  const isOwner = user?.uid === 'XHRJQedcrcVNpSHGCwUWiCwlQdq' || Boolean(user?.email?.includes('admin'));

  const sections = [
    { title: t('إدارة حسابات المستخدمين'), icon: Users, path: '/legal-consultant/users', color: 'bg-blue-50 text-blue-600' },
    { title: t('مرتبات الإدارة'), icon: Wallet, path: '/legal-consultant/admin-salaries', color: 'bg-emerald-50 text-emerald-600' },
    { 
      title: t('امين سر المستشار'), 
      icon: 'https://firebasestorage.googleapis.com/v0/b/studio-4874747706-60478.firebasestorage.app/o/Notification%20icons%2F1789238945154%20(2).png?alt=media&token=d2e545c4-5b64-453c-ac00-fb4ccf8e93f9', 
      path: '/legal-consultant/assistant', 
      color: 'bg-purple-50 text-purple-600' 
    },    
    { title: t('سجل المدفوعات المركزي'), icon: CreditCard, path: '/legal-consultant/central-payments-log', color: 'bg-amber-50 text-amber-600' },
    { title: t('إعدادات الدفع المركزي'), icon: Settings, path: '/legal-consultant/payment-settings', color: 'bg-slate-50 text-slate-600' },
    { title: t('الحماية والمراقبة'), icon: Eye, path: '/legal-consultant/audit-Logs/protection-monitoring', color: 'bg-red-50 text-red-600' },
    { title: t('إدارة الترجمة'), icon: Languages, path: '/legal-consultant/manage-translation', color: 'bg-indigo-50 text-indigo-600' },
  ];

  const handleSwitchToLawyer = async () => {
    if (!user || !db) return;
    try {
      const userRef = doc(db, 'users', user.uid);
      await updateDoc(userRef, { userType: 'lawyer' }); 
      router.push('/lawyer/dashboard'); 
    } catch (error) {
      toast({ variant: 'destructive', title: t("خطأ") });
    }
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] p-6 pt-24" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <div className="max-w-4xl mx-auto space-y-6">
        
        <div className={`mb-6 flex justify-between items-center px-2 ${language === 'ar' ? 'text-right' : 'text-left'}`}>
          <div>
            <p className="text-slate-500 font-bold">{t('أهلاً درش الدنيا كلها تحت رجلك')}</p>
          </div>
          {isOwner && (
            <div className="flex items-center gap-2 text-red-600 bg-amber-50 px-4 py-2 rounded-2xl border border-red-100">
              <span className="text-xs font-black">{t('وضع المالك')}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3">
          {sections.map((section) => (
            <Card 
              key={section.path}
              onClick={() => router.push(section.path)}
              className="p-2 w-36 h-28 rounded-2xl bg-white border-none shadow-sm flex flex-col items-center justify-center gap-1.5 relative cursor-pointer hover:scale-105 transition-transform"
            >
              <div className={`${section.color} p-2 rounded-xl flex items-center justify-center`}>
                {typeof section.icon === 'string' ? (
                  <img src={section.icon} alt={section.title} className="w-[22px] h-[22px] object-contain" />
                ) : (
                  <section.icon size={22} strokeWidth={2.5} />
                )}
              </div>
              <span className="font-semibold text-slate-700 text-xs text-center w-full truncate">{section.title}</span>
            </Card>
          ))}

          {/* زرار تحكم تحقق واتساب عند التسجيل (ON / OFF) */}
          <Card
            onClick={handleToggleWhatsappOtp}
            className="p-2 w-36 h-28 rounded-2xl bg-white border-none shadow-sm flex flex-col items-center justify-center gap-1.5 relative cursor-pointer hover:scale-105 transition-transform"
          >
            <span
              className={`absolute top-2 left-2 px-2 py-0.5 rounded-full font-black text-[10px] shadow-sm ${
                whatsappOtpEnabled
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-200 text-slate-700'
              }`}
            >
              {isTogglingWhatsappOtp ? '...' : whatsappOtpEnabled ? 'ON' : 'OFF'}
            </span>
            <div className={`p-2 rounded-xl flex items-center justify-center ${
              whatsappOtpEnabled ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-500'
            }`}>
              <MessageSquare size={22} strokeWidth={2.5} />
            </div>
            <span className="font-semibold text-slate-700 text-xs text-center w-full truncate">
              {t('تحقق واتساب')}
            </span>
          </Card>

          {/* زرار أخطاء النظام الجديد مع العداد */}
          <Card 
            onClick={() => router.push('/legal-consultant/system-errors')}
            className="p-2 w-36 h-28 rounded-2xl bg-white border-none shadow-sm flex flex-col items-center justify-center gap-1.5 relative cursor-pointer hover:scale-105 transition-transform"
          >
            {unreadErrorsCount > 0 && (
              <span className="absolute -top-2 left-2 px-2 py-0.5 rounded-full bg-rose-500 text-white font-black text-[10px] shadow-sm animate-bounce">
                {unreadErrorsCount}
              </span>
            )}
            <div className="bg-rose-50 text-rose-600 p-2 rounded-xl flex items-center justify-center">
              <Bug size={22} strokeWidth={2.5} />
            </div>
            <span className="font-semibold text-slate-700 text-xs text-center w-full truncate">{t('أخطاء النظام')}</span>
          </Card>

          {/* 1. كارت طلبات المستخدمين (Live Monitoring) */}
          <Card 
            onClick={() => router.push('/admin/users-management')}
            className="p-2 w-36 h-28 rounded-2xl bg-white border-none shadow-sm flex flex-col items-center justify-center gap-1.5 relative cursor-pointer hover:scale-105 transition-transform"
          >
            <div className="bg-purple-50 text-purple-600 p-2 rounded-xl flex items-center justify-center">
              <Handshake size={22} strokeWidth={2.5} />
            </div>
            <span className="font-semibold text-slate-700 text-xs text-center w-full truncate">{t('طلبات المستخدمين')}</span>
          </Card>

          {/* 2. كارت طلبات سحب الأرباح */}
          <Card 
            onClick={() => router.push('/admin/payouts')}
            className="p-2 w-36 h-28 rounded-2xl bg-white border-none shadow-sm flex flex-col items-center justify-center gap-1.5 relative cursor-pointer hover:scale-105 transition-transform"
          >
            {pendingPayoutsCount > 0 && (
              <span className="absolute -top-2 left-2 px-2 py-0.5 rounded-full bg-rose-500 text-white font-black text-[10px] shadow-sm animate-bounce">
                {pendingPayoutsCount}
              </span>
            )}
            <div className="bg-amber-50 text-amber-600 p-2 rounded-xl flex items-center justify-center text-lg">
              💸
            </div>
            <span className="font-semibold text-slate-700 text-xs text-center w-full truncate">{t('طلبات سحب الأرباح')}</span>
          </Card>

          {/* 3. كارت مراجعة الصور */}
          <Card 
            onClick={() => router.push('/admin/pending-photos')}
            className="p-2 w-36 h-28 rounded-2xl bg-white border-none shadow-sm flex flex-col items-center justify-center gap-1.5 relative cursor-pointer hover:scale-105 transition-transform"
          >
            {pendingPhotosCount > 0 && (
              <span className="absolute -top-2 left-2 px-2 py-0.5 rounded-full bg-rose-500 text-white font-black text-[10px] shadow-sm animate-bounce">
                {pendingPhotosCount}
              </span>
            )}
            <div className="bg-amber-50 text-amber-600 p-2 rounded-xl flex items-center justify-center">
              <Camera size={22} strokeWidth={2.5} />
            </div>
            <span className="font-semibold text-slate-700 text-xs text-center w-full truncate">{t('فحص الصور')}</span>
          </Card>

          <Dialog open={isLocationModalOpen} onOpenChange={setIsLocationModalOpen}>
            <DialogTrigger asChild>
              <Card className="p-2 w-36 h-28 rounded-2xl bg-white border-none shadow-sm flex flex-col items-center justify-center gap-1.5 relative cursor-pointer hover:scale-105 transition-transform">
                <div className="bg-sky-50 text-sky-600 p-2 rounded-xl flex items-center justify-center">
                  <Clock size={22} strokeWidth={2.5} />
                </div>
                <span className="font-semibold text-slate-700 text-xs text-center w-full truncate">{t('تحديث الموقع')}</span>
              </Card>
            </DialogTrigger>
            <DialogContent className="rounded-[2.5rem] p-6 max-w-md border-none" dir={language === 'ar' ? 'rtl' : 'ltr'}>
              <DialogHeader className={language === 'ar' ? 'text-right' : 'text-left'}>
                <DialogTitle className="text-lg font-black text-slate-800">{t('إعدادات معدل تحديث الموقع')}</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 py-3">
                <p className="text-xs font-bold text-slate-500 text-start">{t('معدل تحديث موقع المستخدمين ')}</p>
                
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedPreset('1')}
                    className={`p-3 rounded-2xl border text-xs font-bold transition-all ${selectedPreset === '1' ? 'bg-sky-500 text-white border-sky-500 shadow-md' : 'bg-slate-50 text-slate-700 border-slate-200'}`}
                  >
                    {t('لحظي')}
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedPreset('15')}
                    className={`p-3 rounded-2xl border text-xs font-bold transition-all ${selectedPreset === '15' ? 'bg-sky-500 text-white border-sky-500 shadow-md' : 'bg-slate-50 text-slate-700 border-slate-200'}`}
                  >
                    {t('كل 15 دقيقة')}
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedPreset('60')}
                    className={`p-3 rounded-2xl border text-xs font-bold transition-all ${selectedPreset === '60' ? 'bg-sky-500 text-white border-sky-500 shadow-md' : 'bg-slate-50 text-slate-700 border-slate-200'}`}
                  >
                    {t('كل ساعة')}
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedPreset('custom')}
                    className={`p-3 rounded-2xl border text-xs font-bold transition-all ${selectedPreset === 'custom' ? 'bg-sky-500 text-white border-sky-500 shadow-md' : 'bg-slate-50 text-slate-700 border-slate-200'}`}
                  >
                    {t('مخصص')}
                  </button>
                </div>

                {selectedPreset === 'custom' && (
                  <div className="pt-2">
                    <label className="text-xs font-bold text-slate-600 block mb-1">{t('المدة بالدقائق')}</label>
                    <Input
                      type="number"
                      min="1"
                      value={customMinutes}
                      onChange={(e) => setCustomMinutes(e.target.value)}
                      className="rounded-xl text-center font-bold bg-slate-50 border-slate-200"
                    />
                  </div>
                )}

                <Button
                  onClick={handleSaveLocationSettings}
                  disabled={isSavingLocation}
                  className="w-full h-12 bg-sky-500 hover:bg-sky-600 text-white font-black rounded-2xl shadow-lg mt-2"
                >
                  {isSavingLocation ? <Loader2 className="animate-spin h-5 w-5" /> : t('حفظ')}
                </Button>
              </div>
            </DialogContent>
          </Dialog>

          <div className="my-6">
            <PlatformSyncButton />
          </div>

          <Card 
            onClick={() => router.push('/legal-consultant/admin-accounts-review')}
            className="p-2 w-36 h-28 rounded-2xl bg-white border-none shadow-sm flex flex-col items-center justify-center gap-1.5 relative cursor-pointer hover:scale-105 transition-transform"
          >
            {pendingAdminsCount > 0 && (
              <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-red-600 text-white font-black text-[10px] shadow-sm animate-pulse">
                {pendingAdminsCount}
              </span>
            )}
            <div className="bg-amber-50 text-amber-600 p-2 rounded-xl flex items-center justify-center">
              <ShieldCheck size={22} strokeWidth={2.5} />
            </div>
            <span className="font-semibold text-slate-700 text-xs text-center w-full truncate">{t('مراجعة حسابات المديرين')}</span>
          </Card>

          {isOwner && (
            <Card 
              onClick={handleSwitchToLawyer}
              className="p-2 w-36 h-28 rounded-2xl bg-indigo-50 border-2 border-indigo-100 shadow-sm flex flex-col items-center justify-center gap-1.5 relative cursor-pointer hover:scale-105 hover:bg-indigo-600 hover:text-white transition-all group"
            >
              <div className="bg-white p-2 rounded-xl text-indigo-600 group-hover:rotate-180 transition-transform duration-700 shadow-sm">
                <RefreshCw size={22} strokeWidth={2.5} />
              </div>
              <span className="font-semibold text-slate-700 text-xs text-center w-full group-hover:text-white truncate">{t('تبديل لنظام المحامي')}</span>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}