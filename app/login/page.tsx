'use client';

import React, { useState, Suspense, useEffect, useCallback, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { auth, db } from '@/lib/firebase';
import {
  signInWithEmailAndPassword,
  signOut,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  query,
  where,
  getDocs,
  limit,
  doc,
  getDoc,
  updateDoc,
  addDoc,
  serverTimestamp,
  onSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { useLanguage } from '@/components/language-switcher';

const ROLE_CACHE_KEY = 'lawyer_live_user_role';
const LAST_PATH_CACHE_KEY = 'lawyer_live_last_path';
const DEVICE_ID_STORAGE_KEY = 'lawyer_live_device_id_v1';
const LEGACY_DEVICE_ID_KEY = 'deviceId';
const LOGIN_LOGO_IMAGE = '/Attorney-Developer-logo-black&white.png';

const clearSessionCacheKeys = () => {
  if (typeof window === 'undefined') return;
  localStorage.removeItem('tokenVersion');
  localStorage.removeItem(ROLE_CACHE_KEY);
  localStorage.removeItem(LAST_PATH_CACHE_KEY);
};

function isIosLoginDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    Capacitor?: { getPlatform?: () => string };
  };
  if (win.Capacitor?.getPlatform?.() === 'ios') return true;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /iPhone|iPad|iPod/i.test(ua);
}

function isAndroidLoginDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  };
  const platform = win.Capacitor?.getPlatform?.();
  if (platform === 'android') return true;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /Android/i.test(ua) || (Boolean(win.Capacitor?.isNativePlatform?.()) && platform !== 'ios');
}

function readCookieDeviceId(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${DEVICE_ID_STORAGE_KEY}=([^;]*)`));
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

function writeCookieDeviceId(id: string): void {
  if (typeof document === 'undefined') return;
  document.cookie = `${DEVICE_ID_STORAGE_KEY}=${encodeURIComponent(id)}; max-age=315360000; path=/; SameSite=Lax`;
}

async function resolvePersistentDeviceId(): Promise<string> {
  if (typeof window === 'undefined') return 'server-device';

  const win = window as unknown as {
    Capacitor?: {
      Plugins?: {
        Device?: { getId?: () => Promise<{ identifier?: string }> };
        Preferences?: {
          get?: (opts: { key: string }) => Promise<{ value?: string | null }>;
          set?: (opts: { key: string; value: string }) => Promise<void>;
        };
      };
    };
  };

  const localStored =
    localStorage.getItem(DEVICE_ID_STORAGE_KEY) || localStorage.getItem(LEGACY_DEVICE_ID_KEY);
  if (localStored) {
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, localStored);
    localStorage.setItem(LEGACY_DEVICE_ID_KEY, localStored);
    writeCookieDeviceId(localStored);
    return localStored;
  }

  try {
    const prefVal = await win.Capacitor?.Plugins?.Preferences?.get?.({ key: DEVICE_ID_STORAGE_KEY });
    if (prefVal?.value) {
      localStorage.setItem(DEVICE_ID_STORAGE_KEY, prefVal.value);
      localStorage.setItem(LEGACY_DEVICE_ID_KEY, prefVal.value);
      writeCookieDeviceId(prefVal.value);
      return prefVal.value;
    }
  } catch {
    // تجاهل في حال عدم توفر Preferences
  }

  try {
    const nativeIdRes = await win.Capacitor?.Plugins?.Device?.getId?.();
    if (nativeIdRes?.identifier) {
      const normalizedNativeId = `native_${nativeIdRes.identifier}`;
      localStorage.setItem(DEVICE_ID_STORAGE_KEY, normalizedNativeId);
      localStorage.setItem(LEGACY_DEVICE_ID_KEY, normalizedNativeId);
      writeCookieDeviceId(normalizedNativeId);
      await win.Capacitor?.Plugins?.Preferences?.set?.({
        key: DEVICE_ID_STORAGE_KEY,
        value: normalizedNativeId,
      }).catch(() => undefined);
      return normalizedNativeId;
    }
  } catch {
    // تجاهل في حال عدم توفر Device plugin
  }

  const cookieId = readCookieDeviceId();
  if (cookieId) {
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, cookieId);
    localStorage.setItem(LEGACY_DEVICE_ID_KEY, cookieId);
    return cookieId;
  }

  const generatedId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `dev_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

  localStorage.setItem(DEVICE_ID_STORAGE_KEY, generatedId);
  localStorage.setItem(LEGACY_DEVICE_ID_KEY, generatedId);
  writeCookieDeviceId(generatedId);
  await win.Capacitor?.Plugins?.Preferences?.set?.({
    key: DEVICE_ID_STORAGE_KEY,
    value: generatedId,
  }).catch(() => undefined);

  return generatedId;
}

