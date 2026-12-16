'use client';

import React, { useState, useEffect, useRef } from 'react';
import { db, auth } from '@/lib/firebase';
import { collection, query, where, onSnapshot, getDoc, updateDoc, doc, addDoc, serverTimestamp } from 'firebase/firestore';
import { onAuthStateChanged, getAuth } from 'firebase/auth';
import { useRouter } from 'next/navigation';
import { MessageSquare, PlusCircle, ArrowLeft, Briefcase, AlertTriangle, Siren, X, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import ChatDialog from '@/components/assistant/ChatDialog';
import { useToast } from '@/app/hooks/use-toast';
import { useLanguage } from '@/components/language-switcher';
import { useBackgroundLocation } from '@/app/background-location/location-disclosure';

interface TaskItem {
  id: string;
  type: string;
  status?: string;
  subject?: string;
  summary?: string;
  situationDescription?: string;
  assignedToName?: string;
  sourceCollection?: string;
  [key: string]: any;
}

export default function ClientDashboard() {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [unreadMessages, setUnreadMessages] = useState<Record<string, number>>({});
  const [tasksNotificationCount, setTasksNotificationCount] = useState<number>(0);
  const [emergencyNotificationCount, setEmergencyNotificationCount] = useState<number>(0);
  const [accountStatus, setAccountStatus] = useState('active');
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<'main' | 'tasks'>('main');
  const { ensureForegroundLocation } = useBackgroundLocation();
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [issueText, setIssueText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [currentUserData, setCurrentUserData] = useState<any>(null);

  // فتح نفس مسار علامة AI في الهيدر عبر زرار أمين
  const [isAmeenOpen, setIsAmeenOpen] = useState(false);

  const router = useRouter();
  const { toast } = useToast();
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const isSuspended = accountStatus === 'suspended';
  const restrictedClass = isSuspended ? 'opacity-30 grayscale cursor-not-allowed pointer-events-none' : 'hover:shadow-xl';

  const { t, language } = useLanguage();
  const isRtl = language === 'ar';

  useEffect(() => {
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    let active = true;

    const updateLocation = async (uid: string) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) return;

      let intervalMinutes = 30;
      try {
        const configSnap = await getDoc(doc(db, 'settings', 'global_config'));
        if (configSnap.exists() && configSnap.data().locationUpdateIntervalMinutes) {
          intervalMinutes = Number(configSnap.data().locationUpdateIntervalMinutes);
        }
      } catch (err) {
        console.error('Error fetching interval config:', err);
      }

      if (!active) return;

      const savePos = async (pos: GeolocationPosition) => {
        const { latitude, longitude } = pos.coords;
        let addressStr = '';
        try {
          if (typeof window !== 'undefined' && (window as any).google?.maps) {
            const geocodingLib = (await (window as any).google.maps.importLibrary('geocoding')) as google.maps.GeocodingLibrary;
            const geocoder = new geocodingLib.Geocoder();
            const response = await geocoder.geocode({ location: { lat: latitude, lng: longitude } });
            if (response.results[0]) addressStr = response.results[0].formatted_address;
          }
        } catch (e) {
          console.error('Geocoding error:', e);
        }
        if (!active) return;
        await updateDoc(doc(db, 'users', uid), {
          'currentLocation.lat': latitude,
          'currentLocation.lng': longitude,
          ...(addressStr ? { 'currentLocation.address': addressStr } : {}),
          'currentLocation.lastUpdate': serverTimestamp(),
        });
      };

      const fetchBrowserPos = () => {
        navigator.geolocation.getCurrentPosition(
          (pos) => void savePos(pos),
          (err) => {
            if (err?.code === err?.TIMEOUT || err?.code === err?.POSITION_UNAVAILABLE) {
              navigator.geolocation.getCurrentPosition(
                (p) => void savePos(p),
                (e) => console.warn('Browser GPS fallback error:', e),
                { enableHighAccuracy: false, timeout: 25000, maximumAge: 300000 }
              );
            } else {
              console.warn('Browser GPS error:', err);
            }
          },
          { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 }
        );
      };

      const isNative = Boolean((window as any).Capacitor?.isNativePlatform?.() || (window as any).AndroidBridge);
      if (isNative) {
        ensureForegroundLocation(() => {
          navigator.geolocation.getCurrentPosition(
            (pos) => void savePos(pos),
            (error) => console.warn('GPS error:', error),
            { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 }
          );
        });
      } else {
        ensureForegroundLocation(fetchBrowserPos);
      }

      const delayMs = intervalMinutes <= 0 ? 60000 : intervalMinutes * 60 * 1000;
      timeoutId = setTimeout(() => void updateLocation(uid), delayMs);
    };

    const unsubAuth = onAuthStateChanged(auth, (user) => {
      if (timeoutId) clearTimeout(timeoutId);
      if (user && active) void updateLocation(user.uid);
    });

    return () => {
      active = false;
      unsubAuth();
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [ensureForegroundLocation]);

  useEffect(() => {
    const authInstance = getAuth();
    let unsubDoc: (() => void) | undefined;

    const unsubAuth = onAuthStateChanged(authInstance, (currentUserAuth) => {
      if (unsubDoc) {
        unsubDoc();
        unsubDoc = undefined;
      }
      if (!currentUserAuth) {
        setWalletBalance(0);
        return;
      }

      unsubDoc = onSnapshot(doc(db, 'users', currentUserAuth.uid), (docSnap) => {
        if (docSnap.exists()) {
          const userData = docSnap.data();
          const status = userData.accountStatus || 'active';
          setWalletBalance(Number(userData.walletBalance ?? 0));
          setCurrentUserData((prev: any) => ({ ...(prev || {}), uid: currentUserAuth.uid, ...userData }));
          setAccountStatus(status === 'suspended' || status === 'blocked' || status === 'banned' ? status : 'active');
        }
      });
    });

    return () => {
      if (unsubDoc) unsubDoc();
      unsubAuth();
    };
  }, []);

  useEffect(() => {
    audioRef.current = new Audio('/lawyerliveaiTone.mp3');

    const unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
      if (user) {
        const userDoc = await getDoc(doc(db, 'users', user.uid));
        if (userDoc.exists()) {
          const uData = userDoc.data();
          setCurrentUserData({ uid: user.uid, ...uData });
          setAccountStatus(uData.accountStatus || 'active');
        }

        const consultationsQuery = query(collection(db, 'consultation_requests'), where('clientId', '==', user.uid));
        const emergencyQuery = query(collection(db, 'emergency_lawyer'), where('clientId', '==', user.uid));

        let consultationsList: TaskItem[] = [];
        let emergencyList: TaskItem[] = [];

        const updateTasksState = () => {
          setTasks([...consultationsList, ...emergencyList]);
          setLoading(false);
        };

        const unsubConsultations = onSnapshot(consultationsQuery, (snapshot) => {
          consultationsList = snapshot.docs.map((d) => ({
            id: d.id,
            ...d.data(),
            type: 'consultation',
            sourceCollection: 'consultation_requests',
          })) as TaskItem[];
          updateTasksState();

          consultationsList.forEach((task) => {
            const talkPath = collection(db, 'consultation_requests', task.id, 'chat', 'chat', 'Talk');
            const qUnread = query(talkPath, where('isRead', '==', false), where('senderId', '!=', user.uid));
            onSnapshot(qUnread, (msgSnap) => {
              const unreadCount = msgSnap.size;
              setUnreadMessages((prev) => {
                const currentCount = prev[task.id] || 0;
                if (unreadCount > currentCount) audioRef.current?.play().catch(() => {});
                return { ...prev, [task.id]: unreadCount };
              });
            });
          });
        });

        const unsubEmergency = onSnapshot(emergencyQuery, (snapshot) => {
          emergencyList = snapshot.docs.map((d) => ({
            id: d.id,
            ...d.data(),
            type: 'emergency',
            sourceCollection: 'emergency_lawyer',
          })) as TaskItem[];
          updateTasksState();

          emergencyList.forEach((task) => {
            const talkPath = collection(db, 'emergency_lawyer', task.id, 'chat', 'chat', 'Talk');
            const qUnread = query(talkPath, where('isRead', '==', false), where('senderId', '!=', user.uid));
            onSnapshot(qUnread, (msgSnap) => {
              const unreadCount = msgSnap.size;
              setUnreadMessages((prev) => {
                const currentCount = prev[task.id] || 0;
                if (unreadCount > currentCount) audioRef.current?.play().catch(() => {});
                return { ...prev, [task.id]: unreadCount };
              });
            });
          });
        });

        const qConsultationNotifications = query(
          collection(db, 'notifications'),
          where('userId', '==', user.uid),
          where('type', 'not-in', ['emergency_offer_accepted', 'new_emergency_request', 'emergency_update', 'emergency_offer_received'])
        );

        const qEmergencyNotifications = query(
          collection(db, 'notifications'),
          where('userId', '==', user.uid),
          where('type', 'in', ['emergency_offer_accepted', 'new_emergency_request', 'emergency_update', 'emergency_offer_received'])
        );

        const unsubConsultationNotifs = onSnapshot(qConsultationNotifications, (snapshot) => {
          const allNotifs = snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as any[];
          const unreadNotifs = allNotifs.filter((n) => (typeof n.isRead === 'object' && n.isRead !== null ? !n.isRead[user.uid] : !n.isRead));
          setTasksNotificationCount(unreadNotifs.length);
        });

        const unsubEmergencyNotifs = onSnapshot(qEmergencyNotifications, (snapshot) => {
          const allNotifs = snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as any[];
          const unreadNotifs = allNotifs.filter((n) => (typeof n.isRead === 'object' && n.isRead !== null ? !n.isRead[user.uid] : !n.isRead));
          setEmergencyNotificationCount(unreadNotifs.length);
        });

        return () => {
          unsubConsultations();
          unsubEmergency();
          unsubConsultationNotifs();
          unsubEmergencyNotifs();
        };
      } else {
        router.push('/login');
      }
    });
    return () => unsubscribeAuth();
  }, [router]);

  const totalUnreadChat = Object.values(unreadMessages).reduce((a, b) => a + b, 0);

  const submitIssueReport = async () => {
    if (!issueText.trim()) return;
    setIsSubmitting(true);
    try {
      const user = auth.currentUser;
      let finalName = currentUserData?.firstName || currentUserData?.lastName || t('مستخدم');
      let finalPhone = currentUserData?.phoneNumber || '';
      let finalNationalId = currentUserData?.nationalId || '';
      let finalEmail = user?.email || currentUserData?.email || '';
      let finalRole = currentUserData?.userType || '';

      if (user) {
        const userSnap = await getDoc(doc(db, 'users', user.uid));
        if (userSnap.exists()) {
          const userData = userSnap.data();
          const fName = userData.firstName || '';
          const lName = userData.lastName || '';
          finalName = fName || lName ? `${fName} ${lName}`.trim() : userData.name || userData.fullName || t('مستخدم');
          finalPhone = userData.phoneNumber || userData.phone || '';
          finalNationalId = userData.nationalId || '';
          finalEmail = userData.email || user.email || '';
          finalRole = userData.userType || userData.role || '';
        }
      }

      await addDoc(collection(db, 'admin_issues'), {
        senderId: user?.uid || currentUserData?.uid || '',
        senderRole: finalRole,
        senderName: finalName,
        senderPhone: finalPhone,
        NationalId: finalNationalId,
        email: finalEmail,
        text: issueText,
        status: 'unassigned',
        handledBy: { adminId: null, adminName: null },
        isRead: false,
        createdAt: serverTimestamp(),
      });

      toast({ title: t('تم إرسال البلاغ بنجاح للإدارة') });
      setIssueText('');
      setIsReportModalOpen(false);
    } catch (error) {
      console.error('خطأ في إرسال البلاغ:', error);
      toast({ title: t('حدث خطأ أثناء إرسال البلاغ'), variant: 'destructive' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const activeUid = auth.currentUser?.uid || currentUserData?.uid || '';

  return (
    <div
      className={`min-h-screen bg-[#f8fafc] pt-[46px] sm:pt-[52px] px-4 pb-10 ${isRtl ? 'text-right' : 'text-left'}`}
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      <main className={`max-w-xl mx-auto space-y-1.5 font-sans ${isRtl ? 'text-right' : 'text-left'}`}>
        {/* شريط إجمالي الرصيد: يمين في العربي ويسار في الإنجليزي */}
        <div className="w-full max-w-md mx-auto flex justify-start">
          <button
            type="button"
            onClick={() => !isSuspended && router.push('/payments')}
            disabled={isSuspended}
            className={`inline-flex items-center gap-2 bg-white px-3.5 py-1.5 rounded-xl shadow-sm border border-blue-100/80 transition ${
              isSuspended ? 'opacity-30 grayscale cursor-not-allowed pointer-events-none' : 'hover:border-blue-300 hover:shadow cursor-pointer'
            }`}
          >
            <span className="w-6 h-6 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <Wallet size={15} strokeWidth={2.5} />
            </span>
            <span className="text-xs font-semibold text-slate-600">{t('إجمالي الرصيد')}</span>
            <span
              className="text-sm font-black text-blue-600 tracking-tight inline-flex items-baseline gap-1.5"
              dir={language === 'ar' ? 'rtl' : 'ltr'}
            >
              {language === 'ar' ? (
                <>
                  <span dir="ltr">{walletBalance.toFixed(2)}</span>
                  <span>{t('جنيه')}</span>
                </>
              ) : (
                <>
                  <span dir="ltr">{walletBalance.toFixed(2)}</span>
                  <span>{t('جنيه')}</span>
                </>
              )}
            </span>
          </button>
        </div>

        {view !== 'main' ? (
          <div className="bg-white rounded-[2rem] p-5 shadow-xl border border-indigo-50">
            <div className="flex justify-between items-center mb-4 px-2">
              <h3 className="font-black text-slate-800 text-xs uppercase">{t('سجل المهمات')}</h3>
              <Button variant="ghost" className="rounded-full h-9 w-9 p-0" onClick={() => setView('main')}>
                <ArrowLeft size={18} />
              </Button>
            </div>
            <div className="grid gap-2.5 max-h-[420px] overflow-y-auto px-1">
              {tasks.length === 0 ? (
                <p className="text-center text-slate-400 py-6 text-xs">{t('لا توجد مهمات أو استشارات مسجلة حتى الآن.')}</p>
              ) : (
                tasks.map((item) => (
                  <div
                    key={item.id}
                    onClick={() =>
                      !isSuspended &&
                      router.push(item.type === 'consultation' ? `/client/tasks/${item.id}` : `/chat/${item.id}?col=emergency_lawyer`)
                    }
                    className="relative p-4 cursor-pointer bg-white rounded-xl shadow-sm border border-slate-100 mb-1.5 hover:border-indigo-200 transition-all"
                  >
                    {(unreadMessages[item.id] || 0) > 0 && !isSuspended && (
                      <div className="absolute left-5 top-1/2 -translate-y-1/2 w-2.5 h-2.5 bg-red-500 rounded-full" />
                    )}
                    <div className="flex justify-between items-start">
                      <div>
                        <span className="text-[10px] font-bold px-2 py-0.5 bg-slate-100 text-slate-600 rounded-md mb-1 inline-block">
                          {item.type === 'consultation' ? t('استشارة قانونية') : t('محامي طوارئ')}
                        </span>
                        <p className="font-black text-slate-800 text-xs mt-0.5">
                          {item.summary || item.subject || item.situationDescription || t('طلب استشارة قانونية')}
                        </p>
                      </div>
                      <span className="text-[11px] text-indigo-600 font-bold">
                        {item.status === 'quoted' ? t('يوجد عروض') : item.status || t('قيد المعالجة')}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap justify-center gap-2.5 max-w-md mx-auto pt-0.5">
            <Card
              onClick={() => !isSuspended && router.push('/client/new-consultation')}
              className={`cursor-pointer w-32 h-32 rounded-[2.2rem] border-none shadow-sm flex flex-col items-center justify-center gap-1.5 ${restrictedClass}`}
            >
              <div className="relative">
                <div className="bg-blue-50 p-2.5 rounded-2xl text-blue-600">
                  <PlusCircle size={26} strokeWidth={2.5} />
                </div>
              </div>
              <span className="font-black text-slate-700 text-xs">{t('طلب استشارة')}</span>
            </Card>

            <Card
              onClick={() => !isSuspended && router.push('/client/tasks')}
              className={`relative cursor-pointer w-32 h-32 rounded-[2.2rem] border-none shadow-sm flex flex-col items-center justify-center gap-1.5 ${restrictedClass}`}
            >
              <div className="relative">
                {tasksNotificationCount > 0 && !isSuspended && (
                  <span className="absolute -top-3 left-1/2 -translate-x-1/2 bg-amber-500 text-white text-[11px] font-black px-2 py-0.5 rounded-full shadow-md animate-bounce border-2 border-white z-10">
                    {tasksNotificationCount}
                  </span>
                )}
                <div className="bg-emerald-50 p-2.5 rounded-2xl text-emerald-600">
                  <Briefcase size={26} strokeWidth={2.5} />
                </div>
              </div>
              <span className="font-black text-slate-700 text-xs">{t('سجل المهمات')}</span>
            </Card>

            <Card
              onClick={() => !isSuspended && router.push('/client/chats')}
              className={`relative cursor-pointer w-32 h-32 rounded-[2.2rem] border-none shadow-sm flex flex-col items-center justify-center gap-1.5 ${restrictedClass}`}
            >
              <div className="relative">
                {totalUnreadChat > 0 && !isSuspended && (
                  <span className="absolute -top-3 left-1/2 -translate-x-1/2 bg-indigo-600 text-white text-[11px] font-black px-2 py-0.5 rounded-full shadow-md animate-bounce border-2 border-white z-10">
                    {totalUnreadChat}
                  </span>
                )}
                <div className="bg-sky-50 p-2.5 rounded-2xl text-sky-600">
                  <MessageSquare size={26} strokeWidth={2.5} />
                </div>
              </div>
              <span className="font-black text-slate-700 text-xs">{t('الدردشة')}</span>
            </Card>

            <Card
              onClick={() => !isSuspended && router.push('/client/emergency-lawyer')}
              className={`relative cursor-pointer w-32 h-32 rounded-[2.2rem] border-none shadow-xl flex flex-col items-center justify-center gap-1.5 ${restrictedClass}`}
            >
              <div className="relative">
                {emergencyNotificationCount > 0 && !isSuspended && (
                  <span className="absolute -top-3 left-1/2 -translate-x-1/2 bg-rose-500 text-white text-[11px] font-black px-2 py-0.5 rounded-full shadow-md animate-bounce border-2 border-white z-10">
                    {emergencyNotificationCount}
                  </span>
                )}
                <div className="bg-rose-50 p-2.5 rounded-2xl text-rose-600">
                  <Siren size={26} strokeWidth={2.5} />
                </div>
              </div>
              <span className="font-black text-slate-700 text-xs">{t('محامي طوارئ')}</span>
            </Card>

            {/* زرار أمين يفتح نفس مسار علامة AI في الهيدر */}
            <Card
              onClick={() => !isSuspended && setIsAmeenOpen(true)}
              className={`cursor-pointer w-32 h-32 rounded-[2.2rem] border-none shadow-sm flex flex-col items-center justify-between bg-white overflow-hidden p-0 ${restrictedClass}`}
            >
              <div className="flex-1 w-full overflow-hidden bg-slate-100 flex items-center justify-center">
                <img
                  src="/ameen-secret-keeper.jpg"
                  alt={t('أمين')}
                  className="w-full h-full object-cover object-[50%_4%] scale-[0.97] contrast-105"
                />
              </div>
              <span className="font-black text-slate-700 text-xs py-1 bg-white w-full text-center">{t('أمين')}</span>
            </Card>

            <Card
              onClick={() => setIsReportModalOpen(true)}
              className="cursor-pointer w-32 h-32 rounded-[2.2rem] border-none shadow-sm hover:shadow-xl flex flex-col items-center justify-center gap-1.5 bg-rose-50/50"
            >
              <div className="bg-rose-100 p-2.5 rounded-2xl text-rose-600">
                <AlertTriangle size={26} strokeWidth={2.5} />
              </div>
              <span className="font-black text-slate-700 text-xs">{t('إبلاغ عن مشكلة')}</span>
            </Card>
          </div>
        )}

        <Dialog open={isAmeenOpen} onOpenChange={setIsAmeenOpen}>
          <DialogContent
            onPointerDownOutside={(e) => e.preventDefault()}
            className="p-0 max-w-2xl h-[90dvh] sm:h-[80vh] flex flex-col overflow-hidden border-none shadow-2xl rounded-2xl"
          >
            <div className="sr-only">
              <DialogTitle>{t('المساعد الذكي')}</DialogTitle>
              <DialogDescription>{t('مساعد محامي لايڤ AI')}</DialogDescription>
            </div>
            <ChatDialog
              userType={currentUserData?.userType || 'client'}
              userName={currentUserData?.firstName || 'مستخدم'}
              userId={activeUid}
            />
          </DialogContent>
        </Dialog>

        {isReportModalOpen && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div
              className="bg-white rounded-[2rem] w-full max-w-lg p-6 shadow-2xl relative space-y-5 animate-in fade-in zoom-in duration-200"
              dir={language === 'ar' ? 'rtl' : 'ltr'}
            >
              <button onClick={() => setIsReportModalOpen(false)} className="absolute top-5 left-5 text-slate-400 hover:text-slate-600 transition-colors">
                <X size={18} />
              </button>
              <div className="text-center space-y-2 pt-1">
                <div className="w-11 h-11 bg-rose-50 rounded-full flex items-center justify-center mx-auto text-rose-500 border border-rose-100">
                  <AlertTriangle size={22} />
                </div>
                <h2 className="text-lg font-black text-slate-900">{t('إبلاغ عن مشكلة')}</h2>
                <p className="text-[11px] text-slate-500 font-bold" dir={language === 'ar' ? 'rtl' : 'ltr'}>
                  {t('اشرح لنا المشكلة')}
                </p>
              </div>
              <div className="space-y-1.5">
                <textarea
                  value={issueText}
                  onChange={(e) => setIssueText(e.target.value)}
                  maxLength={1000}
                  rows={5}
                  placeholder={t('اشرح الموقف')}
                  className="w-full rounded-2xl border border-rose-100 bg-white p-3.5 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-400 resize-none"
                />
                <div className="flex justify-between items-center text-[10px] text-slate-400 font-bold px-1" dir={language === 'ar' ? 'rtl' : 'ltr'}>
                  <span>{t('الحد الأدنى 10 أحرف')}</span>
                  <span>1000/{issueText.length}</span>
                </div>
              </div>
              <div className="flex gap-2.5 pt-1">
                <Button
                  onClick={() => setIsReportModalOpen(false)}
                  variant="outline"
                  className="flex-1 rounded-2xl h-11 font-black border-slate-200 text-slate-600 hover:bg-slate-50 text-xs"
                >
                  {t('رجوع')}
                </Button>
                <Button
                  onClick={submitIssueReport}
                  disabled={isSubmitting || issueText.trim().length < 10}
                  className="flex-1 rounded-2xl h-11 font-black bg-rose-500 hover:bg-rose-600 text-white shadow-lg shadow-rose-500/20 disabled:opacity-50 text-xs"
                >
                  {isSubmitting ? t('جاري الإرسال...') : t('إرسال البلاغ الآن')}
                </Button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}