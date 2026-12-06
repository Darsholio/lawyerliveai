'use client';

console.log("Layout is Here !");
import './style.css';
import { LanguageProvider } from '@/components/language-switcher';
import Providers from '@/components/Providers';
import { usePathname, useRouter } from 'next/navigation';
import { useState, useEffect, useRef } from 'react';
import { Dialog, DialogContent } from "@/components/ui/dialog";
import Script from 'next/script'; 
import { FirebaseProvider } from './firebase/provider'; 
import { firebaseApp, db, auth, messaging } from '@/lib/firebase'; 
import { Header } from '@/components/landing/header';
import { 
  collection, query, where, onSnapshot, orderBy, 
  limit, Unsubscribe, doc, getDoc, getDocs, collectionGroup, setDoc, updateDoc, deleteField , Timestamp 
} from 'firebase/firestore'; 
import { onAuthStateChanged, signOut } from 'firebase/auth'; 
import { getToken } from 'firebase/messaging'; 
import { useToast } from '@/app/hooks/use-toast';
import { ToastAction } from "@/components/ui/toast";
import { Toaster } from "@/components/ui/toaster";
import GlobalListener from '@/components/GlobalListener';
import ForceUpdateGate from '@/components/ForceUpdateGate';
import { useSuperAdminRouteTracker } from '@/Lawyer_live_ai_sync/useSuperAdminRouteTracker';
import { AppProgressBar as ProgressBar } from 'next-nprogress-bar'; 
import { App } from '@capacitor/app';
import { PushNotifications } from '@capacitor/push-notifications';
import { Capacitor } from '@capacitor/core';
import { BackgroundLocationProvider } from '@/app/background-location/location-disclosure';

const calculateDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
    const R = 6371; 
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = 
        Math.sin(dLat/2) * Math.sin(dLat/2) +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
};

