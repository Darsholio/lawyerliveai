'use client';

import React, { useState, useEffect, useRef } from 'react';
import { auth, db } from '@/lib/firebase';
import {
  updatePassword,
  onAuthStateChanged,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  sendPasswordResetEmail,
  type ConfirmationResult,
} from 'firebase/auth';
import { doc, getDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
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
  ShieldCheck,
  MessageSquare,
  MessageCircle,
  Mail,
  Check,
  RotateCcw,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLanguage } from '@/components/language-switcher';

type OtpChannel = 'whatsapp' | 'sms' | 'email';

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

  // أرقام الموبايل المصرية المكونة من 11 رقماً وتبدأ بـ 01
  if (digits.length === 11 && digits.startsWith('01')) {
    return `+20${digits.slice(1)}`;
  }

  // أرقام الموبايل المصرية المكونة من 10 أرقام وتبدأ بـ 1 (مثل المخزنة كـ int64: 1110411009)
  if (digits.length === 10 && digits.startsWith('1')) {
    return `+20${digits}`;
  }

  // أرقام تبدأ بكود مصر 20 متبوعاً بـ 10 أرقام
  if (digits.length === 12 && digits.startsWith('20')) {
    return `+${digits}`;
  }

  // أي رقم دولي آخر مكتوب بأرقام فقط بدون +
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

