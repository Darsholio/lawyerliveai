'use client';

import React, { useState, useEffect, useRef } from 'react';
import { auth, db } from '@/lib/firebase';
import {
  updatePassword,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  sendPasswordResetEmail,
  type ConfirmationResult,
} from 'firebase/auth';
import {
  collection,
  query,
  where,
  getDocs,
  limit,
  doc,
  updateDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import {
  Loader2,
  ArrowRight,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  MailCheck,
  ShieldCheck,
  MessageSquare,
  MessageCircle,
  Mail,
  Check,
  RotateCcw,
  UserCheck,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLanguage } from '@/components/language-switcher';

type OtpChannel = 'whatsapp' | 'sms' | 'email';

interface FoundUserRecord {
  id: string;
  data: Record<string, any>;
}

const RESEND_COOLDOWN_SECONDS = 60;

const maskPhoneNumber = (rawPhone: string): string => {
  const trimmed = (rawPhone || '').trim();
  if (!trimmed) return '••••••••••';
  const digitsOnly = trimmed.replace(/\D/g, '');
  if (digitsOnly.length <= 4) return '••••';

  const prefix = trimmed.startsWith('+') ? '+' : '';
  const visibleStart = digitsOnly.slice(0, 3);
  const visibleEnd = digitsOnly.slice(-2);
  const hiddenCount = Math.max(3, digitsOnly.length - (visibleStart.length + visibleEnd.length));

  return `${prefix}${visibleStart}${'•'.repeat(hiddenCount)}${visibleEnd}`;
};

const maskEmailAddress = (rawEmail: string): string => {
  const trimmed = (rawEmail || '').trim();
  if (!trimmed || !trimmed.includes('@')) return '••••••@••••.com';
  const [localPart, domainPart] = trimmed.split('@');
  if (!localPart || !domainPart) return '••••••@••••.com';

  const visibleStart = localPart.slice(0, 2);
  const maskedLocal = `${visibleStart}${'•'.repeat(Math.max(3, localPart.length - visibleStart.length))}`;
  return `${maskedLocal}@${domainPart}`;
};

const normalizeDigits = (val: string): string => (val || '').replace(/\D/g, '');

const formatToE164 = (rawPhone: string): string | null => {
  const trimmed = (rawPhone || '').trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('+')) {
    const digits = normalizeDigits(trimmed);
    return digits.length >= 8 ? `+${digits}` : null;
  }

  const digits = normalizeDigits(trimmed);
  if (!digits) return null;

  if (digits.length === 11 && digits.startsWith('01')) {
    return `+20${digits.slice(1)}`;
  }

  if (digits.length === 10 && digits.startsWith('1')) {
    return `+20${digits}`;
  }

  if (digits.length === 12 && digits.startsWith('20')) {
    return `+${digits}`;
  }

  if (digits.length >= 9 && !digits.startsWith('0')) {
    return `+${digits}`;
  }

  return null;
};

const resolveUserPhone = (data: Record<string, any> | undefined): string => {
  if (!data) return '';
  const candidates = [
    data.fullPhoneE164,
    data.phoneNumber,
    data.phone,
    data.mobile,
  ];
  for (const candidate of candidates) {
    if (candidate === null || candidate === undefined) continue;
    const str = String(candidate).trim();
    if (str) return str;
  }
  return '';
};

const isAccountActive = (data: Record<string, any> | undefined): boolean => {
  if (!data) return false;
  const rawStatus = data.status ?? data.accountStatus ?? data.state ?? '';
  const normalized = String(rawStatus).trim().toLowerCase();
  return normalized === 'active' || normalized === 'نشط';
};