function getRequesterEnvironmentSummary(): string {
  if (typeof window === 'undefined') return 'Unknown';
  const win = window as unknown as {
    Capacitor?: { getPlatform?: () => string; isNativePlatform?: () => boolean };
  };
  const platform = win.Capacitor?.getPlatform?.();
  if (platform === 'android') return 'تطبيق أندرويد';
  if (platform === 'ios') return 'تطبيق آيفون (iOS)';
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (/Android/i.test(ua)) return 'متصفح أندرويد';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'متصفح آيفون (iOS)';
  return 'متصفح ويب';
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlRole = searchParams.get('role') || 'client';
  const { t, language } = useLanguage();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [isConflict, setIsConflict] = useState(false);
  const [isWaitingForApproval, setIsWaitingForApproval] = useState(false);
  const [isUnauthorizedAttempt, setIsUnauthorizedAttempt] = useState(false);
  const [pendingTransferUid, setPendingTransferUid] = useState('');
  const [pendingTransferRole, setPendingTransferRole] = useState('');
  const [isIosDevice, setIsIosDevice] = useState(false);
  const [isAndroidDevice, setIsAndroidDevice] = useState(false);

  const transferWatchUnsubRef = useRef<Unsubscribe | null>(null);
  const authedUserRef = useRef<FirebaseUser | null>(null);

  useEffect(() => {
    setIsIosDevice(isIosLoginDevice());
    setIsAndroidDevice(isAndroidLoginDevice());
  }, []);

  useEffect(() => {
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;

    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';

    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (transferWatchUnsubRef.current) {
        transferWatchUnsubRef.current();
        transferWatchUnsubRef.current = null;
      }
    };
  }, []);

  // حالات خطوة التحقق عبر الرابط السحري المجاني من فايربيز
  const [step, setStep] = useState<'login' | 'verify_method' | 'email_sent'>('login');
  const [userEmailForOtp, setUserEmailForOtp] = useState('');

  const redirectUser = useCallback(
    (role: string) => {
      if (typeof window !== 'undefined' && role) {
        localStorage.setItem(ROLE_CACHE_KEY, role);
      }
      switch (role) {
        case 'admin':
          router.replace('/admin/dashboard');
          break;
        case 'legal_consultant':
          router.replace('/legal-consultant/dashboard');
          break;
        case 'lawyer':
          router.replace('/lawyer/dashboard');
          break;
        case 'client':
          router.replace('/client/dashboard');
          break;
        default:
          router.replace('/');
      }
    },
    [router]
  );

  const completeSessionOnCurrentDevice = useCallback(
    async (uid: string, roleToGo: string) => {
      const currentDeviceId = await resolvePersistentDeviceId();
      const newVersion = Date.now();
      const userRef = doc(db, 'users', uid);

      await updateDoc(userRef, {
        activeDeviceId: currentDeviceId,
        activeTokenVersion: newVersion,
        pendingDeviceTransfer: null,
      });

      localStorage.setItem('tokenVersion', newVersion.toString());
      localStorage.setItem('deviceId', currentDeviceId);
      localStorage.setItem(DEVICE_ID_STORAGE_KEY, currentDeviceId);

      setIsConflict(false);
      setIsWaitingForApproval(false);
      setIsUnauthorizedAttempt(false);
      setError('');

      window.history.pushState(null, '', window.location.href);
      redirectUser(roleToGo);
    },
    [redirectUser]
  );

  // 1. فحص الجلسة المحلية وهل تم الضغط على رابط التحقق القادم من الإيميل
  useEffect(() => {
    const checkAuthAndEmailLink = async () => {
      // أ. التحقق إذا كان المستخدم عائداً عبر النقر على رابط الإيميل السحري
      if (isSignInWithEmailLink(auth, window.location.href)) {
        let email = window.localStorage.getItem('emailForSignIn');
        if (!email) {
          email = window.prompt(t('يرجى تأكيد بريدك الإلكتروني لإتمام نقل الجلسة'));
        }

        if (email) {
          try {
            setIsLoading(true);
            const result = await signInWithEmailLink(auth, email, window.location.href);
            window.localStorage.removeItem('emailForSignIn');

            const user = result.user;
            const userRef = doc(db, 'users', user.uid);
            const userDoc = await getDoc(userRef);

            if (userDoc.exists()) {
              const userData = userDoc.data();
              const status = userData.accountStatus || userData.status;
              if (status === 'pending_activation') {
                router.replace('/signup/pending-activation');
                return;
              }
              await completeSessionOnCurrentDevice(user.uid, userData.userType || userData.role);
            }
          } catch (err) {
            console.error('Link Sign-in Error:', err);
            setError(t('فشل إتمام تسجيل الدخول عبر الرابط، قد يكون منتهي الصلاحية أو مستخدماً مسبقاً.'));
            setStep('login');
          } finally {
            setIsLoading(false);
          }
        }
        return;
      }

      // ب. التحقق العادي للجلسة الحالية
      if (auth.currentUser) {
        const userRef = doc(db, 'users', auth.currentUser.uid);
        const userDoc = await getDoc(userRef);
        if (userDoc.exists()) {
          const userData = userDoc.data();
          const status = userData.accountStatus || userData.status;
          if (status === 'pending_activation') {
            router.replace('/signup/pending-activation');
            return;
          }

          const serverVersion = userData.activeTokenVersion;
          const localVersion = localStorage.getItem('tokenVersion');

          if (!localVersion || Number(localVersion) !== Number(serverVersion)) {
            await signOut(auth);
            clearSessionCacheKeys();
            return;
          }

          redirectUser(userData.userType || userData.role);
        }
      }
    };
    checkAuthAndEmailLink();
  }, [router, redirectUser, completeSessionOnCurrentDevice, t]);

  const getEmailFromPhone = async (phone: string) => {
    const cleanPhone = phone.trim();
    const usersRef = collection(db, 'users');
    const q = query(usersRef, where('phoneNumber', '==', cleanPhone), limit(1));
    try {
      const querySnapshot = await getDocs(q);
      if (!querySnapshot.empty) {
        return querySnapshot.docs[0].data().email;
      }
    } catch (err) {
      console.error('Firestore Query Error:', err);
    }
    return null;
  };

  // عند الضغط على زر النقل: تقلب إلى «برجاء الانتظار»، تبعت طلب للجهاز المربوط، وتسجل إشعاراً في notifications
  const handleRequestSessionTransfer = async () => {
    if (!isConflict || isWaitingForApproval || isUnauthorizedAttempt) return;
    const uid = pendingTransferUid || auth.currentUser?.uid;
    if (!uid) return;

    if (transferWatchUnsubRef.current) {
      transferWatchUnsubRef.current();
      transferWatchUnsubRef.current = null;
    }

    setIsWaitingForApproval(true);
    setError(t('برجاء الانتظار'));

    try {
      const requesterDeviceId = await resolvePersistentDeviceId();
      const requesterSource = getRequesterEnvironmentSummary();
      const requestedAtIso = new Date().toISOString();
      const requestId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const userRef = doc(db, 'users', uid);

      await updateDoc(userRef, {
        pendingDeviceTransfer: {
          requestId,
          requesterDeviceId,
          requesterSource,
          status: 'pending',
          requestedAt: requestedAtIso,
        },
      });

      try {
        await addDoc(collection(db, 'notifications'), {
          targetUserId: uid,
          type: 'device_login_attempt',
          title: t('انتبه! محاولة دخول'),
          message: `${t('محاولة تسجيل دخول من جهاز آخر')} (${requesterSource}) • ${t('معرف الجهاز')}: ${requesterDeviceId.slice(0, 12)} • ${new Date(requestedAtIso).toLocaleTimeString('ar-EG')}`,
          requesterDeviceId,
          requesterSource,
          requestedAt: requestedAtIso,
          isRead: false,
          createdAt: serverTimestamp(),
        });
      } catch (notifErr) {
        console.warn('Failed to write device attempt notification:', notifErr);
      }

      let handled = false;
      transferWatchUnsubRef.current = onSnapshot(userRef, async (snap) => {
        if (handled || !snap.exists()) return;
        const latestData = snap.data();
        const transfer = latestData?.pendingDeviceTransfer;
        if (!transfer || transfer.requestId !== requestId) return;

        if (transfer.status === 'approved') {
          handled = true;
          if (transferWatchUnsubRef.current) {
            transferWatchUnsubRef.current();
            transferWatchUnsubRef.current = null;
          }
          try {
            await completeSessionOnCurrentDevice(
              uid,
              latestData.userType || latestData.role || pendingTransferRole || urlRole
            );
          } catch (err) {
            console.error('Complete transfer after approval error:', err);
          }
        } else if (transfer.status === 'rejected') {
          handled = true;
          if (transferWatchUnsubRef.current) {
            transferWatchUnsubRef.current();
            transferWatchUnsubRef.current = null;
          }
          setIsWaitingForApproval(false);
          setIsConflict(false);
          setIsUnauthorizedAttempt(true);
          setError(t('عملية دخول غير مصرح بها'));
          try {
            if (auth.currentUser || authedUserRef.current) {
              await signOut(auth);
            }
            clearSessionCacheKeys();
          } catch (err) {
            console.error('Sign out after rejection error:', err);
          }
        }
      });
    } catch (err) {
      console.error('Request Session Transfer Error:', err);
      setIsWaitingForApproval(false);
      setError(t('تعذر إرسال طلب نقل الجلسة، حاول مرة أخرى.'));
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError('');
    setIsConflict(false);
    setIsWaitingForApproval(false);
    setIsUnauthorizedAttempt(false);

    try {
      await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);

      let loginEmail = identifier.trim().toLowerCase();
      const isPhone = /^[0-9]+$/.test(loginEmail);

      if (isPhone) {
        const email = await getEmailFromPhone(loginEmail);
        if (!email) throw new Error('phone_not_found');
        loginEmail = email;
      }

      const userCredential = await signInWithEmailAndPassword(auth, loginEmail, password);
      const user = userCredential.user;
      authedUserRef.current = user;

      const userRef = doc(db, 'users', user.uid);
      const userDoc = await getDoc(userRef);

      if (userDoc.exists()) {
        const userData = userDoc.data();

        // فحص حالة الحساب (موقوف أو محظور)
        const accountStatus = userData.accountStatus || userData.status;
        if (accountStatus === 'suspended' || accountStatus === 'blocked') {
          await signOut(auth);
          clearSessionCacheKeys();
          throw new Error('account_suspended');
        }

        // فحص حالة الحساب إذا كان في خطوة التحقق من التليفون / pending_activation
        if (accountStatus === 'pending_activation') {
          router.replace('/signup/pending-activation');
          return;
        }

        // فحص حالة الحساب إذا كان قيد المراجعة (Pending - للمديرين الجدد)
        if (accountStatus === 'pending') {
          await signOut(auth);
          clearSessionCacheKeys();
          throw new Error('account_pending');
        }

        const currentDeviceId = await resolvePersistentDeviceId();
        const serverVersion = userData.activeTokenVersion;
        const serverDeviceId = userData.activeDeviceId;

        // اختبار التعارض الأمني
        if (serverVersion && serverDeviceId && serverDeviceId !== currentDeviceId) {
          setUserEmailForOtp(userData.email || loginEmail);
          setPendingTransferUid(user.uid);
          setPendingTransferRole(userData.userType || userData.role || urlRole);
          setIsConflict(true);
          throw new Error('device_conflict');
        }

        // دخول طبيعي
        await completeSessionOnCurrentDevice(user.uid, userData.userType || userData.role);
      } else {
        await signOut(auth);
        clearSessionCacheKeys();
        setError('عفواً تم طردك');
      }
    } catch (err: any) {
      console.error('Login Error:', err);
      if (err.message === 'account_suspended' || err.message === 'blocked') {
        setError(t('عذراً، حسابك موقوف أو محظور.'));
      } else if (err.message === 'account_pending') {
        setError(t('حسابك قيد المراجعة يرجي الأنتظار والعودة لاحقاً'));
      } else if (err.message === 'device_conflict') {
        setError(t('عذراً، الحساب مفتوح حالياً على جهاز آخر'));
      } else if (err.message === 'phone_not_found') {
        setError(t('عفواً، رقم الهاتف هذا غير مرتبط بأي حساب'));
      } else if (
        err.code === 'auth/wrong-password' ||
        err.code === 'auth/user-not-found' ||
        err.code === 'auth/invalid-credential'
      ) {
        setError(t('خطأ في البيانات.. تأكد من الإيميل/الهاتف وكلمة المرور'));
      } else if (err.message !== 'device_conflict') {
        setError(t('فشل تسجيل الدخول'));
      }
    } finally {
      setIsLoading(false);
    }
  };

  // إرسال رابط التحقق السحري المجاني عبر بريد الفايربيز
  const handleSendEmailLink = async () => {
    if (!userEmailForOtp) {
      setError(t('البريد الإلكتروني غير متاح، يرجى إعادة محاولة تسجيل الدخول.'));
      return;
    }

    setIsLoading(true);
    setError('');
    try {
      const actionCodeSettings = {
        url: 'https://lawyerliveai.com/',
        handleCodeInApp: true,
      };

      await sendSignInLinkToEmail(auth, userEmailForOtp, actionCodeSettings);
      window.localStorage.setItem('emailForSignIn', userEmailForOtp);

      setStep('email_sent');
    } catch (err) {
      console.error('Email Link Error:', err);
      setError(
        t('فشل إرسال رابط التحقق عبر البريد الإلكتروني، تأكد من تفعيل خدمة Email Link في لوحة تحكم Firebase.')
      );
    } finally {
      setIsLoading(false);
    }
  };

  const isMobileScreen = isIosDevice || isAndroidDevice;

  return (
    <div
      className={
        isMobileScreen
          ? 'h-dvh w-full overflow-hidden flex items-start justify-start bg-white'
          : 'min-h-screen overflow-x-hidden flex items-center justify-center bg-slate-50 p-4'
      }
      style={
        isIosDevice
          ? { paddingTop: 'calc(env(safe-area-inset-top, 0px) + 14px)' }
          : isAndroidDevice
            ? { paddingTop: '28px' }
            : undefined
      }
      dir="rtl"
    >
      <Card
        className={
          isMobileScreen
            ? 'w-full h-full overflow-hidden rounded-none border-none shadow-none px-5 py-4 bg-white text-right'
            : 'p-10 rounded-[2.5rem] border-none shadow-2xl max-w-md w-full bg-white text-right'
        }
      >
        <div className={isMobileScreen ? 'text-center mb-7' : 'text-center mb-10'}>
          <div className="flex justify-center mb-2">
            <img
              src={LOGIN_LOGO_IMAGE}
              alt={
                language === 'en'
                  ? 'Darsholio Tech Logo - LawyerLiveAI'
                  : 'شعار درشوليو تك - منصة محامي لايڤ AI'
              }
              className="w-11 h-11 sm:w-14 sm:h-14 object-contain"
            />
          </div>
          <h1 className="text-3xl font-black text-slate-900 tracking-tighter italic">{t('محامي لايڤ AI')}</h1>
          <p className="text-slate-400 font-bold mt-1.5 tracking-widest uppercase text-[10px]">
            {step === 'login' && t('تسجيل الدخول')}
            {step === 'verify_method' && t('تأكيد نقل الجلسة للأمان')}
            {step === 'email_sent' && t('تم إرسال رابط التحقق')}
          </p>
        </div>

        {error && (
          <div
            onClick={() => {
              if (isConflict && !isWaitingForApproval && !isUnauthorizedAttempt) {
                void handleRequestSessionTransfer();
              }
            }}
            className={`p-4 rounded-2xl text-xs font-black mb-6 text-center border transition-all ${
              isUnauthorizedAttempt
                ? 'bg-red-600 text-white border-red-700 shadow-md'
                : isWaitingForApproval
                  ? 'bg-slate-900 text-white border-slate-800 shadow-sm'
                  : isConflict
                    ? 'bg-red-50 text-red-700 border-red-200 cursor-pointer hover:bg-red-100 shadow-sm'
                    : 'bg-red-50 text-red-600 border-red-100 italic'
            }`}
          >
            <div className="flex items-center justify-center gap-2">
              {isWaitingForApproval && <Loader2 className="animate-spin w-4 h-4 shrink-0" />}
              <span>{error}</span>
            </div>
            {isConflict && !isWaitingForApproval && !isUnauthorizedAttempt && (
              <div className="text-[11px] text-indigo-600 font-extrabold mt-2 underline">
                {t('اضغط هنا للدخول')}
              </div>
            )}
          </div>
        )}

        {step === 'login' && (
          <form
            onSubmit={handleLogin}
            className={isMobileScreen ? 'space-y-4' : 'space-y-4'}
            dir={language === 'ar' ? 'rtl' : 'ltr'}
          >
            <Input
              type="text"
              placeholder={t('البريد الإلكتروني أو رقم الهاتف')}
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              className={`rounded-2xl py-6 border-slate-100 bg-slate-50 font-bold text-slate-900 focus:ring-2 focus:ring-slate-500/20 transition-all ${
                language === 'ar' ? 'text-right' : 'text-left'
              }`}
              required
            />

            <div className="relative">
              <Input
                type={showPassword ? 'text' : 'password'}
                placeholder={t('كلمة المرور')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`rounded-2xl py-6 border-slate-100 bg-slate-50 font-bold focus:ring-2 focus:ring-slate-500/20 transition-all ${
                  language === 'ar' ? 'text-right pr-4 pl-12' : 'text-left pl-4 pr-12'
                }`}
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className={`absolute top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-900 transition-colors ${
                  language === 'ar' ? 'left-4' : 'right-4'
                }`}
              >
                {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>

            <div className="flex items-center gap-2 px-2" dir={language === 'ar' ? 'rtl' : 'ltr'}>
              <input
                type="checkbox"
                id="remember"
                checked={rememberMe}
                onChange={() => setRememberMe(!rememberMe)}
                className="rounded"
              />
              <label htmlFor="remember" className="text-[11px] font-bold text-slate-400">
                {t('تذكرني')}
              </label>
            </div>

            <div className="text-left px-2">
              <button
                type="button"
                onClick={() => router.push('/forgot-password')}
                className="text-blue-600 font-bold text-[13px]"
              >
                {t('نسيت كلمة السر؟')}
              </button>
            </div>

            <Button
              type="submit"
              disabled={isLoading || isWaitingForApproval}
              className={`w-full py-7 rounded-2xl bg-[#0f172a] font-black text-lg text-white hover:bg-black transition-all active:scale-[0.98] shadow-lg shadow-slate-200 ${
                isMobileScreen ? 'mt-3' : 'mt-2'
              }`}
            >
              {isLoading ? (
                <div className="flex items-center justify-center w-full py-0.5">
                  <div className="animate-spin rounded-full h-4 w-4 border-2 border-current border-t-transparent"></div>
                </div>
              ) : (
                t('دخول')
              )}
            </Button>
          </form>
        )}

        {step === 'verify_method' && (
          <div className="space-y-4">
            <p className="text-xs text-slate-500 text-center font-bold mb-4">
              {t('حسابك مفتوح على جهاز آخر. لأمانك، سنقوم بإرسال')}{' '}
              <strong dir="ltr">رابط تحقق</strong> {t('إلى بريدك الإلكتروني المسجل:')}
            </p>
            <div className="w-full p-4 rounded-2xl border border-indigo-600 bg-indigo-50/50 text-indigo-900 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="text-xs font-bold">{userEmailForOtp}</span>
              </div>
            </div>

            <Button
              type="button"
              onClick={handleSendEmailLink}
              disabled={isLoading}
              className="w-full py-7 rounded-2xl bg-indigo-600 font-black text-white hover:bg-indigo-700 transition-all mt-4"
            >
              {isLoading ? <Loader2 className="animate-spin mx-auto" /> : t('إرسال رابط التحقق للإيميل')}
            </Button>

            <button
              type="button"
              onClick={() => {
                setStep('login');
                setError('');
                setIsConflict(false);
              }}
              className="w-full text-center text-xs font-bold text-slate-400 hover:text-slate-900 mt-2"
            >
              {t('العودة لتسجيل الدخول')}
            </button>
          </div>
        )}

        {step === 'email_sent' && (
          <div className="space-y-4 text-center">
            <div className="p-4 bg-emerald-50 text-emerald-800 rounded-2xl text-xs font-bold border border-emerald-200">
              {t('تم إرسال رابط التحقق بنجاح إلى بريدك الإلكتروني!')}
              <br />
              <br />
              {t('افتح بريدك، واضغط على الرابط، وسيتم تفعيل جهازك الحالي')}
            </div>
            <Button
              type="button"
              onClick={() => {
                setStep('login');
                setError('');
                setIsConflict(false);
              }}
              className="w-full py-7 rounded-2xl bg-slate-900 font-black text-white hover:bg-black transition-all mt-4"
            >
              {t('العودة لصفحة تسجيل الدخول')}
            </Button>
          </div>
        )}

        {step === 'login' && (
          <div className={isMobileScreen ? 'text-center mt-7 space-y-2' : 'text-center mt-8 space-y-3'}>
            <button
              type="button"
              onClick={() => router.push(`/signup?role=${urlRole}`)}
              className="text-slate-500 font-bold text-sm hover:text-slate-900 transition-colors"
            >
              {t('ليس لديك حساب؟')}{' '}
              <span className="text-blue-600 font-bold text-base">{t('سجل الآن')}</span>
            </button>
          </div>
        )}
      </Card>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-white">
          <Loader2 className="animate-spin text-slate-900" size={40} />
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}