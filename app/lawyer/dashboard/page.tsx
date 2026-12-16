'use client';
import { useRef, useEffect, useState } from 'react';
import { doc, updateDoc, serverTimestamp, getDoc, getDocs, collection, query, where, onSnapshot, addDoc, arrayUnion } from 'firebase/firestore';
import { getAuth, onAuthStateChanged } from 'firebase/auth';
import { db, auth } from '@/lib/firebase'; 
import { Card } from '@/components/ui/card';
import { MessageCircle, MapPin, Calendar, Zap, ClipboardList, Users, AlertCircle, AlertTriangle, RefreshCw, Wallet } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useToast } from '@/app/hooks/use-toast';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import ChatDialog from '@/components/assistant/ChatDialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useUser } from '@/app/firebase/provider';
import { useLanguage } from '@/components/language-switcher';
import { useBackgroundLocation } from '@/app/background-location/location-disclosure';

function isIosDashboardDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    Capacitor?: { getPlatform?: () => string };
  };
  if (win.Capacitor?.getPlatform?.() === 'ios') return true;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /iPhone|iPad|iPod/i.test(ua);
}

export default function LawyerDashboardPage() {
  const previousCountRef = useRef(0);
  const previousChatUnreadCountRef = useRef(0);
  const [isClient, setIsClient] = useState(false);
  const [isIosDevice, setIsIosDevice] = useState(false);
  const { ensureForegroundLocation } = useBackgroundLocation();
  const [accountStatus, setAccountStatus] = useState('active'); 
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [myActiveNotificationsCount, setMyActiveNotificationsCount] = useState(0); 
  const [colleaguesCount, setColleaguesCount] = useState(0); 
  const [radarCount, setRadarCount] = useState(0);
  const [emergencyCount, setEmergencyCount] = useState(0);
  const [agendaCount, setAgendaCount] = useState(0);
  const [chatsCount, setChatsCount] = useState(0);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isAmeenOpen, setIsAmeenOpen] = useState(false);
  const [reportText, setReportText] = useState('');
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);
  const [needsScroll, setNeedsScroll] = useState(false);
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const { t, language } = useLanguage();
  const isRtl = language === 'ar';
  const { user } = useUser();
  const router = useRouter();
  const { toast } = useToast();
  
  const isSuspended = accountStatus === 'suspended' || accountStatus === 'blocked';
  const restrictedClass = isSuspended ? "opacity-30 grayscale cursor-not-allowed pointer-events-none" : "hover:shadow-lg transition-shadow cursor-pointer";

  // التحقق من السوبر أدمن بالـ ID حصرياً
  const superAdminId = "XHRJQedcrcVNpSHGCwUWiCwlQdq2";
  const isOwner = user?.uid === superAdminId || currentUser?.uid === superAdminId;
  const visibleCardsCount = 8 + (isOwner ? 1 : 0);

  useEffect(() => {
    setIsIosDevice(isIosDashboardDevice());
  }, []);

  useEffect(() => {
    if (!isClient) return;

    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;

    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';

    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, [isClient]);

  useEffect(() => {
    if (!isClient) return;

    const checkOverflow = () => {
      const container = gridContainerRef.current;
      if (!container) {
        setNeedsScroll(false);
        return;
      }

      const rect = container.getBoundingClientRect();
      const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
      const availableHeight = Math.max(viewportHeight - rect.top - 24, 0);
      const hasOverflow = container.scrollHeight > availableHeight || visibleCardsCount > 8;
      setNeedsScroll(hasOverflow);
    };

    checkOverflow();
    window.addEventListener('resize', checkOverflow);
    return () => {
      window.removeEventListener('resize', checkOverflow);
    };
  }, [isClient, visibleCardsCount, currentUser?.tomorrowsLocation?.address]);

  const playNotificationSound = () => {
    // تم إلغاء تشغيل الصوت بناءً على رغبتك، وباقي الوظائف تعمل بشكل طبيعي
  };

  useEffect(() => {
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    let active = true;

    const performUpdate = async (uid: string) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) return;

      let intervalMinutes = 30; 
      try {
        const configSnap = await getDoc(doc(db, 'settings', 'global_config'));
        if (configSnap.exists() && configSnap.data().locationUpdateIntervalMinutes) {
          intervalMinutes = Number(configSnap.data().locationUpdateIntervalMinutes);
        }
      } catch (err) {
        console.error("Error fetching interval config:", err);
      }

      if (!active) return;

      const savePos = async (pos: GeolocationPosition) => {
        const { latitude, longitude } = pos.coords;
        const userRef = doc(db, 'users', uid);

        let addressStr = "";
        try {
          if (typeof window !== 'undefined' && (window as any).google?.maps) {
            const geocodingLib = await (window as any).google.maps.importLibrary("geocoding") as google.maps.GeocodingLibrary;
            const geocoder = new geocodingLib.Geocoder();
            const response = await geocoder.geocode({ location: { lat: latitude, lng: longitude } });
            if (response.results[0]) {
              addressStr = response.results[0].formatted_address;
            }
          }
        } catch (e) {
          console.error("Geocoding error:", e);
        }

        if (!active) return;
        await updateDoc(userRef, {
          'currentLocation.lat': latitude,
          'currentLocation.lng': longitude,
          ...(addressStr ? { 'currentLocation.address': addressStr } : {}),
          'currentLocation.lastUpdate': serverTimestamp()
        });
      };

      const fetchBrowserPos = () => {
        navigator.geolocation.getCurrentPosition(
          (pos) => void savePos(pos),
          (error) => {
            if (error?.code === error?.TIMEOUT || error?.code === error?.POSITION_UNAVAILABLE) {
              navigator.geolocation.getCurrentPosition(
                (p) => void savePos(p),
                (e) => console.warn("Browser GPS fallback error:", e),
                { enableHighAccuracy: false, timeout: 25000, maximumAge: 300000 }
              );
            } else {
              console.warn("Browser GPS error:", error);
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
            (error) => console.warn("GPS error:", error),
            { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 }
          );
        });
      } else {
        ensureForegroundLocation(fetchBrowserPos);
      }

      const delayMs = intervalMinutes <= 0 ? 60000 : intervalMinutes * 60 * 1000;
      timeoutId = setTimeout(() => void performUpdate(uid), delayMs);
    };

    const unsubAuth = onAuthStateChanged(auth, (u) => {
      if (timeoutId) clearTimeout(timeoutId);
      if (u && active) void performUpdate(u.uid);
    });

    return () => {
      active = false;
      unsubAuth();
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [ensureForegroundLocation]);
  
  useEffect(() => {
    const authInstance = getAuth();
    let unsubUserDoc: (() => void) | undefined;

    const unsubAuth = onAuthStateChanged(authInstance, (currentUserAuth) => {
      if (unsubUserDoc) {
        unsubUserDoc();
        unsubUserDoc = undefined;
      }

      if (!currentUserAuth) {
        setWalletBalance(0);
        return;
      }

      unsubUserDoc = onSnapshot(doc(db, 'users', currentUserAuth.uid), (docSnap) => {
        if (docSnap.exists()) {
          const userData = docSnap.data();
          const status = userData.accountStatus || 'active';
          setWalletBalance(Number(userData.walletBalance ?? 0));
          setCurrentUser((prev: any) => ({ ...(prev || {}), uid: currentUserAuth.uid, ...userData }));

          if (status === 'suspended' || status === 'blocked' || status === 'banned') {
            setAccountStatus(status);
          } else {
            setAccountStatus('active');
          }
        }
      });
    });

    return () => {
      if (unsubUserDoc) unsubUserDoc();
      unsubAuth();
    };
  }, []);

  useEffect(() => {
    const auth = getAuth();
    const user = auth.currentUser;
    if (!user) return;

    const q = query(
      collection(db, 'consultation_requests'),
      where('assignedTo', '==', user.uid)
    );

    let unsubTalks: (() => void)[] = [];

    const unsubscribeMain = onSnapshot(q, (snapshot) => {
      unsubTalks.forEach(unsub => unsub());
      unsubTalks = [];

      let countsMap: { [key: string]: number } = {};

      snapshot.docs.forEach((docSnap) => {
        const requestId = docSnap.id;
        const talkRef = collection(db, `consultation_requests/${requestId}/chat/chat/Talk`);
        
        const unreadTalkQuery = query(
          talkRef,
          where('isRead', '==', false),
          where('senderId', '!=', user.uid)
        );

        const unsub = onSnapshot(unreadTalkQuery, (talkSnap) => {
          countsMap[requestId] = talkSnap.size;

          const totalUnread = Object.values(countsMap).reduce((acc, curr) => acc + curr, 0);

          setChatsCount(prev => {
            if (totalUnread > prev) {
              playNotificationSound();
            }
            return totalUnread;
          });
        });

        unsubTalks.push(unsub);
      });

      if (snapshot.empty) {
        setChatsCount(0);
      }
    });

    return () => {
      unsubscribeMain();
      unsubTalks.forEach(unsub => unsub());
    };
  }, []);

  useEffect(() => { setIsClient(true); }, []);

  useEffect(() => {
    const auth = getAuth();
    const unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
      if (user) {
        const userDoc = await getDoc(doc(db, 'users', user.uid));
        if (userDoc.exists()) {
          const uData = userDoc.data();
          setCurrentUser({ uid: user.uid, ...uData });
          setAccountStatus(uData.accountStatus || 'active');
          setWalletBalance(Number(uData.walletBalance ?? 0));
        }

        const unsubMyReqs = onSnapshot(query(collection(db, 'colleague_requests')), (snap) => {
          const docs = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
          
          const unreadCount = docs.filter((r: any) => {
            const reqId = r.requesterId || r.userId;
            if (reqId === user.uid) return false;

            let viewedByArray: string[] = [];
            if (Array.isArray(r.viewedBy)) {
              viewedByArray = r.viewedBy;
            } else if (r.viewedBy && typeof r.viewedBy === 'object') {
              viewedByArray = Object.keys(r.viewedBy);
            }

            const isNotViewed = !viewedByArray.includes(user.uid);
            const isUnreadNotification = r.isRead === false || 
              (r.notifications && r.notifications[user.uid] === false) ||
              (r.notificationStatus && r.notificationStatus[user.uid] === 'unread');

            return isNotViewed || isUnreadNotification;
          }).length;
          
          setColleaguesCount(unreadCount);
          setMyActiveNotificationsCount(unreadCount);

          if (unreadCount > previousCountRef.current && previousCountRef.current !== 0) {
            playNotificationSound();
          }
          previousCountRef.current = unreadCount;
        });
        
        let liveColleague: any[] = [], liveConsultations: any[] = [], liveLawyerLive: any[] = [], liveEmergencyLawyer: any[] = [];
        
        const updateCounts = () => {
          if (!user?.uid) return;

          const hasNotBid = (t: any) => {
            if (!t.bidders || !Array.isArray(t.bidders)) return true;
            return !t.bidders.some((b: any) => (typeof b === 'string' ? b === user.uid : b.bidderId === user.uid));
          };

          const isValidTimeAndStatus = (t: any) => {
            if (!t.status) return false;
            const activeStatuses = ['pending', 'open', 'waiting'];
            if (!activeStatuses.includes(t.status.toLowerCase())) return false;

            if (t.createdAt) {
              const createdAtMillis = t.createdAt.toMillis ? t.createdAt.toMillis() : new Date(t.createdAt).getTime();
              const now = Date.now();
              const diffMinutes = (now - createdAtMillis) / (1000 * 60);
              if (diffMinutes > 15) return false;
            }

            return true;
          };

          const filteredColleague = liveColleague.filter(req => {
            const reqId = req.requesterId || req.userId;
            if (reqId === user.uid) return false;
            
            let viewedByArray: string[] = [];
            if (Array.isArray(req.viewedBy)) {
              viewedByArray = req.viewedBy;
            } else if (req.viewedBy && typeof req.viewedBy === 'object') {
              viewedByArray = Object.keys(req.viewedBy);
            }

            const isNotViewed = !viewedByArray.includes(user.uid);
            const isUnreadNotification = req.isRead === false || (req.notifications && req.notifications[user.uid] === false);
            
            return isValidTimeAndStatus(req) && (isNotViewed || isUnreadNotification) && hasNotBid(req);
          });
          
          setColleaguesCount(filteredColleague.length);

          const filteredConsultations = liveConsultations.filter(t => isValidTimeAndStatus(t) && hasNotBid(t));
          const filteredLawyerLive = liveLawyerLive.filter(t => isValidTimeAndStatus(t) && hasNotBid(t));

          const totalRadar = filteredConsultations.length + filteredLawyerLive.length;
          setRadarCount(totalRadar);

          setMyActiveNotificationsCount(filteredConsultations.length);

          const filteredEmergency = liveEmergencyLawyer.filter(t => isValidTimeAndStatus(t) && hasNotBid(t));
          setEmergencyCount(filteredEmergency.length);
        };

        const unsubC = onSnapshot(query(collection(db, 'colleague_requests')), (s) => {
          liveColleague = s.docs.map(d => ({ id: d.id, ...(d.data() as any) }));
          updateCounts();
        });        

        const unsubCon = onSnapshot(query(collection(db, 'consultation_requests'), where('status', '==', 'pending')), (s) => { 
          liveConsultations = s.docs.map(d => ({ id: d.id, ...(d.data() as any) })); 
          updateCounts(); 
        });

        const unsubL = onSnapshot(query(collection(db, 'Lawyer_live'), where('status', '==', 'pending')), (s) => { 
          liveLawyerLive = s.docs.map(d => ({ id: d.id, ...(d.data() as any) })); 
          updateCounts(); 
        });

        const unsubE = onSnapshot(query(collection(db, 'emergency_lawyer'), where('status', '==', 'pending')), (s) => { 
          liveEmergencyLawyer = s.docs.map(d => ({ id: d.id, ...(d.data() as any) })); 
          updateCounts(); 
        });

        const unreadsMap: Record<string, number> = {};
        
        const updateChatsCount = () => {
          const totalUnread = Object.values(unreadsMap).reduce((a, b) => a + b, 0);
          setChatsCount(totalUnread);
          
          if (totalUnread > previousChatUnreadCountRef.current && previousChatUnreadCountRef.current !== 0) {
            playNotificationSound();
          }
          previousChatUnreadCountRef.current = totalUnread;
        };

        const unsubConsultChats = onSnapshot(query(collection(db, 'consultation_requests'), where('lawyerId', '==', user.uid)), (snapshot) => {
          snapshot.docs.forEach(docSnap => {
            const consultationId = docSnap.id;
            const talkPath = collection(db, 'consultation_requests', consultationId, 'chat', 'chat', 'Talk');
            const qUnread = query(talkPath, where('isRead', '==', false), where('senderId', '!=', user.uid));
            
            onSnapshot(qUnread, (msgSnap) => {
              unreadsMap[`consultation_${consultationId}`] = msgSnap.size;
              updateChatsCount();
            });
          });
        });

        const unsubEmergencyChats = onSnapshot(query(collection(db, 'emergency_lawyer'), where('lawyerId', '==', user.uid)), (snapshot) => {
          snapshot.docs.forEach(docSnap => {
            const emergencyId = docSnap.id;
            const talkPath = collection(db, 'emergency_lawyer', emergencyId, 'chat', 'chat', 'Talk');
            const qUnread = query(talkPath, where('isRead', '==', false), where('senderId', '!=', user.uid));
            
            onSnapshot(qUnread, (msgSnap) => {
              unreadsMap[`emergency_${emergencyId}`] = msgSnap.size;
              updateChatsCount();
            });
          });
        });
        
        return () => { 
          unsubMyReqs(); 
          unsubC(); 
          unsubCon(); 
          unsubL(); 
          unsubE(); 
          unsubConsultChats();
          unsubEmergencyChats();
        };
      } else {
        router.push('/login');
      }
    });

    return () => unsubscribeAuth();
  }, [router]);

  const handleSendReport = async () => {
    const trimmedText = reportText.trim();

    if (trimmedText.length < 10) {
      toast({ 
        title: t("تنبيه"), 
        description: t("عذراً، يجب ألا تقل المشكلة المشروحة عن 10 أحرف"),
        variant: "destructive" 
      });
      return;
    }

    if (trimmedText.length > 1000) {
      toast({ 
        title: t("تنبيه"), 
        description: t("عذراً، النص طويل جداً. الحد الأقصى هو 1000 حرف."),
        variant: "destructive" 
      });
      return;
    }

    setIsSubmittingReport(true);
    try {
      const auth = getAuth();
      const user = auth.currentUser;
      let finalRole = currentUser?.userType || currentUser?.role || "lawyer";
      let finalName = currentUser?.firstName || currentUser?.lastName || currentUser?.name || currentUser?.fullName || "محامي";
      let finalPhone = currentUser?.phoneNumber || currentUser?.phone || "";
      let finalNationalId = currentUser?.nationalId || "";
      let finalEmail = user?.email || currentUser?.email || "";

      if (user) {
        const userDocRef = doc(db, "users", user.uid);
        const userSnap = await getDoc(userDocRef);

        if (userSnap.exists()) {
          const userData = userSnap.data();
          const fName = userData.firstName || "";
          const lName = userData.lastName || "";
          finalName = (fName || lName) ? `${fName} ${lName}`.trim() : (userData.name || userData.fullName || "محامي");
          finalPhone = userData.phoneNumber || userData.phone || "";
          finalNationalId = userData.nationalId || "";
          finalEmail = userData.email || user.email || "";
          finalRole = userData.userType || userData.role || finalRole;
        }
      }

      await addDoc(collection(db, "admin_issues"), {
        senderId: user?.uid || currentUser?.uid || "",
        senderRole: finalRole,
        senderName: finalName,
        senderPhone: finalPhone,
        NationalId: finalNationalId,
        email: finalEmail,
        text: trimmedText,
        status: "unassigned",
        handledBy: {
          adminId: null,
          adminName: null
        },
        isRead: false,
        createdAt: serverTimestamp()
      });

      toast({ title: t("تم إرسال البلاغ بنجاح للإدارة") });
      setReportText('');
      setIsReportModalOpen(false);
    } catch (error) {
      console.error(t("خطأ في إرسال البلاغ:"), error);
      toast({ title: t("حدث خطأ أثناء إرسال البلاغ"), variant: "destructive" });
    } finally {
      setIsSubmittingReport(false);
    }
  };

  if (!isClient) return null;

  const activeUid = auth.currentUser?.uid || user?.uid || currentUser?.uid || '';

  return (
    <div
      className={`h-dvh w-full overflow-hidden bg-[#f8fafc] px-5 pb-3 pt-4 ${isRtl ? 'text-right' : 'text-left'}`}
      style={
        isIosDevice
          ? { paddingTop: 'calc(env(safe-area-inset-top, 0px) + 56px)' }
          : undefined
      }
      dir={isRtl ? 'rtl' : 'ltr'}
    >
    <div ref={gridContainerRef} className="max-w-4xl mx-auto space-y-2.5 overflow-hidden">
      
      {/* شريط رصيد المحفظة: يمين في العربي ويسار في الإنجليزي */}
      <div className="w-full flex justify-start">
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

      <Dialog onOpenChange={setIsReportModalOpen} open={isReportModalOpen}>
        <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-center gap-2.5">
          {[
            { label: t('خدمة من زميل'), icon: Users, path: '/lawyer/colleagues', count: colleaguesCount, color: 'bg-slate-900 text-white', badgeBg: 'bg-black' },
            { label: t('أين تتواجد غداً؟'), icon: MapPin, path: '/lawyer/set-location', count: 0, color: 'bg-emerald-50 text-emerald-500', badgeBg: 'bg-emerald-500' },
            { label: t('الأجندة الذكية'), icon: Calendar, path: '/lawyer/agenda', count: agendaCount, color: 'bg-blue-50 text-blue-500', badgeBg: 'bg-blue-500' },
            { label: t('الدردشة'), icon: MessageCircle, path: '/lawyer/chats', count: chatsCount, color: 'bg-indigo-50 text-indigo-500', badgeBg: 'bg-indigo-600' },
            { label: t('طلبات الطوارئ'), icon: Zap, path: '/lawyer/emergency', count: emergencyCount, color: 'bg-rose-50 text-rose-500', badgeBg: 'bg-rose-500' },
            { label: t('سجل المهمات'), icon: ClipboardList, path: '/lawyer/tasks', count: myActiveNotificationsCount, color: 'bg-amber-50 text-amber-500', badgeBg: 'bg-amber-500' }
          ].map((item, idx) => (
            <Card 
              key={idx} 
              onClick={() => !isSuspended && router.push(item.path)} 
              className={`p-2 w-36 h-[104px] rounded-2xl bg-white border-none shadow-sm flex flex-col items-center justify-center gap-1.5 ${restrictedClass} relative cursor-pointer hover:scale-105 transition-transform`}
            >
              <div className="relative">
                <div className={`${item.color} p-2 rounded-xl`}>
                  <item.icon size={21} strokeWidth={2.5} />
                </div>

                {item.count > 0 && !isSuspended && (
                  <span className={`absolute -top-3 text-[11px] px-2 py-0.5 rounded-full animate-bounce z-10 font-black border-2 border-white text-white ${item.badgeBg}`}>
                    {item.count}
                  </span>
                )}
              </div>

              <span className="font-semibold text-slate-700 text-sm text-center w-full">{item.label}</span>

              {item.path === '/lawyer/set-location' && currentUser?.tomorrowsLocation?.address && (
                <span className="text-[10px] text-emerald-600 font-black truncate w-full text-center mt-0.5">
                    {(() => {
                        const rawAddress = currentUser.tomorrowsLocation.address;
                        const parts = rawAddress.split(/[,،]/);
                        const validPart = parts.find(p => {
                            const trimmed = p.trim();
                            return trimmed && !trimmed.includes('+') && !/^\d+$/.test(trimmed);
                        });
                        return validPart ? validPart.trim() : parts[0]?.trim();
                    })()}
                </span>
              )}
            </Card>
          ))}

          {/* زرار أمين سر للمحامي */}
          <Card
            onClick={() => !isSuspended && setIsAmeenOpen(true)}
            className={`w-36 h-[104px] rounded-2xl bg-white border-none shadow-sm flex flex-col items-center justify-between overflow-hidden p-0 ${restrictedClass} relative cursor-pointer hover:scale-105 transition-transform`}
          >
            <div className="flex-1 w-full overflow-hidden bg-slate-100 flex items-center justify-center">
              <img
                src="/ameen-secret-keeper.jpg"
                alt={t('أمين سر')}
                className="w-full h-full object-cover object-[50%_4%] scale-[0.97] contrast-105"
              />
            </div>
            <span className="font-semibold text-slate-700 text-xs py-1 bg-white w-full text-center">{t('أمين سر')}</span>
          </Card>

          {/* زرار تبديل النظام يظهر للسوبر أدمن فقط عبر الـ ID */}
          {isOwner && (
            <Card 
              onClick={() => router.push('/legal-consultant/dashboard')}
              className="p-2 w-36 h-[104px] rounded-2xl bg-indigo-50 border-2 border-indigo-100 shadow-sm flex flex-col items-center justify-center gap-1.5 relative cursor-pointer hover:scale-105 hover:bg-indigo-600 hover:text-white transition-all group"
            >
              <div className="bg-white p-2 rounded-xl text-indigo-600 group-hover:rotate-180 transition-transform duration-700 shadow-sm">
                <RefreshCw size={21} strokeWidth={2.5} />
              </div>
              <span className="font-semibold text-slate-700 text-sm text-center w-full group-hover:text-white">{t('تبديل لنظام المستشار')}</span>
            </Card>
          )}

          {/* زرار الإبلاغ عن مشكلة يظهر للجميع */}
          <DialogTrigger asChild>
            <Card className="p-2 w-36 h-[104px] rounded-2xl bg-rose-50 border-none shadow-sm flex flex-col items-center justify-center gap-1.5 cursor-pointer hover:scale-105 transition-transform">
              <div className="bg-rose-100 p-2 rounded-xl text-rose-600">
                <AlertTriangle size={21} strokeWidth={2.5} />
              </div>
              <span className="font-semibold text-slate-700 text-sm text-center w-full">{t('إبلاغ عن مشكلة')}</span>
            </Card>
          </DialogTrigger>
        </div>

        {/* محتوى الـ Modal الخاص بالإبلاغ */}
        <DialogContent className="max-w-md rounded-[2.5rem] p-8 border-none shadow-2xl" dir={language === 'ar' ? 'rtl' : 'ltr'}>
          <DialogHeader>
            <DialogTitle className="text-xl font-black flex items-center gap-2">
              <AlertCircle className="text-rose-600"/> {t('إبلاغ عن مشكلة')} 
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-2">
            <Textarea 
              onChange={(e) => setReportText(e.target.value)} 
              value={reportText} 
              placeholder={t('اشرح لنا المشكلة')}
              className="rounded-2xl h-32 bg-rose-50/20 font-bold border-rose-100" 
              maxLength={1000}
            />
            <div className="flex justify-between items-center text-xs px-2 text-slate-400 font-bold">
              <span>{t('الحد الأدنى 10 أحرف')}</span>
              <span className={reportText.length > 1000 ? "text-rose-600 font-black" : ""}>
                  {reportText.length} / 1000
              </span>
            </div>
          </div>

          <Button 
            className="w-full py-7 bg-rose-600 text-white rounded-2xl font-black hover:bg-rose-700 transition-colors" 
            disabled={isSubmittingReport || reportText.trim().length < 10} 
            onClick={handleSendReport}
          >
            {t('إرسال البلاغ الآن')}
          </Button>
        </DialogContent>
      </Dialog>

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
            userType={currentUser?.userType || 'lawyer'}
            userName={currentUser?.firstName || 'محامي'}
            userId={activeUid}
          />
        </DialogContent>
      </Dialog>

    </div>
  </div>
  );
}