export default function ForgotPasswordPage() {
  const router = useRouter();
  const { t, language } = useLanguage();

  const recaptchaContainerRef = useRef<HTMLDivElement | null>(null);
  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);
  const smsConfirmationRef = useRef<ConfirmationResult | null>(null);
  const recaptchaCounterRef = useRef<number>(0);

  const [stage, setStage] = useState<'identify' | 'select' | 'otp_verify' | 'new_password' | 'email_sent' | 'done'>('identify');
  const [identityInput, setIdentityInput] = useState('');

  const [targetUserId, setTargetUserId] = useState('');
  const [resolvedEmail, setResolvedEmail] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [registeredPhone, setRegisteredPhone] = useState('');
  const [maskedPhone, setMaskedPhone] = useState('');

  const [otpChannel, setOtpChannel] = useState<OtpChannel | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [targetPhoneE164, setTargetPhoneE164] = useState('');
  const [emailResetSent, setEmailResetSent] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPw, setShowNewPw] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [error, setError] = useState('');

  const clearRecaptchaVerifier = () => {
    if (recaptchaVerifierRef.current) {
      try {
        recaptchaVerifierRef.current.clear();
      } catch {
        // تجاهل أخطاء التنظيف
      }
      recaptchaVerifierRef.current = null;
    }
    if (recaptchaContainerRef.current) {
      recaptchaContainerRef.current.innerHTML = '';
    }
  };

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  useEffect(() => {
    return () => {
      clearRecaptchaVerifier();
    };
  }, []);

  const findUserInDatabase = async (rawIdentity: string): Promise<FoundUserRecord | null> => {
    const clean = rawIdentity.trim();
    if (!clean) return null;

    const usersRef = collection(db, 'users');

    if (clean.includes('@')) {
      const cleanEmail = clean.toLowerCase();
      const qEmail = query(usersRef, where('email', '==', cleanEmail), limit(1));
      const snapEmail = await getDocs(qEmail);
      if (!snapEmail.empty) {
        return { id: snapEmail.docs[0].id, data: snapEmail.docs[0].data() };
      }
    }

    const digitsInput = normalizeDigits(clean);
    const phoneCandidates = Array.from(
      new Set(
        [
          clean,
          formatToE164(clean) || '',
          digitsInput,
          digitsInput.startsWith('0') ? digitsInput.slice(1) : '',
        ].filter(Boolean)
      )
    );

    for (const field of ['fullPhoneE164', 'phoneNumber', 'phone', 'mobile']) {
      for (const candidate of phoneCandidates) {
        const qPhone = query(usersRef, where(field, '==', candidate), limit(1));
        const snapPhone = await getDocs(qPhone);
        if (!snapPhone.empty) {
          return { id: snapPhone.docs[0].id, data: snapPhone.docs[0].data() };
        }
      }
    }

    if (digitsInput.length >= 8) {
      const allSnap = await getDocs(query(usersRef, limit(250)));
      const matched = allSnap.docs.find((d) => {
        const storedDigits = normalizeDigits(resolveUserPhone(d.data()));
        return (
          storedDigits &&
          (storedDigits === digitsInput ||
            (storedDigits.length >= 9 &&
              digitsInput.length >= 9 &&
              storedDigits.endsWith(digitsInput.slice(-9))))
        );
      });
      if (matched) {
        return { id: matched.id, data: matched.data() };
      }
    }

    return null;
  };

  const handleIdentifyUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!identityInput.trim()) {
      setError(t('يرجى إدخال البريد الإلكتروني أو رقم الهاتف المسجل'));
      return;
    }

    setIsLoading(true);
    try {
      const found = await findUserInDatabase(identityInput);
      if (!found) {
        setError(t('هذا الحساب غير مسجل في قاعدة البيانات'));
        return;
      }

      if (!isAccountActive(found.data)) {
        setError(t('لا يمكن الآن حاول لاحقاً'));
        return;
      }

      const emailVal = String(found.data?.email || '').trim().toLowerCase();
      const phoneVal = resolveUserPhone(found.data);

      setTargetUserId(found.id);
      setResolvedEmail(emailVal);
      setMaskedEmail(emailVal ? maskEmailAddress(emailVal) : '••••••@••••.com');
      setRegisteredPhone(phoneVal);
      setMaskedPhone(phoneVal ? maskPhoneNumber(phoneVal) : '••••••••••');
      setOtpChannel(null);
      setOtpInput('');
      setEmailResetSent(false);
      setStage('select');
    } catch (err) {
      console.error('ForgotPassword Identify Error:', err);
      setError(t('لا يمكن الآن حاول لاحقاً'));
    } finally {
      setIsLoading(false);
    }
  };

  const createFreshRecaptchaVerifier = (): RecaptchaVerifier => {
    clearRecaptchaVerifier();

    const hostEl = recaptchaContainerRef.current;
    if (!hostEl) {
      throw new Error('RECAPTCHA_CONTAINER_MISSING');
    }

    recaptchaCounterRef.current += 1;
    const childEl = document.createElement('div');
    childEl.id = `recaptcha-forgot-slot-${recaptchaCounterRef.current}-${Date.now()}`;
    hostEl.appendChild(childEl);

    const verifier = new RecaptchaVerifier(auth, childEl, {
      size: 'invisible',
    });

    recaptchaVerifierRef.current = verifier;
    return verifier;
  };

  const verifyTargetUserActive = async (): Promise<boolean> => {
    if (!targetUserId) {
      setError(t('يرجى تحديد الحساب أولاً'));
      setStage('identify');
      return false;
    }

    const found = await findUserInDatabase(resolvedEmail || registeredPhone || identityInput);
    if (!found || found.id !== targetUserId) {
      setError(t('هذا الحساب غير مسجل في قاعدة البيانات'));
      setStage('identify');
      return false;
    }

    if (!isAccountActive(found.data)) {
      setError(t('لا يمكن الآن حاول لاحقاً'));
      return false;
    }

    return true;
  };

  const dispatchOtpToChannel = async (channel: OtpChannel) => {
    const activeOk = await verifyTargetUserActive();
    if (!activeOk) {
      throw new Error('ACCOUNT_NOT_ACTIVE_OR_MISSING');
    }

    if (channel === 'email') {
      if (!resolvedEmail) {
        throw new Error(t('لا يوجد بريد إلكتروني مسجل لهذا الحساب'));
      }
      const actionCodeSettings =
        typeof window !== 'undefined'
          ? {
              url: `${window.location.origin}/login`,
              handleCodeInApp: false,
            }
          : undefined;

      await sendPasswordResetEmail(auth, resolvedEmail, actionCodeSettings);
      setEmailResetSent(true);
      return;
    }

    if (!registeredPhone) {
      throw new Error(t('لا يوجد رقم هاتف مسجل لهذا الحساب'));
    }

    const e164Phone = formatToE164(registeredPhone);
    if (!e164Phone) {
      throw new Error(t('صيغة رقم الهاتف المسجل غير صالحة لإرسال رمز التحقق'));
    }

    if (channel === 'sms') {
      const appVerifier = createFreshRecaptchaVerifier();
      const confirmation = await signInWithPhoneNumber(auth, e164Phone, appVerifier);
      smsConfirmationRef.current = confirmation;
      setTargetPhoneE164(e164Phone);
      setEmailResetSent(false);
      return;
    }

    const res = await fetch('/api/otp/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: e164Phone,
        uid: targetUserId,
        purpose: 'forgot_password',
        channel: 'whatsapp',
        language,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      if (res.status === 504) {
        throw new Error(
          t('انتهت مهلة الاتصال بالخادم أثناء إرسال الرمز، جرّب القناة الأخرى أو أعد المحاولة')
        );
      }
      throw new Error(data?.message ? t(data.message) : t('تعذر إرسال رمز التحقق'));
    }

    setTargetPhoneE164(e164Phone);
    setEmailResetSent(false);
  };

  const handleOtpDispatchError = (err: any, channel: OtpChannel) => {
    if (err?.message === 'ACCOUNT_NOT_ACTIVE_OR_MISSING') return;
    console.error('ForgotPassword Dispatch Error:', err);

    if (channel === 'email') {
      const errCode = err?.code || '';
      if (errCode === 'auth/too-many-requests') {
        setError(t('تم إيقاف إرسال رسائل البريد مؤقتاً بسبب كثرة المحاولات؛ يُرجى المحاولة بعد عدة دقائق'));
      } else {
        setError(err?.message ? t(err.message) : t('تعذر إرسال رابط إعادة التعيين إلى البريد الإلكتروني'));
      }
      return;
    }

    if (channel === 'sms') {
      clearRecaptchaVerifier();
      const errCode = err?.code || '';
      if (errCode === 'auth/too-many-requests') {
        setError(
          t(
            'تم إيقاف إرسال الرسائل النصية مؤقتاً بسبب كثرة المحاولات؛ يُرجى المحاولة بعد عدة دقائق أو اختيار واتساب أو البريد الإلكتروني الآن'
          )
        );
      } else if (errCode === 'auth/internal-error-encountered') {
        setError(t('تعذر إرسال الرسالة النصية حالياً، جرّب واتساب أو البريد الإلكتروني أو أعد المحاولة'));
      } else {
        setError(err?.message ? t(err.message) : t('تعذر إرسال رمز التحقق عبر الرسالة النصية'));
      }
      return;
    }

    setError(err?.message ? t(err.message) : t('تعذر إرسال رمز التحقق'));
  };

  const handleSendChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!otpChannel) {
      setError(t('يرجى اختيار وسيلة استلام رمز التحقق أولاً'));
      return;
    }

    if (resendCooldown > 0) {
      setError(`${t('يرجى الانتظار')} ${resendCooldown} ${t('ثانية قبل طلب رمز جديد')}`);
      return;
    }

    setIsLoading(true);
    try {
      await dispatchOtpToChannel(otpChannel);
      setOtpInput('');
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      if (otpChannel === 'email') {
        setStage('email_sent');
      } else {
        setStage('otp_verify');
      }
    } catch (err: any) {
      handleOtpDispatchError(err, otpChannel);
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendOtp = async () => {
    setError('');
    if (!otpChannel || resendCooldown > 0 || isResending) return;

    setIsResending(true);
    try {
      await dispatchOtpToChannel(otpChannel);
      setOtpInput('');
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (err: any) {
      handleOtpDispatchError(err, otpChannel);
    } finally {
      setIsResending(false);
    }
  };

  const handleConfirmOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpChannel || otpChannel === 'email') return;

    setIsLoading(true);
    setError('');

    try {
      const activeOk = await verifyTargetUserActive();
      if (!activeOk) return;

      if (!targetPhoneE164) {
        setError(t('انتهت جلسة رمز التحقق، يرجى إعادة إرسال الرمز'));
        return;
      }

      if (otpChannel === 'sms') {
        const confirmation = smsConfirmationRef.current;
        if (!confirmation) {
          setError(t('انتهت جلسة رمز التحقق، يرجى إعادة إرسال الرمز'));
          return;
        }
        await confirmation.confirm(otpInput.trim());
        setStage('new_password');
        return;
      }

      const res = await fetch('/api/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: targetPhoneE164,
          code: otpInput.trim(),
          uid: targetUserId || null,
          channel: 'whatsapp',
          purpose: 'forgot_password',
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setError(data?.message ? t(data.message) : t('رمز التحقق غير صحيح أو منتهي الصلاحية'));
        return;
      }

      setStage('new_password');
    } catch (err) {
      console.error('ForgotPassword OTP Confirm Error:', err);
      setError(t('رمز التحقق غير صحيح أو منتهي الصلاحية'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleSaveNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (newPassword.length < 6) {
      setError(t('كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل'));
      return;
    }

    if (newPassword !== confirmPassword) {
      setError(t('تأكيد كلمة المرور غير مطابق لكلمة المرور الجديدة'));
      return;
    }

    setIsLoading(true);
    try {
      const activeOk = await verifyTargetUserActive();
      if (!activeOk) return;

      if (auth.currentUser) {
        await updatePassword(auth.currentUser, newPassword);
      }

      if (targetUserId) {
        await updateDoc(doc(db, 'users', targetUserId), {
          lastPasswordChangeAt: serverTimestamp(),
          passwordVerifiedChannel: otpChannel || 'whatsapp',
          passwordVerifiedAt: serverTimestamp(),
        });
      }

      setNewPassword('');
      setConfirmPassword('');
      setStage('done');
    } catch (err: any) {
      console.error('ForgotPassword Save Error:', err?.code || err);
      if (err?.code === 'auth/requires-recent-login') {
        setError(t('لأسباب أمنية، يرجى استخدام رابط البريد الإلكتروني أو تسجيل الدخول أولاً'));
      } else if (err?.code === 'auth/weak-password') {
        setError(t('كلمة المرور الجديدة ضعيفة، اختر كلمة أقوى'));
      } else {
        setError(t('لا يمكن الآن حاول لاحقاً'));
      }
    } finally {
      setIsLoading(false);
    }
  };

  const channelOptions: Array<{
    id: OtpChannel;
    title: string;
    maskedValue: string;
    icon: React.ReactNode;
    activeClass: string;
    badgeClass: string;
  }> = [
    {
      id: 'whatsapp',
      title: t('واتساب'),
      maskedValue: maskedPhone,
      icon: <MessageCircle size={18} className="shrink-0" />,
      activeClass: 'border-emerald-600 bg-emerald-50/80 text-slate-900',
      badgeClass: 'bg-emerald-600 border-emerald-600 text-white',
    },
    {
      id: 'sms',
      title: t('رسالة نصية'),
      maskedValue: maskedPhone,
      icon: <MessageSquare size={18} className="shrink-0" />,
      activeClass: 'border-indigo-600 bg-indigo-50/80 text-slate-900',
      badgeClass: 'bg-indigo-600 border-indigo-600 text-white',
    },
    {
      id: 'email',
      title: t('البريد الإلكتروني'),
      maskedValue: maskedEmail,
      icon: <Mail size={18} className="shrink-0" />,
      activeClass: 'border-slate-900 bg-slate-100/90 text-slate-900',
      badgeClass: 'bg-slate-900 border-slate-900 text-white',
    },
  ];

  const isSendReady = Boolean(otpChannel) && !isLoading && resendCooldown <= 0;

  return (
    <div
      dir={language === 'ar' ? 'rtl' : 'ltr'}
      className="fixed inset-0 h-dvh w-screen overflow-hidden flex items-center justify-center bg-slate-50 px-4 sm:px-6 pb-4 sm:pb-6 pt-[calc(env(safe-area-inset-top,0px)+84px)] sm:pt-24 box-border"
    >
      <div ref={recaptchaContainerRef} className="hidden" />

      <Card className="p-5 sm:p-8 rounded-[2.25rem] border-none shadow-2xl max-w-md w-full max-h-full overflow-hidden bg-white text-start transition-all flex flex-col justify-between gap-3.5">
        {stage === 'email_sent' ? (
          <div className="text-center space-y-5 py-4">
            <div className="w-18 h-18 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center mx-auto border border-emerald-100">
              <MailCheck size={38} />
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-slate-900">{t('افحص بريدك')}</h2>
            <p className="text-slate-500 font-bold text-xs leading-relaxed px-2">
              {t('لقد أرسلنا رابط إعادة تعيين كلمة المرور إلى بريدك الإلكتروني')}
              <span className="text-slate-900 font-black block mt-1.5 font-mono" dir="ltr">
                {maskedEmail || resolvedEmail}
              </span>
            </p>
            <Button
              onClick={() => router.push('/login')}
              className="w-full py-5.5 rounded-2xl bg-[#0f172a] text-white font-black hover:bg-black transition-all"
            >
              {t('العودة لتسجيل الدخول')}
            </Button>
          </div>
        ) : stage === 'done' ? (
          <div className="text-center space-y-5 py-4">
            <div className="w-18 h-18 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center mx-auto border border-emerald-100">
              <CheckCircle2 size={38} />
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-slate-900">
              {t('تم تحديث كلمة السر بنجاح')}
            </h2>
            <Button
              onClick={() => router.push('/login')}
              className="w-full py-5.5 rounded-2xl bg-[#0f172a] text-white font-black hover:bg-black transition-all"
            >
              {t('العودة لتسجيل الدخول')}
            </Button>
          </div>
        ) : (
          <>
            <div className="text-center space-y-1">
              <div className="w-12 h-12 sm:w-13 sm:h-13 bg-[#0f172a] text-white rounded-2xl flex items-center justify-center mx-auto mb-1 shadow-xl">
                <Lock size={23} />
              </div>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight leading-snug">
                {t('نسيت كلمة السر؟')}
              </h1>
              <p className="text-slate-500 font-bold text-xs leading-relaxed">
                {stage === 'identify'
                  ? t('أدخل بريدك الإلكتروني أو رقم هاتفك المسجل لنعرف حسابك')
                  : t('اختر وسيلة استلام رمز التحقق')}
              </p>
            </div>

            {error && (
              <div
                dir={language === 'ar' ? 'rtl' : 'ltr'}
                className="bg-red-50 text-red-600 p-3 rounded-2xl text-xs font-bold border border-red-100 text-start leading-relaxed"
              >
                {error}
              </div>
            )}

            {stage === 'identify' && (
              <form onSubmit={handleIdentifyUser} className="space-y-3.5">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-700 bg-slate-50 px-3.5 py-2.5 rounded-2xl border border-slate-100 leading-relaxed">
                  <UserCheck size={16} className="text-indigo-600 shrink-0" />
                  <span>{t('مين حضرتك')}</span>
                </div>

                <Input
                  type="text"
                  placeholder={t('البريد الإلكتروني أو رقم الهاتف')}
                  value={identityInput}
                  onChange={(e) => setIdentityInput(e.target.value)}
                  className="rounded-2xl py-5.5 border-slate-200 bg-slate-50 text-center text-sm font-bold text-slate-900"
                  dir="ltr"
                  required
                />

                <Button
                  type="submit"
                  disabled={isLoading || !identityInput.trim()}
                  className={`w-full py-5.5 rounded-2xl font-black text-base transition-all mt-1 ${
                    identityInput.trim() && !isLoading
                      ? 'bg-[#0f172a] text-white hover:bg-black shadow-lg'
                      : 'bg-slate-300 text-slate-500 cursor-not-allowed shadow-none'
                  }`}
                >
                  {isLoading ? <Loader2 className="animate-spin mx-auto" /> : t('متابعة')}
                </Button>
              </form>
            )}

            {stage === 'select' && (
              <form onSubmit={handleSendChannel} className="space-y-3.5">
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-100 text-xs font-bold">
                  <span className="text-slate-500">{t('الحساب المحدد')}:</span>
                  <span className="font-mono font-black text-slate-800 truncate" dir="ltr">
                    {maskedEmail || maskedPhone}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setStage('identify');
                      setOtpChannel(null);
                      setError('');
                      clearRecaptchaVerifier();
                    }}
                    className="text-indigo-600 hover:underline font-black shrink-0"
                  >
                    {t('تغيير')}
                  </button>
                </div>

                <div className="space-y-2.5">
                  {channelOptions.map((option) => {
                    const isSelected = otpChannel === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => {
                          setOtpChannel(option.id);
                          setError('');
                          clearRecaptchaVerifier();
                        }}
                        className={`w-full flex items-center justify-between gap-3 px-4 py-3.5 rounded-2xl border transition-all text-start ${
                          isSelected
                            ? `${option.activeClass} shadow-xs`
                            : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:bg-slate-100/70'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                              isSelected
                                ? option.badgeClass
                                : 'border-slate-300 bg-white text-transparent'
                            }`}
                          >
                            <Check size={12} strokeWidth={3} />
                          </span>
                          <span className="text-slate-600 shrink-0">{option.icon}</span>
                          <span className="text-xs sm:text-sm font-black leading-snug">
                            {option.title}
                          </span>
                        </div>

                        <span
                          dir="ltr"
                          className="font-mono text-xs font-bold text-slate-600 shrink-0"
                        >
                          {option.maskedValue}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {resendCooldown > 0 && (
                  <p className="text-center text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-xl py-2 px-3 leading-relaxed">
                    {t('يرجى الانتظار')} <span className="font-mono font-black">{resendCooldown}</span>{' '}
                    {t('ثانية قبل طلب رمز جديد')}
                  </p>
                )}

                <Button
                  type="submit"
                  disabled={!isSendReady}
                  className={`w-full py-5.5 rounded-2xl font-black text-base transition-all mt-1 ${
                    isSendReady
                      ? 'bg-[#0f172a] text-white hover:bg-black shadow-lg'
                      : 'bg-slate-300 text-slate-500 cursor-not-allowed shadow-none'
                  }`}
                >
                  {isLoading ? (
                    <Loader2 className="animate-spin mx-auto" />
                  ) : resendCooldown > 0 ? (
                    `${t('إعادة الإرسال بعد')} ${resendCooldown}s`
                  ) : (
                    t('إرسال')
                  )}
                </Button>
              </form>
            )}

            {stage === 'otp_verify' && (
              <form onSubmit={handleConfirmOtp} className="space-y-3.5">
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-100 text-center space-y-1">
                  <p className="text-xs font-bold text-slate-500 leading-relaxed">
                    {otpChannel === 'whatsapp'
                      ? t('تم إرسال رمز التحقق عبر واتساب إلى الرقم المسجل')
                      : t('تم إرسال رمز التحقق عبر رسالة نصية إلى الرقم المسجل')}
                  </p>
                  <p className="text-xs sm:text-sm font-black font-mono text-slate-900" dir="ltr">
                    {maskedPhone}
                  </p>
                </div>

                <Input
                  type="text"
                  inputMode="numeric"
                  placeholder={t('أدخل رمز التحقق')}
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value)}
                  className="rounded-2xl py-5.5 border-slate-100 bg-slate-50 text-center font-mono text-lg font-bold tracking-widest text-slate-900"
                  required
                />

                <Button
                  type="submit"
                  disabled={isLoading || isResending}
                  className="w-full py-5.5 rounded-2xl bg-indigo-600 font-black text-base text-white hover:bg-indigo-700 transition-all shadow-lg"
                >
                  {isLoading ? <Loader2 className="animate-spin mx-auto" /> : t('تأكيد الرمز')}
                </Button>

                <div className="flex items-center justify-center pt-0.5">
                  {resendCooldown > 0 ? (
                    <p className="text-center text-xs font-bold text-slate-500 leading-relaxed">
                      {t('إعادة الإرسال متاحة بعد')}{' '}
                      <span className="font-mono font-black text-indigo-600">{resendCooldown}</span>{' '}
                      {t('ثانية')}
                    </p>
                  ) : (
                    <button
                      type="button"
                      onClick={handleResendOtp}
                      disabled={isResending || isLoading}
                      className="inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm font-black text-indigo-600 hover:text-indigo-800 transition-colors disabled:opacity-60"
                    >
                      {isResending ? (
                        <Loader2 className="animate-spin" size={15} />
                      ) : (
                        <RotateCcw size={15} />
                      )}
                      <span>{t('إعادة إرسال رمز التحقق')}</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setStage('select');
                    setOtpInput('');
                    setError('');
                    clearRecaptchaVerifier();
                  }}
                  className="w-full text-center text-xs font-bold text-slate-400 hover:text-slate-800 transition-colors"
                >
                  {t('تغيير وسيلة الإرسال')}
                </button>
              </form>
            )}

            {stage === 'new_password' && (
              <form onSubmit={handleSaveNewPassword} className="space-y-3.5">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 bg-emerald-50 px-3.5 py-2.5 rounded-2xl border border-emerald-200 leading-relaxed">
                  <ShieldCheck size={16} className="shrink-0" />
                  <span>{t('تم التحقق يمكنك الآن تعيين كلمة المرور الجديدة')}</span>
                </div>

                <div className="relative">
                  <Input
                    type={showNewPw ? 'text' : 'password'}
                    placeholder={t('كلمة المرور الجديدة')}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className={`rounded-2xl py-5.5 border-slate-100 bg-slate-50 font-bold text-slate-900 ${
                      language === 'ar' ? 'text-right pr-4 pl-11' : 'text-left pl-4 pr-11'
                    }`}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPw(!showNewPw)}
                    className={`absolute top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-900 ${
                      language === 'ar' ? 'left-3.5' : 'right-3.5'
                    }`}
                  >
                    {showNewPw ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>

                <Input
                  type="password"
                  placeholder={t('تأكيد كلمة المرور الجديدة')}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className={`rounded-2xl py-5.5 border-slate-100 bg-slate-50 font-bold text-slate-900 ${
                    language === 'ar' ? 'text-right' : 'text-left'
                  }`}
                  required
                />

                <Button
                  type="submit"
                  disabled={isLoading}
                  className="w-full py-5.5 rounded-2xl bg-[#0f172a] font-black text-base text-white hover:bg-black transition-all shadow-lg mt-1"
                >
                  {isLoading ? <Loader2 className="animate-spin mx-auto" /> : t('حفظ كلمة المرور الجديدة')}
                </Button>
              </form>
            )}

            <button
              type="button"
              onClick={() => router.push('/login')}
              className="w-full flex items-center justify-center gap-2 text-slate-400 font-bold text-xs hover:text-slate-900 transition-colors pt-1.5"
            >
              <span className="text-blue-600 font-bold">{t('العودة لتسجيل الدخول')}</span>
              <ArrowRight size={14} />
            </button>
          </>
        )}
      </Card>
    </div>
  );
}