export default function ChangePasswordPage() {
  const router = useRouter();
  const { t, language } = useLanguage();

  const recaptchaContainerRef = useRef<HTMLDivElement | null>(null);
  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);
  const smsConfirmationRef = useRef<ConfirmationResult | null>(null);
  const recaptchaCounterRef = useRef<number>(0);

  const [isAuthChecking, setIsAuthChecking] = useState(true);
  const [userUid, setUserUid] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string>('');
  const [maskedEmail, setMaskedEmail] = useState<string>('');
  const [registeredPhone, setRegisteredPhone] = useState<string>('');
  const [maskedPhone, setMaskedPhone] = useState<string>('');

  // مراحل السايكل: 'phone_match' -> 'otp_verify' -> 'new_password' (للهاتف فقط) أو 'email_link_sent' (للبريد فقط)
  const [stage, setStage] = useState<
    'phone_match' | 'otp_verify' | 'email_link_sent' | 'new_password'
  >('phone_match');
  const [otpChannel, setOtpChannel] = useState<OtpChannel | null>(null);
  const [phoneMatchInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [targetPhoneE164, setTargetPhoneE164] = useState<string>('');
  const [resendCooldown, setResendCooldown] = useState<number>(0);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPw, setShowNewPw] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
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
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        router.replace('/login');
        return;
      }

      setUserUid(user.uid);

      try {
        const userSnap = await getDoc(doc(db, 'users', user.uid));
        const data = userSnap.exists() ? userSnap.data() : undefined;

        const resolvedEmail = String(data?.email || user.email || '').trim();
        setUserEmail(resolvedEmail);
        setMaskedEmail(maskEmailAddress(resolvedEmail));

        if (data) {
          const rawPhone = resolveUserPhone(data);
          setRegisteredPhone(rawPhone);
          setMaskedPhone(maskPhoneNumber(rawPhone));
        }
      } catch (err) {
        console.error('Error loading user security profile:', err);
      } finally {
        setIsAuthChecking(false);
      }
    });

    return () => {
      unsub();
      clearRecaptchaVerifier();
    };
  }, [router]);

  const createFreshRecaptchaVerifier = (): RecaptchaVerifier => {
    clearRecaptchaVerifier();

    const hostEl = recaptchaContainerRef.current;
    if (!hostEl) {
      throw new Error('RECAPTCHA_CONTAINER_MISSING');
    }

    recaptchaCounterRef.current += 1;
    const childEl = document.createElement('div');
    childEl.id = `recaptcha-otp-slot-${recaptchaCounterRef.current}-${Date.now()}`;
    hostEl.appendChild(childEl);

    const verifier = new RecaptchaVerifier(auth, childEl, {
      size: 'invisible',
    });

    recaptchaVerifierRef.current = verifier;
    return verifier;
  };

  const dispatchOtpToChannel = async (channel: OtpChannel) => {
    if (channel === 'email') {
      const emailToUse = (userEmail || auth.currentUser?.email || '').trim();
      if (!emailToUse) {
        throw new Error(t('لا يوجد بريد إلكتروني مسجل في ملفك الشخصي'));
      }
      await sendPasswordResetEmail(auth, emailToUse);
      return;
    }

    if (!registeredPhone) {
      throw new Error(t('لا يوجد رقم هاتف مسجل في ملفك الشخصي'));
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
      return;
    }

    const res = await fetch('/api/otp/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: e164Phone,
        uid: userUid,
        purpose: 'change_password',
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
  };

  const handleOtpDispatchError = (err: any, channel: OtpChannel) => {
    console.error('ChangePassword OTP Error:', err);
    if (channel === 'email') {
      const errCode = err?.code || '';
      if (errCode === 'auth/too-many-requests') {
        setError(t('تم إيقاف إرسال رسائل البريد مؤقتاً بسبب كثرة المحاولات؛ يُرجى المحاولة بعد عدة دقائق'));
      } else {
        setError(t('تعذر إرسال رابط إعادة التعيين إلى البريد الإلكتروني'));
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
        setError(
          t(
            'تعذر إرسال الرسالة النصية حالياً من الخادم، جرّب واتساب أو البريد الإلكتروني أو أعد المحاولة'
          )
        );
      } else {
        setError(t('تعذر إرسال رمز التحقق عبر الرسالة النصية'));
      }
      return;
    }

    setError(err?.message ? t(err.message) : t('تعذر إرسال رمز التحقق'));
  };

  // الخطوة 1: إرسال رمز التحقق أو رابط إعادة التعيين حسب الاختيار (واتساب / رسالة نصية / بريد إلكتروني)
  const handleSendPhoneOtp = async (e: React.FormEvent) => {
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

    // في حال أدخل المستخدم رقماً في الحقل الاختياري، نتحقق من مطابقته فقط إذا كان غير فارغ
    if ((otpChannel === 'whatsapp' || otpChannel === 'sms') && phoneMatchInput.trim()) {
      const enteredDigits = normalizeDigits(phoneMatchInput);
      const storedDigits = normalizeDigits(registeredPhone);
      const isMatched =
        enteredDigits.length >= 8 &&
        (storedDigits === enteredDigits ||
          (storedDigits.length >= 9 &&
            enteredDigits.length >= 9 &&
            storedDigits.endsWith(enteredDigits.slice(-9))));

      if (!isMatched) {
        setError(t('الرقم المدخل غير مطابق للرقم المسجل في حسابك'));
        return;
      }
    }

    setIsLoading(true);
    try {
      await dispatchOtpToChannel(otpChannel);
      setOtpInput('');
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setStage(otpChannel === 'email' ? 'email_link_sent' : 'otp_verify');
    } catch (err: any) {
      handleOtpDispatchError(err, otpChannel);
    } finally {
      setIsLoading(false);
    }
  };

  // إعادة إرسال رمز التحقق أو رابط البريد بعد انتهاء العداد الزمني وتشغيل عداد جديد
  const handleResendOtp = async () => {
    setError('');

    if (!otpChannel || resendCooldown > 0 || isResending) {
      return;
    }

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

  // الخطوة 2: تأكيد رمز التحقق (عبر Firebase SMS أو عبر /api/otp/verify لواتساب) ثم فتح كلمة المرور الجديدة
  const handleConfirmPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpChannel || otpChannel === 'email') return;
    setIsLoading(true);
    setError('');

    try {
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
          uid: userUid,
          channel: 'whatsapp',
          purpose: 'change_password',
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setError(data?.message ? t(data.message) : t('رمز التحقق غير صحيح أو منتهي الصلاحية'));
        return;
      }

      setStage('new_password');
    } catch (err) {
      console.error('ChangePassword OTP Confirm Error:', err);
      setError(t('رمز التحقق غير صحيح أو منتهي الصلاحية'));
    } finally {
      setIsLoading(false);
    }
  };

  // الخطوة 3: حفظ كلمة المرور الجديدة بدون طلب القديمة (لتحقق واتساب أو رسالة نصية فقط)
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

    const currentUser = auth.currentUser;
    if (!currentUser) {
      setError(t('انتهت الجلسة، يرجى إعادة تسجيل الدخول'));
      return;
    }

    setIsLoading(true);
    try {
      await updatePassword(currentUser, newPassword);

      if (userUid) {
        await updateDoc(doc(db, 'users', userUid), {
          lastPasswordChangeAt: serverTimestamp(),
          passwordPhoneVerifiedAt: serverTimestamp(),
        });
      }

      setIsSuccess(true);
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      console.error('Update Password Error:', err?.code || err);
      if (err?.code === 'auth/requires-recent-login') {
        setError(t('لأسباب أمنية، يرجى إعادة تسجيل الدخول ثم المحاولة مرة أخرى'));
      } else if (err?.code === 'auth/weak-password') {
        setError(t('كلمة المرور الجديدة ضعيفة، اختر كلمة أقوى'));
      } else if (err?.code === 'auth/too-many-requests') {
        setError(t('محاولات كثيرة جداً يرجى المحاولة لاحقاً'));
      } else {
        setError(t('تعذر تحديث كلمة المرور، حاول مرة أخرى'));
      }
    } finally {
      setIsLoading(false);
    }
  };

  if (isAuthChecking) {
    return (
      <div className="min-h-dvh w-full flex items-center justify-center bg-white sm:bg-slate-50">
        <Loader2 className="animate-spin text-slate-900" size={36} />
      </div>
    );
  }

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
      className="min-h-dvh w-full flex flex-col sm:items-center sm:justify-center bg-white sm:bg-slate-50 px-0 sm:px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[calc(env(safe-area-inset-top,0px)+76px)] sm:pt-24 box-border"
    >
      <div ref={recaptchaContainerRef} className="hidden" />

      <Card className="flex-1 sm:flex-initial p-5 sm:p-8 rounded-none sm:rounded-[2.25rem] border-none shadow-none sm:shadow-2xl max-w-md w-full bg-white text-start transition-all flex flex-col justify-between gap-4 sm:my-auto">
        {!isSuccess ? (
          <>
            <div className="space-y-4">
              <div className="text-center space-y-1.5">
                <div className="w-12 h-12 sm:w-13 sm:h-13 bg-[#0f172a] text-white rounded-2xl flex items-center justify-center mx-auto mb-1.5 shadow-xl">
                  <Lock size={23} />
                </div>
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight leading-snug">
                  {t('تغيير كلمة السر')}
                </h1>
              </div>

              {/* مؤشر المراحل */}
              <div
                dir={language === 'ar' ? 'rtl' : 'ltr'}
                className="flex items-center justify-between gap-1.5 px-1"
              >
                {/* المرحلة 1 */}
                <div className="flex flex-col items-center gap-1.5 shrink-0">
                  <span
                    className={`w-4 h-4 rounded-full border-2 transition-all flex items-center justify-center ${
                      stage === 'phone_match'
                        ? 'border-slate-900 bg-slate-900'
                        : 'border-emerald-600 bg-emerald-600'
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-white" />
                  </span>
                  <span
                    className={`text-[11px] font-bold leading-tight ${
                      stage === 'phone_match' ? 'text-slate-900' : 'text-emerald-700'
                    }`}
                  >
                    {t('مطابقة الرقم')}
                  </span>
                </div>

                {/* خط موصل 1 -> 2 */}
                <div
                  className={`h-[2px] flex-1 mb-5 transition-colors ${
                    stage === 'phone_match' ? 'bg-slate-200' : 'bg-emerald-500'
                  }`}
                />

                {/* المرحلة 2 */}
                <div className="flex flex-col items-center gap-1.5 shrink-0">
                  <span
                    className={`w-4 h-4 rounded-full border-2 transition-all flex items-center justify-center ${
                      stage === 'otp_verify' || stage === 'email_link_sent'
                        ? 'border-slate-900 bg-slate-900'
                        : stage === 'new_password'
                        ? 'border-emerald-600 bg-emerald-600'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {(stage === 'otp_verify' ||
                      stage === 'email_link_sent' ||
                      stage === 'new_password') && (
                      <span className="w-1.5 h-1.5 rounded-full bg-white" />
                    )}
                  </span>
                  <span
                    className={`text-[11px] font-bold leading-tight ${
                      stage === 'otp_verify' || stage === 'email_link_sent'
                        ? 'text-slate-900'
                        : stage === 'new_password'
                        ? 'text-emerald-700'
                        : 'text-slate-400'
                    }`}
                  >
                    {otpChannel === 'email' ? t('رابط البريد') : t('كود التحقق')}
                  </span>
                </div>

                {/* خط موصل 2 -> 3 */}
                <div
                  className={`h-[2px] flex-1 mb-5 transition-colors ${
                    stage === 'new_password' ? 'bg-emerald-500' : 'bg-slate-200'
                  }`}
                />

                {/* المرحلة 3 */}
                <div className="flex flex-col items-center gap-1.5 shrink-0">
                  <span
                    className={`w-4 h-4 rounded-full border-2 transition-all flex items-center justify-center ${
                      stage === 'new_password'
                        ? 'border-slate-900 bg-slate-900'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {stage === 'new_password' && (
                      <span className="w-1.5 h-1.5 rounded-full bg-white" />
                    )}
                  </span>
                  <span
                    className={`text-[11px] font-bold leading-tight ${
                      stage === 'new_password' ? 'text-slate-900' : 'text-slate-400'
                    }`}
                  >
                    {t('كلمة سر جديدة')}
                  </span>
                </div>
              </div>

              {error && (
                <div
                  dir={language === 'ar' ? 'rtl' : 'ltr'}
                  className="bg-red-50 text-red-600 p-3 rounded-2xl text-xs font-bold border border-red-100 text-start leading-relaxed"
                >
                  {error}
                </div>
              )}

              {/* المرحلة 1: اختيارات بمربعات بجانبها وأقنعة جزئية للبيانات دون تحديد افتراضي */}
              {stage === 'phone_match' && (
                <form onSubmit={handleSendPhoneOtp} className="space-y-4">
                  <span className="block text-xs font-bold text-slate-600 px-1 text-start">
                    {t('اختر وسيلة استلام رمز التحقق')}
                  </span>

                  <div className="space-y-3">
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

              {/* مسار البريد الإلكتروني: تم إرسال الرابط إلى البريد ولا يتم فتح حقلي كلمة المرور الجديدة هنا */}
              {stage === 'email_link_sent' && (
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl bg-emerald-50/80 border border-emerald-200 text-center space-y-2">
                    <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                      <Mail size={20} />
                    </div>
                    <p className="text-xs sm:text-sm font-black text-slate-900 leading-relaxed">
                      {t('تم إرسال رابط إعادة تعيين كلمة المرور إلى بريدك الإلكتروني')}
                    </p>
                    <p className="text-xs font-black font-mono text-slate-700" dir="ltr">
                      {maskedEmail}
                    </p>
                    <p className="text-xs font-medium text-slate-600 leading-relaxed">
                      {t('يرجى فتح بريدك الإلكتروني والضغط على الرابط المرسل لإكمال تغيير كلمة المرور')}
                    </p>
                  </div>

                  <div className="flex items-center justify-center pt-1">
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
                        <span>{t('إعادة إرسال الرابط')}</span>
                      </button>
                    )}
                  </div>

                  <Button
                    type="button"
                    onClick={() => router.back()}
                    className="w-full py-5.5 rounded-2xl bg-[#0f172a] text-white font-black text-base hover:bg-black transition-all shadow-lg"
                  >
                    {t('العودة')}
                  </Button>

                  <button
                    type="button"
                    onClick={() => {
                      setStage('phone_match');
                      setError('');
                    }}
                    className="w-full text-center text-xs font-bold text-slate-400 hover:text-slate-800 transition-colors pt-1"
                  >
                    {t('تغيير وسيلة الإرسال')}
                  </button>
                </div>
              )}

              {/* المرحلة 2: إدخال رمز التحقق OTP (واتساب أو رسالة نصية فقط) */}
              {stage === 'otp_verify' && (
                <form onSubmit={handleConfirmPhoneOtp} className="space-y-4">
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-100 text-center space-y-1.5">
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

                  <div className="flex items-center justify-center pt-1">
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
                      setStage('phone_match');
                      setOtpInput('');
                      setError('');
                      clearRecaptchaVerifier();
                    }}
                    className="w-full text-center text-xs font-bold text-slate-400 hover:text-slate-800 transition-colors pt-1"
                  >
                    {t('تغيير وسيلة الإرسال')}
                  </button>
                </form>
              )}

              {/* المرحلة 3: كتابة كلمة المرور الجديدة وتأكيدها (واتساب أو رسالة نصية فقط) */}
              {stage === 'new_password' && (
                <form onSubmit={handleSaveNewPassword} className="space-y-4">
                  <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 bg-emerald-50 px-3.5 py-2.5 rounded-2xl border border-emerald-200 leading-relaxed">
                    <ShieldCheck size={16} className="shrink-0" />
                    <span>{t('تم التحقق يمكنك الآن تعيين كلمة المرور الجديدة')}</span>
                  </div>

                  {userEmail && (
                    <div className="text-xs font-bold text-slate-400 px-1 truncate text-start">
                      {t('الحساب')}: <span className="text-slate-700 font-mono">{maskedEmail}</span>
                    </div>
                  )}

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
            </div>

            <button
              type="button"
              onClick={() => router.back()}
              className="w-full flex items-center justify-center gap-2 text-slate-400 font-bold text-xs hover:text-slate-900 transition-colors pt-2"
            >
              <span className="text-blue-600 font-bold">{t('رجوع')}</span>
              <ArrowRight size={14} />
            </button>
          </>
        ) : (
          <div className="text-center space-y-4 py-4 animate-in fade-in zoom-in duration-300">
            <div className="w-16 h-16 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center mx-auto border border-emerald-100">
              <CheckCircle2 size={36} />
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-slate-900">
              {t('تم تحديث كلمة السر بنجاح')}
            </h2>
            <Button
              onClick={() => router.back()}
              className="w-full py-5.5 rounded-2xl bg-slate-900 text-white font-black hover:bg-black transition-all shadow-md"
            >
              {t('العودة')}
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}