const tLocal = (arText: string, enText: string) => {
  if (typeof window === 'undefined') return arText;
  const currentLang = localStorage.getItem('language') || 'ar';
  return currentLang === 'en' ? enText : arText;
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { toast } = useToast();
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  const [isLogoutDialogOpen, setIsLogoutDialogOpen] = useState(false);
  useSuperAdminRouteTracker(true);
  const isInitialLoad = useRef(true);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    setMounted(true);
  }, []);

  // --- إضافة كلاس خاص بـ iOS فقط لتنسيق Safe Area دون المساس بالويب أو الأندرويد ---
  useEffect(() => {
    if (!mounted || typeof document === 'undefined') return;
    const isIosNative = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios';
    if (isIosNative) {
      document.documentElement.classList.add('ios-native-ui');
    } else {
      document.documentElement.classList.remove('ios-native-ui');
    }
    return () => {
      document.documentElement.classList.remove('ios-native-ui');
    };
  }, [mounted]);

  // --- 1. تفعيل وطلب صلاحيات الإشعارات وتخزين الـ FCM Token في Capacitor + Native Bridge ---
  useEffect(() => {
    if (!mounted) return;

    const isNative = Capacitor.isNativePlatform() || Boolean((window as any).AndroidBridge);
    if (!isNative) return;

    let registrationListener: any;
    let errorListener: any;
    let fallbackTimer: any;

    const persistNativeToken = async (tokenValue: string) => {
      if (!tokenValue) return;
      localStorage.setItem('pending_fcm_token', tokenValue);

      const currentUser = auth.currentUser;
      if (currentUser) {
        try {
          const userDocRef = doc(db, 'users', currentUser.uid);
          await setDoc(userDocRef, {
            fcmToken: tokenValue,
            lastTokenUpdate: new Date()
          }, { merge: true });
        } catch (error) {
          console.error('Error saving FCM token to Firestore:', error);
        }
      }
    };

    const setupPush = async () => {
      try {
        // تركيب المستمعات أولاً قبل طلب التسجيل لمنع ضياع التوكن
        if (Capacitor.isNativePlatform()) {
          registrationListener = await PushNotifications.addListener('registration', async (token) => {
            if (token?.value) {
              await persistNativeToken(token.value);
            }
          });

          errorListener = await PushNotifications.addListener('registrationError', (error) => {
            console.error('Error on push registration: ', JSON.stringify(error));
          });

          let permStatus = await PushNotifications.checkPermissions();
          if (permStatus.receive === 'prompt' || permStatus.receive === 'prompt-with-rationale') {
            permStatus = await PushNotifications.requestPermissions();
          }

          if (permStatus.receive === 'granted') {
            await PushNotifications.register();
          }
        }

        // سحب التوكن مباشرة من الجسر الأصلي في MainActivity كضمان إضافي
        const checkBridgeToken = async () => {
          try {
            const bridgeToken = (window as any).AndroidBridge?.getFcmToken?.();
            if (bridgeToken && typeof bridgeToken === 'string' && bridgeToken.length > 20) {
              await persistNativeToken(bridgeToken);
            }
          } catch (bridgeErr) {
            console.warn('AndroidBridge getFcmToken warning:', bridgeErr);
          }
        };

        await checkBridgeToken();
        fallbackTimer = setTimeout(checkBridgeToken, 2500);
      } catch (e) {
        console.error('Error setting up push notifications:', e);
      }
    };

    setupPush();

    return () => {
      if (registrationListener) registrationListener.remove();
      if (errorListener) errorListener.remove();
      if (fallbackTimer) clearTimeout(fallbackTimer);
    };
  }, [mounted]);

  // --- 2. إدارة حالة التطبيق وزر الرجوع وحفظ آخر مسار ---
  useEffect(() => {
    if (!mounted) return;

    if (pathname && !['/login', '/signup', '/forgot-password'].includes(pathname)) {
      localStorage.setItem('lawyer_live_last_path', pathname);
    }

    const handleAppStateChange = async (_state: { isActive: boolean }) => {
      // ترك الحالة الحالية كما هي عند الرجوع من الخلفية لتجنب إعادة التوجيه أو إعادة التهيئة المفاجئة
    };

    const appStateListenerPromise = App.addListener('appStateChange', handleAppStateChange);
    
    const handleCapacitorBackButton = async () => {
      const currentPath = pathnameRef.current;
      const isDashboardPage = [
        '/lawyer/dashboard',
        '/client/dashboard',
        '/admin/dashboard'
      ].includes(currentPath);

      const isAuthScreen = [
        '/login',
        '/signup',
        '/forgot-password',
        '/signup/pending-activation'
      ].includes(currentPath);

      if (isDashboardPage) {
        setIsLogoutDialogOpen(true);
      } else if (isAuthScreen) {
        App.exitApp();
      } else if (window.history.length > 1) {
        router.back();
      } else {
        App.exitApp();
      }
    };

    const backButtonListenerPromise = App.addListener('backButton', handleCapacitorBackButton);

    return () => {
      appStateListenerPromise.then(listener => listener.remove());
      backButtonListenerPromise.then(listener => listener.remove());
    };
  }, [mounted, pathname, router]);

  // --- 3. إدارة الجلسة والـ FCM ومستمع الشات والإشعارات الفورية بدون أصوات مزعجة ---
  useEffect(() => {
    if (!mounted) return;
    let unsubscribeMessages: Unsubscribe | null = null;
    let unsubscribeStatus: Unsubscribe | null = null;
    let unsubscribeNotifications: Unsubscribe | null = null;

    const authUnsubscribe = onAuthStateChanged(auth, async (user) => {
      if (unsubscribeMessages) unsubscribeMessages();
      if (unsubscribeStatus) unsubscribeStatus();
      if (unsubscribeNotifications) unsubscribeNotifications();

      const isAuthPath = ['/signup', '/login', '/forgot-password', '/signup/pending-activation'].includes(pathnameRef.current);

      if (user && !isAuthPath) {
        try {
          const isNative = Capacitor.isNativePlatform() || Boolean((window as any).AndroidBridge);
          if (isNative) {
            let pendingToken = localStorage.getItem('pending_fcm_token');
            if (!pendingToken) {
              const bridgeToken = (window as any).AndroidBridge?.getFcmToken?.();
              if (bridgeToken && typeof bridgeToken === 'string' && bridgeToken.length > 20) {
                pendingToken = bridgeToken;
                localStorage.setItem('pending_fcm_token', bridgeToken);
              }
            }

            if (pendingToken) {
              await setDoc(doc(db, 'users', user.uid), {
                fcmToken: pendingToken,
                lastTokenUpdate: new Date()
              }, { merge: true });
            } else if (Capacitor.isNativePlatform()) {
              const permStatus = await PushNotifications.checkPermissions();
              if (permStatus.receive === 'granted') {
                await PushNotifications.register();
              }
            }
          }

          if (!isNative && typeof window !== 'undefined' && 'serviceWorker' in navigator) {
            try {
              const permission = await Notification.requestPermission();
              if (permission === 'granted' && messaging) {
                const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
                const webToken = await getToken(messaging, {
                  vapidKey: process.env.NEXT_PUBLIC_VAPID_KEY,
                  serviceWorkerRegistration: registration
                });
      
                if (webToken) {
                  await setDoc(doc(db, 'users', user.uid), {
                    fcmToken: webToken,
                    lastTokenUpdate: new Date()
                  }, { merge: true });
                }
              }
            } catch (webTokenError) {
              console.error('Error generating Web FCM Token:', webTokenError);
            }
          }

          // مراقبة حالة الحظر بأمان
          unsubscribeStatus = onSnapshot(doc(db, 'users', user.uid), (docSnap) => {
            if (docSnap.exists()) {
              const status = docSnap.data().accountStatus;
              if (status === 'blocked') {
                signOut(auth).then(() => router.replace('/login'));
              }
            }
          }, (err) => {
            console.warn("User status watch warning:", err.message);
          });

          const userDocRef = doc(db, 'users', user.uid);
          const userDocSnap = await getDoc(userDocRef);
          const userData = userDocSnap.exists() ? userDocSnap.data() : null;

          const possibleTargets = [user.uid];
          if (userData?.userType === 'lawyer') possibleTargets.push('all_lawyers');
          if (user.email === 'mostafanagi1987@gmail.com') possibleTargets.push('mostafanagi1987@gmail.com');
          // تأكد أن possibleTargets مصفوفة غير فارغة (بحد أقصى 30 عنصر)
          const safeTargets =
            Array.isArray(possibleTargets) && possibleTargets.length > 0
              ? possibleTargets.slice(0, 30)
              : ['__none__'];
          const fiveMinutesAgo = Timestamp.fromMillis(Date.now() - 5 * 60 * 1000);
          // مستمع الإشعارات الفورية (يسحب البيانات الواقعية من جدول notifications مثل title و message)
          const q = query(
            collection(db, 'notifications'),
            where('targetUserId', 'in', safeTargets),
            where('createdAt', '>', fiveMinutesAgo),
            orderBy('createdAt', 'desc'),
            limit(10)
          );
          
          unsubscribeNotifications = onSnapshot(q, (snapshot) => {
            const currentUserId = auth.currentUser?.uid;
            if (!currentUserId) return; 

            if (isInitialLoad.current) { isInitialLoad.current = false; return; }
            
            snapshot.docChanges().forEach((change) => {
              if (change.type === "added") {
                const notifData = change.doc.data();
                if (notifData.type === 'message') return;

                // 🛑 القاضية هنا: تجاهل تام لأي إشعار يخص عروض الزملاء (new_offer_from_colleague) من الـ Layout العام نهائياً
                if (notifData.type === 'new_offer_from_colleague') {
                  return; // خروج صامت فوري وعدم إظهار التوست ده هنا أبداً
                }

                const notifTitle = notifData.title || notifData.type || "تنبيه جديد";
                const notifBody = notifData.message || notifData.body || "لديك تفاصيل جديدة في المنصة";

                if (notifData.targetUserId === 'all_lawyers') {
                  if (userData?.userType === 'lawyer' && userData?.tomorrowsLocation) {
                    const dist = calculateDistance(userData.tomorrowsLocation.lat, userData.tomorrowsLocation.lng, notifData.locationCoords?.lat, notifData.locationCoords?.lng);
                    if (dist <= 10) {
                      toast({
                        title: "تنبيه جديد",
                        description: notifBody,
                      });
                    }
                  }
                } else {
                  toast({ title: notifTitle, description: notifBody });
                }
              }
            });
          });

          // مستمع الشات والرسائل بدون أصوات مزعجة
          const msgQuery = query(
            collectionGroup(db, 'Talk'),
            where('isRead', '==', false),
            orderBy('createdAt', 'desc'),
            limit(5)
          );

          unsubscribeMessages = onSnapshot(msgQuery, (snapshot) => {
            snapshot.docChanges().forEach((change) => {
              if (change.type === "added") {
                const msg = change.doc.data();
                if (msg.senderId !== user.uid) {
                  toast({
                    title: `رسالة جديدة من ${msg.senderName || 'موكل'}`,
                    description: msg.text,
                  });
                }
              }
            });
          }, (error) => {
            if (!error.message.includes('Missing or insufficient permissions')) {
              console.warn("Talk listener error:", error.message);
            }
          });

        } catch (error) {
          console.error("Error in System Setup:", error);
        }
      }
    });

    return () => {
      if (unsubscribeMessages) unsubscribeMessages();
      if (unsubscribeStatus) unsubscribeStatus();
      if (unsubscribeNotifications) unsubscribeNotifications();
      authUnsubscribe();
    };
  }, [mounted, toast, router]);

  if (!mounted) return <html lang="ar" dir="rtl"><body className="bg-background"></body></html>;

  const isAuthPage = ['/signup', '/login', '/forgot-password', '/signup/pending-activation'].includes(pathname);

  return (
    <html lang="ar" dir="rtl">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
        <Script
          src={`https://maps.googleapis.com/maps/api/js?key=${process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY}&libraries=places&language=ar&region=EG&loading=async`}
          strategy="afterInteractive"
        />
      </head>
      <body className="min-h-screen bg-background font-sans antialiased text-right" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <Providers>
          <LanguageProvider>
            <BackgroundLocationProvider>
              <ForceUpdateGate>
                <div className="flex flex-col min-h-screen">
                  {!isAuthPage && (
                    <div className="fixed top-0 w-full z-50 bg-background/95 backdrop-blur-sm">
                      <Header />
                    </div>
                  )}
                  <main className="flex-grow pt-20">{children}</main>
                  <Toaster />
                </div>
                <GlobalListener />
                
                {/* Dialog مخصص لتأكيد تسجيل الخروج */}
                <Dialog open={isLogoutDialogOpen} onOpenChange={setIsLogoutDialogOpen}>
                  <DialogContent className="max-w-sm rounded-[2rem] p-6 border-none shadow-2xl text-right bg-white" dir="rtl">
                    <div className="space-y-3">
                      <h3 className="text-lg font-black text-slate-800">
                        {tLocal('تأكيد تسجيل الخروج', 'Confirm Logout')}
                      </h3>
                      <p className="text-sm font-semibold text-slate-500">
                        {tLocal('هل تريد تسجيل الخروج؟', 'Are you sure you want to log out?')}
                      </p>
                      <div className="flex gap-2 pt-3">
                        <button
                          type="button"
                          onClick={() => setIsLogoutDialogOpen(false)}
                          className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition-colors text-xs"
                        >
                          {tLocal('إلغاء', 'Cancel')}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            setIsLogoutDialogOpen(false);
                            if (auth.currentUser) {
                              try {
                                await updateDoc(doc(db, 'users', auth.currentUser.uid), { 
                                  activeDeviceId: deleteField(),
                                  fcmToken: deleteField() 
                                });
                              } catch (err) {
                                console.warn("Logout cleanup warning:", err);
                              }
                            }
                            if (typeof window !== 'undefined') {
                              localStorage.removeItem('lawyer_live_user_role');
                              localStorage.removeItem('lawyer_live_last_path');
                            }
                            await signOut(auth);
                            router.replace('/');
                          }}
                          className="flex-1 py-3 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl transition-colors text-xs"
                        >
                          {tLocal('تأكيد', 'Confirm')}
                        </button>
                      </div>
                    </div>
                  </DialogContent>
                </Dialog>
              </ForceUpdateGate>
            </BackgroundLocationProvider>
          </LanguageProvider>
        </Providers>
      </body>
    </html>
  );
}