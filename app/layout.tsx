'use client';

console.log("Layout is Here !");
import './style.css';
import { LanguageProvider, useLanguage } from '@/components/language-switcher';
import Providers from '@/components/Providers';
import { usePathname, useRouter } from 'next/navigation';
import { useState, useEffect, useRef, useCallback } from 'react';
import { Dialog, DialogContent } from "@/components/ui/dialog";
import Script from 'next/script'; 
import { FirebaseProvider } from './firebase/provider'; 
import { firebaseApp, db, auth, messaging } from '@/lib/firebase'; 
import type { Viewport } from 'next';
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

const DEVICE_ID_STORAGE_KEY = 'lawyer_live_device_id_v1';
const LEGACY_DEVICE_ID_KEY = 'deviceId';

function ActiveDeviceGuardPrompt() {
  const { t, language } = useLanguage();
  const [pendingTransfer, setPendingTransfer] = useState<{
    requestId: string;
    requesterDeviceId: string;
    requesterSource?: string;
    requestedAt?: string;
  } | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  const getLocalDeviceId = useCallback(() => {
    if (typeof window === 'undefined') return '';
    return (
      localStorage.getItem(DEVICE_ID_STORAGE_KEY) ||
      localStorage.getItem(LEGACY_DEVICE_ID_KEY) ||
      ''
    );
  }, []);

  const syncTransferFromSnapshotData = useCallback(
    (data: Record<string, any> | undefined) => {
      const transfer = data?.pendingDeviceTransfer;
      const localDeviceId = getLocalDeviceId();

      if (
        transfer?.status === 'pending' &&
        transfer?.requestId &&
        transfer?.requesterDeviceId &&
        (!localDeviceId || transfer.requesterDeviceId !== localDeviceId)
      ) {
        setPendingTransfer({
          requestId: transfer.requestId,
          requesterDeviceId: transfer.requesterDeviceId,
          requesterSource: transfer.requesterSource,
          requestedAt: transfer.requestedAt,
        });
      } else {
        setPendingTransfer(null);
      }
    },
    [getLocalDeviceId]
  );

  useEffect(() => {
    let unsubDoc: (() => void) | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let appStateSub: { remove: () => Promise<void> } | null = null;
    let activeUid: string | null = null;

    const runImmediateCheck = async (uid: string) => {
      try {
        const snap = await getDoc(doc(db, 'users', uid));
        if (snap.exists()) {
          syncTransferFromSnapshotData(snap.data());
        }
      } catch {
        // تجاهل خطأ الشبكة المؤقت
      }
    };

    const handleResumeSync = () => {
      const uid = activeUid || auth.currentUser?.uid;
      if (uid) {
        void runImmediateCheck(uid);
      }
    };

    const unsubAuth = onAuthStateChanged(auth, (currentUser) => {
      if (unsubDoc) {
        unsubDoc();
        unsubDoc = null;
      }
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }

      activeUid = currentUser?.uid || null;

      if (!currentUser) {
        setPendingTransfer(null);
        return;
      }

      const userRef = doc(db, 'users', currentUser.uid);
      void runImmediateCheck(currentUser.uid);

      unsubDoc = onSnapshot(userRef, (snap) => {
        if (snap.exists()) {
          syncTransferFromSnapshotData(snap.data());
        }
      });

      pollTimer = setInterval(() => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        void runImmediateCheck(currentUser.uid);
      }, 3000);
    });

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleResumeSync);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleResumeSync);
    }

    App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) handleResumeSync();
    })
      .then((sub) => {
        appStateSub = sub;
      })
      .catch(() => undefined);

    return () => {
      if (unsubDoc) unsubDoc();
      if (pollTimer) clearInterval(pollTimer);
      unsubAuth();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleResumeSync);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleResumeSync);
      }
      if (appStateSub) {
        void appStateSub.remove();
      }
    };
  }, [syncTransferFromSnapshotData]);

  const handleYesItIsMe = async () => {
    const currentUser = auth.currentUser;
    if (!currentUser || !pendingTransfer || isProcessing) return;

    setIsProcessing(true);
    try {
      const nextVersion = Date.now();
      await updateDoc(doc(db, 'users', currentUser.uid), {
        activeDeviceId: pendingTransfer.requesterDeviceId,
        activeTokenVersion: nextVersion,
        pendingDeviceTransfer: {
          ...pendingTransfer,
          status: 'approved',
          approvedAt: new Date().toISOString(),
        },
      });

      setPendingTransfer(null);
      localStorage.removeItem('tokenVersion');
      localStorage.removeItem('lawyer_live_user_role');
      localStorage.removeItem('lawyer_live_last_path');
      await signOut(auth);
    } catch (err) {
      console.error('ActiveDeviceGuard approve error:', err);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleNotMe = async () => {
    const currentUser = auth.currentUser;
    if (!currentUser || !pendingTransfer || isProcessing) return;

    setIsProcessing(true);
    try {
      await updateDoc(doc(db, 'users', currentUser.uid), {
        pendingDeviceTransfer: {
          ...pendingTransfer,
          status: 'rejected',
          rejectedAt: new Date().toISOString(),
        },
      });
      setPendingTransfer(null);
    } catch (err) {
      console.error('ActiveDeviceGuard reject error:', err);
    } finally {
      setIsProcessing(false);
    }
  };

  if (!pendingTransfer) return null;

  return (
    <div
      className="fixed inset-0 z-[999] flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
      dir={language === 'ar' ? 'rtl' : 'ltr'}
    >
      <div className="bg-black text-white rounded-[2rem] shadow-2xl max-w-sm w-full p-6 space-y-4 border border-zinc-800 text-center">
        <h3 className="text-base font-black text-white">
          {t('محاولة تسجيل دخول من جهاز آخر')}
        </h3>
        <p className="text-xs font-bold text-zinc-200 leading-relaxed">
          {t('تم رصد محاولة دخول لحسابك من جهاز آخر. هل هذا أنت؟')}
        </p>
        <div className="grid grid-cols-2 gap-3 pt-2">
          <button
            type="button"
            onClick={handleYesItIsMe}
            disabled={isProcessing}
            className="h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm transition-colors disabled:opacity-60"
          >
            {t('أه أنا')}
          </button>
          <button
            type="button"
            onClick={handleNotMe}
            disabled={isProcessing}
            className="h-12 rounded-2xl bg-red-600 hover:bg-red-700 text-white font-black text-sm transition-colors disabled:opacity-60"
          >
            {t('لأ مش أنا')}
          </button>
        </div>
      </div>
    </div>
  );
}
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

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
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
  const lastSyncedTokenRef = useRef<string>('');
  const activeSessionUidRef = useRef<string | null>(null);
  const postLoginTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    setMounted(true);
  }, []);

  const syncFcmTokenToUser = useCallback(
    async (uid: string, tokenValue: string, platform: 'capacitor' | 'android_bridge' | 'web', force = false) => {
      if (!uid || !tokenValue || typeof window === 'undefined') return;
      const cacheKey = `${uid}:${platform}:${tokenValue}`;
      if (!force && lastSyncedTokenRef.current === cacheKey) return;

      try {
        localStorage.setItem('pending_fcm_token', tokenValue);
        localStorage.setItem('pending_fcm_platform', platform);
        await setDoc(
          doc(db, 'users', uid),
          {
            fcmToken: tokenValue,
            fcmPlatform: platform,
            lastTokenUpdate: new Date(),
          },
          { merge: true }
        );
        lastSyncedTokenRef.current = cacheKey;
        console.log(`[FCM] Synced (${platform}) for ${uid}:`, tokenValue.slice(0, 14) + '...');
      } catch (error) {
        console.error(`[FCM] Error syncing (${platform}) to Firestore:`, error);
      }
    },
    []
  );

  const runTokenAcquisitionPass = useCallback(
    async (uid: string) => {
      if (!uid || typeof window === 'undefined') return;
      const isAuthPath = ['/signup', '/login', '/forgot-password', '/signup/pending-activation'].includes(pathnameRef.current);
      if (isAuthPath) return;

      const isNative = Capacitor.isNativePlatform() || Boolean((window as any).AndroidBridge);

      if (isNative) {
        let pendingToken = localStorage.getItem('pending_fcm_token');
        let pendingPlatform: 'capacitor' | 'android_bridge' =
          (localStorage.getItem('pending_fcm_platform') as 'capacitor' | 'android_bridge' | null) ||
          (Capacitor.isNativePlatform() ? 'capacitor' : 'android_bridge');

        if (!pendingToken) {
          try {
            const bridgeToken = (window as any).AndroidBridge?.getFcmToken?.();
            if (bridgeToken && typeof bridgeToken === 'string' && bridgeToken.length > 15) {
              pendingToken = bridgeToken;
              pendingPlatform = 'android_bridge';
              localStorage.setItem('pending_fcm_token', bridgeToken);
              localStorage.setItem('pending_fcm_platform', 'android_bridge');
            }
          } catch (bridgeErr) {
            console.warn('[FCM] AndroidBridge getFcmToken warning:', bridgeErr);
          }
        }

        if (pendingToken) {
          await syncFcmTokenToUser(uid, pendingToken, pendingPlatform, true);
        }

        if (Capacitor.isNativePlatform()) {
          const permStatus = await PushNotifications.checkPermissions().catch(() => null);
          if (permStatus?.receive === 'granted') {
            await PushNotifications.register().catch(() => undefined);
          }
        }
        return;
      }

      if ('serviceWorker' in navigator) {
        try {
          if (Notification.permission === 'default') {
            await Notification.requestPermission();
          }
          if (Notification.permission !== 'granted' || !messaging) return;

          const reg = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
          if (!reg.active) {
            const candidate = reg.installing || reg.waiting;
            if (candidate) {
              await new Promise<void>((resolve) => {
                const onStateChange = () => {
                  if (candidate.state === 'activated' || candidate.state === 'redundant') {
                    candidate.removeEventListener('statechange', onStateChange);
                    resolve();
                  }
                };
                candidate.addEventListener('statechange', onStateChange);
                setTimeout(resolve, 2500);
              });
            }
          }

          const webToken = await getToken(messaging, {
            vapidKey: process.env.NEXT_PUBLIC_VAPID_KEY,
            serviceWorkerRegistration: reg,
          });

          if (webToken) {
            await syncFcmTokenToUser(uid, webToken, 'web', true);
          }
        } catch (webTokenError) {
          console.error('[FCM] Error generating Web FCM Token:', webTokenError);
        }
      }
    },
    [syncFcmTokenToUser]
  );

  const schedulePostLoginTokenSync = useCallback(
    (uid: string) => {
      postLoginTimersRef.current.forEach((t) => clearTimeout(t));
      postLoginTimersRef.current = [];

      void runTokenAcquisitionPass(uid);
      [600, 1800, 3500].forEach((delay) => {
        const timer = setTimeout(() => {
          if (auth.currentUser?.uid === uid) {
            void runTokenAcquisitionPass(uid);
          }
        }, delay);
        postLoginTimersRef.current.push(timer);
      });
    },
    [runTokenAcquisitionPass]
  );

  useEffect(() => {
    return () => {
      postLoginTimersRef.current.forEach((t) => clearTimeout(t));
      postLoginTimersRef.current = [];
    };
  }, []);

  // --- إضافة كلاس خاص بـ iOS فقط لتنسيق Safe Area دون المساس بالويب أو الأندرويد ---
  useEffect(() => {
    if (!mounted || typeof document === 'undefined') return;
    const isIosPlatform = Capacitor.getPlatform() === 'ios' || (Capacitor.isNativePlatform() && /iPhone|iPad|iPod/i.test(navigator.userAgent));
    if (isIosPlatform) {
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

    const hasCapacitorNative = Capacitor.isNativePlatform();
    const hasAndroidBridge = Boolean((window as any).AndroidBridge);
    if (!hasCapacitorNative && !hasAndroidBridge) return;

    let registrationListener: any;
    let errorListener: any;
    let retryTimer: any;
    let isDisposed = false;

    const readBridgeToken = () => {
      try {
        const bridgeToken = (window as any).AndroidBridge?.getFcmToken?.();
        if (bridgeToken && typeof bridgeToken === 'string' && bridgeToken.length > 15) {
          return bridgeToken;
        }
      } catch (bridgeErr) {
        console.warn('[FCM] AndroidBridge getFcmToken warning:', bridgeErr);
      }
      return '';
    };

    const persistNativeToken = async (tokenValue: string, platform: 'capacitor' | 'android_bridge') => {
      if (!tokenValue || isDisposed) return;
      localStorage.setItem('pending_fcm_token', tokenValue);
      localStorage.setItem('pending_fcm_platform', platform);

      const currentUser = auth.currentUser;
      if (currentUser) {
        await syncFcmTokenToUser(currentUser.uid, tokenValue, platform, true);
      }
    };

    const setupPush = async () => {
      try {
        let receivedCapacitorToken = false;

        if (hasCapacitorNative) {
          registrationListener = await PushNotifications.addListener('registration', async (token) => {
            if (token?.value) {
              receivedCapacitorToken = true;
              await persistNativeToken(token.value, 'capacitor');
            }
          });

          errorListener = await PushNotifications.addListener('registrationError', (error) => {
            console.error('[FCM] Push registration error:', JSON.stringify(error));
          });

          let permStatus = await PushNotifications.checkPermissions();
          if (permStatus.receive === 'prompt' || permStatus.receive === 'prompt-with-rationale') {
            permStatus = await PushNotifications.requestPermissions();
          }

          if (permStatus.receive === 'granted') {
            await PushNotifications.register();
          }
        }

        const checkFallbackBridge = async () => {
          if (isDisposed || receivedCapacitorToken) return;
          const bridgeToken = readBridgeToken();
          if (bridgeToken) {
            await persistNativeToken(bridgeToken, 'android_bridge');
          }
        };

        await checkFallbackBridge();
        retryTimer = setInterval(async () => {
          if (isDisposed) return;
          if (hasCapacitorNative && !receivedCapacitorToken) {
            const permStatus = await PushNotifications.checkPermissions().catch(() => null);
            if (permStatus?.receive === 'granted') {
              await PushNotifications.register().catch(() => undefined);
            }
          }
          await checkFallbackBridge();
        }, 4000);
      } catch (e) {
        console.error('[FCM] Error setting up push notifications:', e);
      }
    };

    void setupPush();

    return () => {
      isDisposed = true;
      if (registrationListener) registrationListener.remove();
      if (errorListener) errorListener.remove();
      if (retryTimer) clearInterval(retryTimer);
    };
  }, [mounted, syncFcmTokenToUser]);

  // --- 2. إدارة حالة التطبيق وزر الرجوع وحفظ آخر مسار ---
  useEffect(() => {
    if (!mounted) return;

    if (pathname && !['/login', '/signup', '/forgot-password'].includes(pathname)) {
      localStorage.setItem('lawyer_live_last_path', pathname);
    }

    const handleAppStateChange = async (state: { isActive: boolean }) => {
      if (!state.isActive || !auth.currentUser) return;
      await runTokenAcquisitionPass(auth.currentUser.uid);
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
  }, [mounted, pathname, router, runTokenAcquisitionPass]);

  // --- إعادة مزامنة التوكن فوراً عند الانتقال من شاشة الدخول إلى الداشبورد بدون الحاجة لريفريش ---
  useEffect(() => {
    if (!mounted) return;
    const isAuthPath = ['/signup', '/login', '/forgot-password', '/signup/pending-activation'].includes(pathname);
    const uid = auth.currentUser?.uid || activeSessionUidRef.current;
    if (uid && !isAuthPath) {
      schedulePostLoginTokenSync(uid);
    }
  }, [mounted, pathname, schedulePostLoginTokenSync]);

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

      if (!user) {
        activeSessionUidRef.current = null;
        lastSyncedTokenRef.current = '';
      } else {
        activeSessionUidRef.current = user.uid;
      }

      if (user && !isAuthPath) {
        try {
          schedulePostLoginTokenSync(user.uid);

          const onVisibility = () => {
            if (document.visibilityState === 'visible' && auth.currentUser?.uid === user.uid) {
              void runTokenAcquisitionPass(user.uid);
            }
          };
          document.addEventListener('visibilitychange', onVisibility);

          const innerStatusUnsub = onSnapshot(doc(db, 'users', user.uid), (docSnap) => {
            if (docSnap.exists()) {
              const status = docSnap.data().accountStatus;
              if (status === 'blocked') {
                signOut(auth).then(() => router.replace('/login'));
              }
            }
          }, (err) => {
            console.warn("User status watch warning:", err.message);
          });

          unsubscribeStatus = () => {
            document.removeEventListener('visibilitychange', onVisibility);
            innerStatusUnsub();
          };

          const userDocRef = doc(db, 'users', user.uid);
          const userDocSnap = await getDoc(userDocRef);
          const userData = userDocSnap.exists() ? userDocSnap.data() : null;

          const possibleTargets = [user.uid];
          if (userData?.userType === 'lawyer') possibleTargets.push('all_lawyers');
          if (user.email === 'mostafanagi1987@gmail.com') possibleTargets.push('mostafanagi1987@gmail.com');
          const safeTargets =
            Array.isArray(possibleTargets) && possibleTargets.length > 0
              ? possibleTargets.slice(0, 30)
              : ['__none__'];
          const fiveMinutesAgo = Timestamp.fromMillis(Date.now() - 5 * 60 * 1000);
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

                if (notifData.type === 'new_offer_from_colleague') {
                  return;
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
    }, (authError) => {
      console.warn("Auth state listener warning:", authError?.message || authError);
    });

    return () => {
      if (unsubscribeMessages) unsubscribeMessages();
      if (unsubscribeStatus) unsubscribeStatus();
      if (unsubscribeNotifications) unsubscribeNotifications();
      authUnsubscribe();
    };
  }, [mounted, toast, router, schedulePostLoginTokenSync, runTokenAcquisitionPass]);

  const isAuthPage = ['/signup', '/login', '/forgot-password', '/signup/pending-activation'].includes(pathname);

  return (
    <html lang="ar" dir="rtl">
      <head>
      <title>محامي لايڤ AI | LawyerLiveAI — Find Nearby lawyer اعثر على محامي قريب من موقعك - جميع الخدمات القانونية</title>
<meta
  name="description"
  content="منصة محامي لايڤ AI (LawyerLiveAI) أول منصة ذكية تربط المحامين ببعضهم البعض وبالعملاء حسب الموقع الجغرافي في مصر. احصل على استشارات قانونية من محامي قريب منك، وتنسيق مهام الزملاء حسب الموقع الجغرافي."
/>
<meta
  name="keywords"
  content="محامي لايڤ AI,محامي لايف, محامي بالذكاء الاصطناعي, استشارات قانونية, استشارة قانونية أونلاين, محامي أونلاين, محامي في مصر, صياغة عقود, منصة قانونية, شبكة محامين, خدمات قانونية, تطبيق محامي قريب منك,استشارة, جلسة,جلسه, تحقيق, نيابة, قضية, قضيه, تأسيس شركات, تأسيس شركة, LawyerLiveAI, Lawyer Live AI, AI lawyer, ai for lawyers online, lawyers ai, legal ai online, law ai, legal services nearby, online nearby lawyer, contract drafting AI, Darsholio Tech"
/>
<meta name="robots" content="index, follow" />
<link rel="canonical" href="https://lawyerliveai.com/" />
<meta property="og:type" content="website" />
<meta property="og:locale" content="ar_EG" />
<meta property="og:site_name" content="LawyerLiveAI | محامي لايڤ AI" />
<meta property="og:title" content="محامي لايڤ AI | LawyerLiveAI — محامي حسب الموقع الجغرافي بالذكاء الاصطناعي وخدمات قانونية" />
<meta
  property="og:description"
  content="أول منصة ذكية تربط المحامين ببعضهم البعض وبالعملاء حسب الموقع الجغرافي، استشارات قانونية وقضايا وعقود وتأسيس شركات وجميع الخدمات القانونية، محامي بالذكاء الاصطناعي، وتنسيق مهام المحامين في مكان واحد."
/>
<meta property="og:url" content="https://lawyerliveai.com/" />
        <Script
          src={`https://maps.googleapis.com/maps/api/js?key=${process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY}&libraries=places&language=ar&region=EG&loading=async`}
          strategy="afterInteractive"
        />
      </head>
      <body className="min-h-screen bg-background font-sans antialiased text-right">
        {!mounted ? (
          <div className="min-h-screen bg-background" />
        ) : (
          <Providers>
            <LanguageProvider>
              <BackgroundLocationProvider>
                <ForceUpdateGate>
                  <div className="flex flex-col min-h-screen">
                    {!isAuthPage && (
                      <div className="fixed top-0 left-0 right-0 w-full z-50 bg-background">
                        <Header />
                      </div>
                    )}
                    <main
                      style={
                        !isAuthPage
                          ? { paddingTop: 'var(--header-height, 64px)' }
                          : undefined
                      }
                      className="flex-grow"
                    >
                      {children}
                    </main>
                    <Toaster />
                  </div>
                  <GlobalListener />
                  <ActiveDeviceGuardPrompt />
                  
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
                                localStorage.removeItem('pending_fcm_token');
                                localStorage.removeItem('pending_fcm_platform');
                              }
                              activeSessionUidRef.current = null;
                              lastSyncedTokenRef.current = '';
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
        )}
      </body>
    </html>
  );
}