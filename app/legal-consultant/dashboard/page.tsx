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
  MessageSquare,
  Search,
  MapPin,
  X
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useUser, useFirestore } from '@/app/firebase/provider';
import { doc, updateDoc, collection, query, where, onSnapshot, getDoc, getDocs, orderBy, setDoc, serverTimestamp } from 'firebase/firestore';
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

  // حالات مودال رصد طلبات المستخدمين (Live Monitoring)
  const [isRequestsModalOpen, setIsRequestsModalOpen] = useState<boolean>(false);
  const [tableData, setTableData] = useState<any[]>([]);
  const [searchTerm, setSearchTerm] = useState<string>('');

  const [selectedUser, setSelectedUser] = useState<{id: string, name: string, role: string} | null>(null);
  const [userDetailsModalOpen, setUserDetailsModalOpen] = useState<boolean>(false);
  const [userDetailsData, setUserDetailsData] = useState<any>(null);
  const [loadingUserDetails, setLoadingUserDetails] = useState<boolean>(false);

  const [chatHistory, setChatHistory] = useState<any[]>([]);
  const [isChatOpen, setIsChatOpen] = useState<boolean>(false);
  const [loadingChat, setLoadingChat] = useState<boolean>(false);

  // الاستماع لإعداد تفعيل أو إيقاف التحقق في التسجيل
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

  // الاستماع اللحظي لطلبات المستخدمين عند فتح المودال
  useEffect(() => {
    if (!db || !isRequestsModalOpen || !user) return;

    let colData: any[] = [];
    let conData: any[] = [];
    let emeData: any[] = [];

    const updateAllRequests = () => {
      setTableData([...colData, ...conData, ...emeData]);
    };

    const unsub1 = onSnapshot(query(collection(db, 'colleague_requests')), (snap) => {
      colData = snap.docs.map(d => ({ id: d.id, sourceCol: 'colleague_requests', ...d.data() }));
      updateAllRequests();
    });

    const unsub2 = onSnapshot(query(collection(db, 'consultation_requests')), (snap) => {
      conData = snap.docs.map(d => ({ id: d.id, sourceCol: 'consultation_requests', ...d.data() }));
      updateAllRequests();
    });

    const unsub3 = onSnapshot(query(collection(db, 'emergency_lawyer')), (snap) => {
      emeData = snap.docs.map(d => ({ id: d.id, sourceCol: 'emergency_lawyer', ...d.data() }));
      updateAllRequests();
    });

    return () => {
      unsub1();
      unsub2();
      unsub3();
    };
  }, [db, isRequestsModalOpen, user]);

  const handleUserClick = async (id: string, name: string, role: string) => {
    if (!db || !id) return;
    setSelectedUser({ id, name, role });
    setUserDetailsModalOpen(true);
    setLoadingUserDetails(true);
    try {
      const userDocRef = doc(db, 'users', id);
      const userSnap = await getDoc(userDocRef);
      setUserDetailsData(userSnap.exists() ? userSnap.data() : null);
    } catch (e) {
      console.error("Error fetching user details:", e);
      setUserDetailsData(null);
    } finally {
      setLoadingUserDetails(false);
    }
  };

  const openFullChat = async (item: any) => {
    if (!db || !item.sourceCol) return;
    setLoadingChat(true);
    setIsChatOpen(true);
    try {
      let messagesRef;
      if (item.sourceCol === 'consultation_requests') {
        messagesRef = collection(db, 'consultation_requests', item.id, "chat", "chat", "Talk");
      } else if (item.sourceCol === 'emergency_lawyer') {
        messagesRef = collection(db, 'emergency_lawyer', item.id, "chat", "chat", "Talk");
      } else {
        messagesRef = collection(db, 'colleague_requests', item.id, "messages");
      }

      const q = query(messagesRef, orderBy("createdAt", "asc"));
      const snap = await getDocs(q);
      setChatHistory(snap.docs.map(d => d.data()));
    } catch (e) {
      console.error("Chat Error:", e);
      setChatHistory([]);
    } finally {
      setLoadingChat(false);
    }
  };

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
          ? t("تم تشغيل التحقق عند التسجيل")
          : t("تم إيقاف التحقق عند التسجيل"),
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
      <div className="min-h-dvh flex items-center justify-center bg-slate-50">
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

  const filteredData = tableData.filter(item =>
    JSON.stringify(item).toLowerCase().includes(searchTerm.toLowerCase())
  );

  const UserLink = ({ id, name, role }: { id: string, name: string, role: string }) => (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); handleUserClick(id, name, role); }}
      className="text-blue-600 hover:text-blue-800 font-black decoration-dotted underline underline-offset-4 mx-1 outline-none"
    >
      {name || t("مستخدم")}
    </button>
  );

  const renderHumanReadableData = (item: any) => {
    const isColleague = item.sourceCol === 'colleague_requests';
    const isEmergency = item.sourceCol === 'emergency_lawyer';

    const firstPartyName = item.requesterName || item.clientName || t("غير معروف");
    const firstPartyId = item.requesterId || item.clientId;
    const isAssigned = item.status === 'assigned' || item.status === 'active' || !!item.assignedTo || item.status === 'completed' || !!item.lawyerId;
    const assignedLawyerName = item.acceptedOffer?.bidderName || item.assignedLawyerName || item.lawyerName || t("محامي");
    const assignedLawyerId = item.assignedTo || item.acceptedOffer?.bidderId || item.lawyerId;
    const finalPrice = item.acceptedOffer?.price || item.assignedLawyerFee || item.price || item.amount || t("غير محدد");

    const rawAddress = item.location?.address || item.clientLocation || (item.location?.lat ? `${t('خط عرض')}: ${item.location.lat.toFixed(4)}, ${t('خط طول')}: ${item.location.lng.toFixed(4)}` : null);
    const rawDate = item.createdAt || item.timestamp || item.date;
    const formattedDate = rawDate
      ? new Date(rawDate?.toDate ? rawDate.toDate() : rawDate).toLocaleString('ar-EG', {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit'
        })
      : t('تاريخ غير متوفر');

    let serviceTypeLabel = t("طلب استشارة قانونية");
    if (isColleague) serviceTypeLabel = `${t('خدمة من زميل')} ${item.courtName ? `${t('في')} "${item.courtName}"` : item.location?.address ? `${t('في')} "${item.location.address}"` : ''}`;
    if (isEmergency) serviceTypeLabel = t("طلب محامي طوارئ");

    return (
      <div className="space-y-4">
        <div className="bg-white p-5 rounded-3xl border-r-4 border-blue-600 shadow-sm space-y-3">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <span className="text-[11px] font-bold px-3 py-1 bg-indigo-50 text-indigo-700 rounded-full">
              {isColleague ? `🤝 ${t('خدمة من زميل')}` : isEmergency ? `🚨 ${t('محامي طوارئ')}` : `⚖️ ${t('استشارة قانونية')}`}
            </span>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold px-3 py-1 bg-slate-100 text-slate-600 rounded-full flex items-center gap-1.5">
                <Clock size={12} className="text-slate-400" />
                <span>{formattedDate}</span>
              </span>
              <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${item.status === 'completed' ? 'bg-emerald-50 text-emerald-600' : isAssigned ? 'bg-blue-50 text-blue-600' : 'bg-amber-50 text-amber-600'}`}>
                {item.status === 'completed' ? t('مكتمل') : isAssigned ? t('مُسند ') : t('قيد الانتظار')}
              </span>
            </div>
          </div>

          <p className="text-sm leading-relaxed text-slate-700 pt-1">
            {t('المستخدم')} <UserLink id={firstPartyId} name={firstPartyName} role="requester" />
            {t('طلب')} <span className="font-black text-slate-900">{serviceTypeLabel}</span>
            {rawAddress && (
              <span className="flex items-center gap-1.5 text-xs text-slate-500 mt-1.5 bg-slate-50 p-2 rounded-xl w-fit">
                <MapPin size={14} className="text-rose-500 flex-shrink-0" />
                <span>{t('العنوان/المكان')}: {rawAddress}</span>
              </span>
            )}

            {isAssigned ? (
              <span className="block mt-2">
                {t('وقبل بالعرض المقدم من المحامي')} <UserLink id={assignedLawyerId} name={assignedLawyerName} role="lawyer" />
                {t('بمبلغ')} <span className="font-black text-emerald-600">{finalPrice}$</span>
              </span>
            ) : (
              <span className="text-amber-600 font-bold block mt-2 bg-amber-50 p-2.5 rounded-xl border border-amber-100 w-fit">⏳ الطلب قيد انتظار قبول العروض من المحامين حالياً.</span>
            )}
          </p>

          {isAssigned && (
            <button
              type="button"
              onClick={() => openFullChat(item)}
              className="w-full text-right bg-blue-50/70 hover:bg-blue-100/80 p-3.5 rounded-2xl border border-blue-100 transition-all group shadow-sm flex flex-col gap-1 mt-2"
            >
              <div className="flex items-center gap-2 text-[11px] font-black text-blue-700">
                <MessageSquare size={14}/> ✓ {t('والدردشة بينهما مفتوحة الآن للتواصل (اضغط لعرض الشات):')}
              </div>
            </button>
          )}
        </div>
      </div>
    );
  };

  const tileCardClass =
    'p-2 w-28 h-24 sm:w-32 sm:h-24 rounded-2xl bg-white border-none shadow-sm flex flex-col items-center justify-center gap-1.5 relative cursor-pointer hover:scale-105 transition-transform shrink-0';
  const tileIconBoxClass = 'p-1.5 rounded-xl flex items-center justify-center';

  return (
    <div
      className="min-h-dvh w-full overflow-y-auto overflow-x-hidden bg-[#f8fafc] px-3 sm:px-6 pb-8 pt-[calc(env(safe-area-inset-top,0px)+28px)] sm:pt-8 box-border"
      dir={language === 'ar' ? 'rtl' : 'ltr'}
    >
      <div className="max-w-4xl mx-auto space-y-4">
        
        <div className={`mb-3 flex justify-between items-center px-1 ${language === 'ar' ? 'text-right' : 'text-left'}`}>
          <div>
            <p className="text-slate-500 font-bold text-sm sm:text-base">{t('أهلاً درش الدنيا كلها تحت رجلك')}</p>
          </div>
          {isOwner && (
            <div className="flex items-center gap-2 text-red-600 bg-amber-50 px-3 py-1.5 rounded-2xl border border-red-100 shrink-0">
              <span className="text-xs font-black">{t('وضع المالك')}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
          {sections.map((section) => (
            <Card 
              key={section.path}
              onClick={() => router.push(section.path)}
              className={tileCardClass}
            >
              <div className={`${section.color} ${tileIconBoxClass}`}>
                {typeof section.icon === 'string' ? (
                  <img src={section.icon} alt={section.title} className="w-[19px] h-[19px] object-contain" />
                ) : (
                  <section.icon size={19} strokeWidth={2.5} />
                )}
              </div>
              <span className="font-semibold text-slate-700 text-[11px] text-center w-full truncate">{section.title}</span>
            </Card>
          ))}

          {/* زرار تحكم التحقق عند التسجيل (ON / OFF) */}
          <Card
            onClick={handleToggleWhatsappOtp}
            className={tileCardClass}
          >
            <span
              className={`absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-full font-black text-[9px] shadow-sm ${
                whatsappOtpEnabled
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-200 text-slate-700'
              }`}
            >
              {isTogglingWhatsappOtp ? '...' : whatsappOtpEnabled ? 'ON' : 'OFF'}
            </span>
            <div className={`${tileIconBoxClass} ${
              whatsappOtpEnabled ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-500'
            }`}>
              <MessageSquare size={19} strokeWidth={2.5} />
            </div>
            <span className="font-semibold text-slate-700 text-[11px] text-center w-full truncate">
              {t('تحقق')}
            </span>
          </Card>

          {/* زرار أخطاء النظام الجديد مع العداد */}
          <Card 
            onClick={() => router.push('/legal-consultant/system-errors')}
            className={tileCardClass}
          >
            {unreadErrorsCount > 0 && (
              <span className="absolute -top-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-rose-500 text-white font-black text-[9px] shadow-sm animate-bounce">
                {unreadErrorsCount}
              </span>
            )}
            <div className={`bg-rose-50 text-rose-600 ${tileIconBoxClass}`}>
              <Bug size={19} strokeWidth={2.5} />
            </div>
            <span className="font-semibold text-slate-700 text-[11px] text-center w-full truncate">{t('أخطاء النظام')}</span>
          </Card>

          {/* 1. كارت طلبات المستخدمين (Live Monitoring) */}
          <Card 
            onClick={() => setIsRequestsModalOpen(true)}
            className={tileCardClass}
          >
            <div className={`bg-purple-50 text-purple-600 ${tileIconBoxClass}`}>
              <Handshake size={19} strokeWidth={2.5} />
            </div>
            <span className="font-semibold text-slate-700 text-[11px] text-center w-full truncate">{t('طلبات المستخدمين')}</span>
          </Card>

          {/* 2. كارت طلبات سحب الأرباح */}
          <Card 
            onClick={() => router.push('/admin/payouts')}
            className={tileCardClass}
          >
            {pendingPayoutsCount > 0 && (
              <span className="absolute -top-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-rose-500 text-white font-black text-[9px] shadow-sm animate-bounce">
                {pendingPayoutsCount}
              </span>
            )}
            <div className={`bg-amber-50 text-amber-600 ${tileIconBoxClass} text-base leading-none`}>
              💸
            </div>
            <span className="font-semibold text-slate-700 text-[11px] text-center w-full truncate">{t('طلبات سحب الأرباح')}</span>
          </Card>

          {/* 3. كارت مراجعة الصور */}
          <Card 
            onClick={() => router.push('/admin/pending-photos')}
            className={tileCardClass}
          >
            {pendingPhotosCount > 0 && (
              <span className="absolute -top-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-rose-500 text-white font-black text-[9px] shadow-sm animate-bounce">
                {pendingPhotosCount}
              </span>
            )}
            <div className={`bg-amber-50 text-amber-600 ${tileIconBoxClass}`}>
              <Camera size={19} strokeWidth={2.5} />
            </div>
            <span className="font-semibold text-slate-700 text-[11px] text-center w-full truncate">{t('فحص الصور')}</span>
          </Card>

          <Dialog open={isLocationModalOpen} onOpenChange={setIsLocationModalOpen}>
            <DialogTrigger asChild>
              <Card className={tileCardClass}>
                <div className={`bg-sky-50 text-sky-600 ${tileIconBoxClass}`}>
                  <Clock size={19} strokeWidth={2.5} />
                </div>
                <span className="font-semibold text-slate-700 text-[11px] text-center w-full truncate">{t('تحديث الموقع')}</span>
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

          <div className="p-2 w-28 h-24 sm:w-32 sm:h-24 rounded-2xl bg-white shadow-sm flex items-center justify-center hover:scale-105 transition-transform shrink-0 [&_div]:!m-0 [&_div]:!p-0 [&_div]:!rounded-none [&_div]:!shadow-none [&_button]:!m-0 [&_button]:!p-2 [&_button]:!rounded-2xl [&_button]:!shadow-none [&_button]:!flex [&_button]:!flex-col [&_button]:!items-center [&_button]:!justify-center [&_button]:!gap-1.5 [&_svg]:!w-[19px] [&_svg]:!h-[19px] [&_span]:!text-[11px] [&_span]:!font-semibold [&_span]:!leading-tight [&_span]:!truncate [&_span]:!max-w-full">
            <PlatformSyncButton />
          </div>

          <Card 
            onClick={() => router.push('/legal-consultant/admin-accounts-review')}
            className={tileCardClass}
          >
            {pendingAdminsCount > 0 && (
              <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-red-600 text-white font-black text-[9px] shadow-sm animate-pulse">
                {pendingAdminsCount}
              </span>
            )}
            <div className={`bg-amber-50 text-amber-600 ${tileIconBoxClass}`}>
              <ShieldCheck size={19} strokeWidth={2.5} />
            </div>
            <span className="font-semibold text-slate-700 text-[11px] text-center w-full truncate">{t('مراجعة حسابات المديرين')}</span>
          </Card>

          {isOwner && (
            <Card 
              onClick={handleSwitchToLawyer}
              className="p-2 w-28 h-24 sm:w-32 sm:h-24 rounded-2xl bg-indigo-50 border-2 border-indigo-100 shadow-sm flex flex-col items-center justify-center gap-1.5 relative cursor-pointer hover:scale-105 hover:bg-indigo-600 hover:text-white transition-all group shrink-0"
            >
              <div className="bg-white p-1.5 rounded-xl text-indigo-600 group-hover:rotate-180 transition-transform duration-700 shadow-sm">
                <RefreshCw size={19} strokeWidth={2.5} />
              </div>
              <span className="font-semibold text-slate-700 text-[11px] text-center w-full group-hover:text-white truncate">{t('تبديل لنظام المحامي')}</span>
            </Card>
          )}
        </div>
      </div>

      {/* مودال رصد طلبات المستخدمين (Live Monitoring) */}
      {isRequestsModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-2 sm:p-6">
          <div 
            dir={language === 'ar' ? 'rtl' : 'ltr'} 
            className="bg-slate-50 rounded-[2.5rem] w-full max-w-4xl h-[92vh] flex flex-col shadow-2xl overflow-hidden border border-slate-200 animate-in fade-in zoom-in duration-200 text-right"
          >
            <div className="bg-white px-6 py-5 border-b flex justify-between items-center shadow-sm">
              <div className="space-y-1">
                <h3 className="font-black text-xl text-slate-900">{t('رصد طلبات المستخدمين')} (Live Monitoring)</h3>                  
                <p className="text-xs text-slate-500 font-bold">{t('متابعة الاستشارات، خدمات الزملاء، ومحامي الطوارئ لحظياً')}</p>
              </div>
              <button type="button" onClick={() => setIsRequestsModalOpen(false)} className="p-2.5 bg-slate-100 hover:bg-rose-50 hover:text-rose-600 rounded-full text-slate-500 transition-colors">
                <X size={22} />
              </button>
            </div>

            <div className="p-4 bg-white border-b flex items-center gap-3 px-6">
              <Search size={18} className="text-slate-400" />
              <Input 
                value={searchTerm} 
                onChange={(e) => setSearchTerm(e.target.value)} 
                placeholder={t('بحث')}
                className="border-none bg-slate-50 focus-visible:ring-1 focus-visible:ring-blue-500 rounded-2xl h-11 text-sm font-bold"
              />
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
              {filteredData.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 space-y-3">
                  <Loader2 className="animate-spin text-blue-600" size={36} />
                  <p className="text-slate-400 font-bold text-sm">{t('جاري جلب الطلبات لحظياً أو لا توجد نتائج مطابقة')}</p>
                </div>
              ) : (
                filteredData.map((item, index) => (
                  <div key={item.id || index} className="bg-white rounded-3xl p-2 shadow-sm border border-slate-100 hover:shadow-md transition-shadow">
                    {renderHumanReadableData(item)}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* مودال بيانات المستخدم/المحامي */}
      {userDetailsModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4">
          <div 
            dir={language === 'ar' ? 'rtl' : 'ltr'} 
            className="bg-white rounded-[2.5rem] w-full max-w-md p-6 shadow-2xl relative space-y-6 animate-in fade-in zoom-in duration-200"
          >
            <button type="button" onClick={() => setUserDetailsModalOpen(false)} className="absolute top-6 left-6 p-2 bg-slate-100 hover:bg-rose-50 hover:text-rose-600 rounded-full text-slate-500 transition-colors">
              <X size={20} />
            </button>
            
            <div className="text-center space-y-2 pt-2">
              <div className="w-14 h-14 bg-blue-50 rounded-full flex items-center justify-center mx-auto text-blue-600 border border-blue-100 shadow-sm">
                <Users size={26} />
              </div>
              <h3 className="text-lg font-black text-slate-900">{t('بيانات المستخدم/المحامي')}</h3>
              <p className="text-xs text-slate-500 font-bold">{t('معلومات الملف الشخصي المسجلة بالنظام')}</p>
            </div>

            {loadingUserDetails ? (
              <div className="flex justify-center items-center py-10">
                <Loader2 className="animate-spin text-blue-600" size={32} />
              </div>
            ) : (
              <div className="bg-slate-50 p-4 rounded-2xl space-y-3 border border-slate-100 text-sm">
                <div className="flex justify-between items-center pb-2 border-b border-slate-200/60">
                  <span className="text-slate-400 font-bold text-xs">{t('الاسم')}:</span>
                  <span className="font-black text-slate-900">
                    {userDetailsData ? `${userDetailsData.firstName || ''} ${userDetailsData.lastName || ''}`.trim() || userDetailsData.name || selectedUser?.name : selectedUser?.name || t('غير متوفر')}
                  </span>
                </div>

                <div className="flex justify-between items-center pb-2 border-b border-slate-200/60">
                  <span className="text-slate-400 font-bold text-xs">User ID:</span>
                  <span className="font-mono text-xs font-bold text-indigo-600 bg-indigo-50 px-2 py-1 rounded-lg">
                    {selectedUser?.id || t('غير متوفر')}
                  </span>
                </div>

                <div className="flex justify-between items-center pb-2 border-b border-slate-200/60">
                  <span className="text-slate-400 font-bold text-xs">{t('الرقم القومي')} </span>
                  <span className="font-mono text-xs font-black text-slate-800">
                    {userDetailsData?.nationalId || userDetailsData?.NationalId || t('غير مسجل')}
                  </span>
                </div>

                <div className="flex justify-between items-center">
                  <span className="text-slate-400 font-bold text-xs">{t('رقم التليفون')}:</span>
                  <span className="font-mono text-xs font-black text-emerald-600" dir="ltr">
                    {userDetailsData?.phoneNumber || userDetailsData?.phone || t('غير مسجل')}
                  </span>
                </div>
              </div>
            )}

            <Button onClick={() => setUserDetailsModalOpen(false)} className="w-full bg-slate-900 hover:bg-slate-800 text-white rounded-2xl h-12 font-black shadow-md">
              {t('إغلاق')}   
            </Button>
          </div>
        </div>
      )}

      {/* مودال سجل مراسلات الدردشة */}
      {isChatOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white rounded-[2.5rem] w-full max-w-xl h-[80vh] flex flex-col shadow-2xl overflow-hidden border border-slate-100 animate-in fade-in zoom-in duration-200">
            <div className="px-6 py-5 border-b flex justify-between items-center bg-slate-50">
              <div>
                <h3 className="text-base font-black text-slate-900">{t('سجل مراسلات الدردشة')} (Monitoring)</h3>
                <p className="text-[11px] text-slate-500 font-bold">رصد كامل لحوار الطرفين للفصل في النزاعات</p>
              </div>
              <button type="button" onClick={() => setIsChatOpen(false)} className="p-2 hover:bg-slate-200 rounded-full text-slate-500 transition-colors">
                <X size={20} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/50">
              {loadingChat ? (
                <div className="flex justify-center items-center h-full"><Loader2 className="animate-spin text-blue-600" size={36} /></div>
              ) : chatHistory.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-slate-400 text-xs font-bold space-y-2">
                  <MessageSquare size={32} className="text-slate-300" />
                  <p>{t('لا توجد رسائل مسجلة في شات هذا الطلب حتى الآن')}</p>
                </div>
              ) : (
                chatHistory.map((msg, idx) => (
                  <div key={idx} className="bg-white p-3.5 rounded-2xl border border-slate-100 shadow-sm space-y-1">
                    <div className="flex justify-between text-[10px] text-slate-400 font-bold">
                      <span className="text-indigo-600">{msg.senderName || msg.senderId}</span>
                      <span>{msg.createdAt ? new Date(msg.createdAt?.toDate ? msg.createdAt.toDate() : msg.createdAt).toLocaleTimeString('ar-EG') : ''}</span>
                    </div>
                    <p className="font-bold text-slate-800 text-xs leading-relaxed">{msg.message || msg.text || t('محتوى رسالة')}</p>
                  </div>
                ))
              )}
            </div>

            <div className="p-4 bg-white border-t">
              <Button onClick={() => setIsChatOpen(false)} className="w-full bg-slate-900 hover:bg-slate-800 text-white rounded-2xl h-12 font-black">
                {t('إغلاق')}   
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}