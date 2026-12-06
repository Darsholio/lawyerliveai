'use client';

import React, { useState, useEffect } from 'react';
import { auth, db } from '@/lib/firebase';
import { updatePassword, onAuthStateChanged } from 'firebase/auth';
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
  Phone,
  ShieldCheck,
  Clock,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLanguage } from '@/components/language-switcher';

const maskPhoneNumber = (rawPhone: string): string => {
  const trimmed = (rawPhone || '').trim();
  if (!trimmed) return '••••••••';
  const digitsOnly = trimmed.replace(/\D/g, '');
  if (digitsOnly.length <= 4) return '••••';

  const prefix = trimmed.startsWith('+') ? '+' : '';
  const visibleStart = digitsOnly.slice(0, 3);
  const visibleEnd = digitsOnly.slice(-2);
  const hiddenCount = Math.max(3, digitsOnly.length - (visibleStart.length + visibleEnd.length));

  return `${prefix}${visibleStart}${'•'.repeat(hiddenCount)}${visibleEnd}`;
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

const getCycleDaysByRole = (role: unknown): number => {
  return role === 'admin' ? 90 : 180;
};

export default function ChangePasswordPage() {
  const router = useRouter();
  const { t, language } = useLanguage();

  const [isAuthChecking, setIsAuthChecking] = useState(true);
  const [userUid, setUserUid] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string>('');
  const [userRole, setUserRole] = useState<string>('client');
  const [registeredPhone, setRegisteredPhone] = useState<string>('');
  const [maskedPhone, setMaskedPhone] = useState<string>('');
  const [cycleDays, setCycleDays] = useState<number>(180);
  const [daysRemaining, setDaysRemaining] = useState<number | null>(null);

  // مراحل السايكل: 'phone_match' -> 'otp_verify' -> 'new_password'
  const [stage, setStage] = useState<'phone_match' | 'otp_verify' | 'new_password'>('phone_match');
  const [phoneMatchInput, setPhoneMatchInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [targetPhoneE164, setTargetPhoneE164] = useState<string>('');

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPw, setShowNewPw] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        router.replace('/login');
        return;
      }

      setUserUid(user.uid);
      setUserEmail(user.email || '');

      try {
        const userSnap = await getDoc(doc(db, 'users', user.uid));
        if (userSnap.exists()) {
          const data = userSnap.data();
          const role = String(data?.userType || data?.role || 'client');
          const requiredCycle = getCycleDaysByRole(role);
          setUserRole(role);
          setCycleDays(requiredCycle);

          const rawPhone = String(data?.phoneNumber || '').trim();
          setRegisteredPhone(rawPhone);
          setMaskedPhone(maskPhoneNumber(rawPhone));

          const lastChangedRaw = data?.lastPasswordChangeAt?.toDate
            ? data.lastPasswordChangeAt.toDate()
            : data?.lastPasswordChangeAt
            ? new Date(data.lastPasswordChangeAt)
            : null;

          if (lastChangedRaw && !Number.isNaN(lastChangedRaw.getTime())) {
            const elapsedDays = Math.floor(
              (Date.now() - lastChangedRaw.getTime()) / (1000 * 60 * 60 * 24)
            );
            setDaysRemaining(requiredCycle - elapsedDays);
          } else {
            setDaysRemaining(0);
          }
        }
      } catch (err) {
        console.error('Error loading user security profile:', err);
      } finally {
        setIsAuthChecking(false);
      }
    });

    return () => {
      unsub();
    };
  }, [router]);

  // الخطوة 1: مطابقة رقم الهاتف المسجل في جدول users وإرسال رمز التحقق عبر واتساب
  const handleSendPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!registeredPhone) {
      setError(t('لا يوجد رقم هاتف مسجل في ملفك الشخصي'));
      return;
    }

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

    const e164Phone = formatToE164(registeredPhone);
    if (!e164Phone) {
      setError(t('صيغة رقم الهاتف المسجل غير صالحة لإرسال رمز التحقق'));
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch('/api/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: e164Phone,
          uid: userUid,
          purpose: 'change_password',
          language,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setError(data?.message ? t(data.message) : t('تعذر إرسال رمز التحقق'));
        return;
      }

      setTargetPhoneE164(e164Phone);
      setStage('otp_verify');
    } catch (err) {
      console.error('ChangePassword WhatsApp OTP Error:', err);
      setError(t('تعذر إرسال رمز التحقق'));
    } finally {
      setIsLoading(false);
    }
  };

  // الخطوة 2: تأكيد رمز التحقق من السيرفر وفتح مرحلة إدخال كلمة المرور الجديدة فقط
  const handleConfirmPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetPhoneE164) return;
    setIsLoading(true);
    setError('');

    try {
      const res = await fetch('/api/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: targetPhoneE164,
          code: otpInput.trim(),
          uid: userUid,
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

  // الخطوة 3: حفظ كلمة المرور الجديدة بدون طلب القديمة وتحديث دورة الأمان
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

      const nextCycleDays = getCycleDaysByRole(userRole);
      const nextDueDate = new Date(Date.now() + nextCycleDays * 24 * 60 * 60 * 1000);

      if (userUid) {
        await updateDoc(doc(db, 'users', userUid), {
          lastPasswordChangeAt: serverTimestamp(),
          passwordCycleDays: nextCycleDays,
          nextPasswordChangeDueAt: nextDueDate,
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
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <Loader2 className="animate-spin text-slate-900" size={36} />
      </div>
    );
  }

  return (
    <div
      className="min-h-screen flex items-center justify-center bg-slate-50 p-4"
      dir={language === 'ar' ? 'rtl' : 'ltr'}
    >
      <Card className="p-8 sm:p-10 rounded-[2.5rem] border-none shadow-2xl max-w-md w-full bg-white text-right transition-all">
        {!isSuccess ? (
          <>
            <div className="text-center mb-6 space-y-2">
              <div className="w-16 h-16 bg-[#0f172a] text-white rounded-3xl flex items-center justify-center mx-auto mb-3 shadow-xl">
                <Lock size={30} />
              </div>
              <h1 className="text-2xl font-black text-slate-900 tracking-tight">
                {t('تغيير كلمة السر')}
              </h1>
              <p className="text-slate-400 font-bold text-[11px]">
                {t('دورة الأمان المقررة لحسابك')}:{' '}
                <span className="text-slate-700 font-black">{cycleDays}</span> {t('يوم')}
                {typeof daysRemaining === 'number' && (
                  <span className="block mt-1 text-indigo-600">
                    {daysRemaining <= 0
                      ? t('حان موعد تجديد كلمة المرور الآن')
                      : `${t('المتبقي في الدورة الحالية')}: ${daysRemaining} ${t('يوم')}`}
                  </span>
                )}
              </p>
            </div>

            {/* مؤشر المراحل */}
            <div
              dir={language === 'ar' ? 'rtl' : 'ltr'}
              className="flex items-center justify-between gap-1 mb-6 px-1"
            >
              {/* المرحلة 1 */}
              <div className="flex flex-col items-center gap-1.5 shrink-0">
                <span
                  className={`w-3.5 h-3.5 rounded-full border-2 transition-all flex items-center justify-center ${
                    stage === 'phone_match'
                      ? 'border-slate-900 bg-slate-900'
                      : 'border-emerald-600 bg-emerald-600'
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-white" />
                </span>
                <span
                  className={`text-[10px] font-bold whitespace-nowrap ${
                    stage === 'phone_match' ? 'text-slate-900' : 'text-emerald-700'
                  }`}
                >
                  {t('مطابقة الرقم')}
                </span>
              </div>

              {/* خط موصل 1 -> 2 */}
              <div
                className={`h-[2px] flex-1 mb-4 transition-colors ${
                  stage === 'phone_match' ? 'bg-slate-200' : 'bg-emerald-500'
                }`}
              />

              {/* المرحلة 2 */}
              <div className="flex flex-col items-center gap-1.5 shrink-0">
                <span
                  className={`w-3.5 h-3.5 rounded-full border-2 transition-all flex items-center justify-center ${
                    stage === 'otp_verify'
                      ? 'border-slate-900 bg-slate-900'
                      : stage === 'new_password'
                      ? 'border-emerald-600 bg-emerald-600'
                      : 'border-slate-300 bg-white'
                  }`}
                >
                  {(stage === 'otp_verify' || stage === 'new_password') && (
                    <span className="w-1.5 h-1.5 rounded-full bg-white" />
                  )}
                </span>
                <span
                  className={`text-[10px] font-bold whitespace-nowrap ${
                    stage === 'otp_verify'
                      ? 'text-slate-900'
                      : stage === 'new_password'
                      ? 'text-emerald-700'
                      : 'text-slate-400'
                  }`}
                >
                  {t('كود التحقق')}
                </span>
              </div>

              {/* خط موصل 2 -> 3 */}
              <div
                className={`h-[2px] flex-1 mb-4 transition-colors ${
                  stage === 'new_password' ? 'bg-emerald-500' : 'bg-slate-200'
                }`}
              />

              {/* المرحلة 3 */}
              <div className="flex flex-col items-center gap-1.5 shrink-0">
                <span
                  className={`w-3.5 h-3.5 rounded-full border-2 transition-all flex items-center justify-center ${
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
                  className={`text-[10px] font-bold whitespace-nowrap ${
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
                className={`bg-red-50 text-red-600 p-4 rounded-2xl text-[11px] font-bold mb-5 border border-red-100 ${
                  language === 'ar' ? 'text-right' : 'text-left'
                }`}
              >
                {error}
              </div>
            )}

            {/* المرحلة 1: مطابقة الرقم المقنّع وإرسال الكود */}
            {stage === 'phone_match' && (
              <form onSubmit={handleSendPhoneOtp} className="space-y-5">
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-100 space-y-2">
                  <div
                    className={`flex items-center justify-between gap-2 ${
                      language === 'ar' ? 'flex-row' : 'flex-row-reverse'
                    }`}
                  >
                    <div
                      className={`flex items-center gap-2 text-xs font-black text-slate-800 ${
                        language === 'ar' ? 'flex-row' : 'flex-row-reverse'
                      }`}
                    >
                      <Phone size={15} className="text-indigo-600 shrink-0" />
                      <span>{t('الرقم المسجل في حسابك')}</span>
                    </div>
                    <span className="font-mono text-xs font-bold text-slate-700" dir="ltr">
                      {maskedPhone}
                    </span>
                  </div>
                </div>

                <Input
                  type="tel"
                  placeholder={t('أدخل رقم الهاتف المسجل')}
                  value={phoneMatchInput}
                  onChange={(e) => setPhoneMatchInput(e.target.value)}
                  className="rounded-2xl py-7 border-slate-100 bg-slate-50 text-center text-sm font-medium text-slate-900 placeholder:font-normal placeholder:text-slate-400/75"
                  dir="ltr"
                  required
                />

                <Button
                  type="submit"
                  disabled={isLoading}
                  className="w-full py-7 rounded-2xl bg-[#0f172a] font-black text-base text-white hover:bg-black transition-all shadow-lg"
                >
                  {isLoading ? <Loader2 className="animate-spin mx-auto" /> : t('إرسال رمز التحقق')}
                </Button>
              </form>
            )}

            {/* المرحلة 2: إدخال رمز التحقق OTP */}
            {stage === 'otp_verify' && (
              <form onSubmit={handleConfirmPhoneOtp} className="space-y-5">
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-100 text-center space-y-1">
                  <p className="text-[11px] font-bold text-slate-500">
                    {t('تم إرسال رمز التحقق إلى الرقم المسجل')}
                  </p>
                  <p className="text-xs font-black font-mono text-slate-900" dir="ltr">
                    {maskedPhone}
                  </p>
                </div>

                <Input
                  type="text"
                  inputMode="numeric"
                  placeholder={t('أدخل رمز التحقق')}
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value)}
                  className="rounded-2xl py-7 border-slate-100 bg-slate-50 text-center font-mono text-lg font-bold tracking-widest text-slate-900"
                  required
                />

                <Button
                  type="submit"
                  disabled={isLoading}
                  className="w-full py-7 rounded-2xl bg-indigo-600 font-black text-base text-white hover:bg-indigo-700 transition-all shadow-lg"
                >
                  {isLoading ? <Loader2 className="animate-spin mx-auto" /> : t('تأكيد الرمز')}
                </Button>

                <button
                  type="button"
                  onClick={() => {
                    setStage('phone_match');
                    setOtpInput('');
                    setError('');
                  }}
                  className="w-full text-center text-xs font-bold text-slate-400 hover:text-slate-800 transition-colors"
                >
                  {t('رقم الهاتف')}
                </button>
              </form>
            )}

            {/* المرحلة 3: كتابة كلمة المرور الجديدة وتأكيدها بدون طلب القديمة */}
            {stage === 'new_password' && (
              <form onSubmit={handleSaveNewPassword} className="space-y-4">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 bg-emerald-50 px-3.5 py-2.5 rounded-2xl border border-emerald-200">
                  <ShieldCheck size={16} className="shrink-0" />
                  <span>{t('تم التحقق يمكنك الآن تعيين كلمة المرور الجديدة')}</span>
                </div>

                {userEmail && (
                  <div className="text-[11px] font-bold text-slate-400 px-1">
                    {t('الحساب')}: <span className="text-slate-700 font-mono">{userEmail}</span>
                  </div>
                )}

                <div className="relative">
                  <Input
                    type={showNewPw ? 'text' : 'password'}
                    placeholder={t('كلمة المرور الجديدة')}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className={`rounded-2xl py-6 border-slate-100 bg-slate-50 font-bold text-slate-900 ${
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
                  className={`rounded-2xl py-6 border-slate-100 bg-slate-50 font-bold text-slate-900 ${
                    language === 'ar' ? 'text-right' : 'text-left'
                  }`}
                  required
                />

                <Button
                  type="submit"
                  disabled={isLoading}
                  className="w-full py-7 rounded-2xl bg-[#0f172a] font-black text-base text-white hover:bg-black transition-all shadow-lg mt-2"
                >
                  {isLoading ? <Loader2 className="animate-spin mx-auto" /> : t('حفظ كلمة المرور الجديدة')}
                </Button>
              </form>
            )}

            <button
              type="button"
              onClick={() => router.back()}
              className="w-full flex items-center justify-center gap-2 text-slate-400 font-bold text-xs hover:text-slate-900 transition-colors pt-5"
            >
              <span className="text-blue-600 font-bold">{t('رجوع')}</span>
              <ArrowRight size={14} />
            </button>
          </>
        ) : (
          <div className="text-center space-y-5 py-6 animate-in fade-in zoom-in duration-300">
            <div className="w-20 h-20 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center mx-auto border border-emerald-100">
              <CheckCircle2 size={42} />
            </div>
            <h2 className="text-2xl font-black text-slate-900">
              {t('تم تحديث كلمة السر بنجاح')}
            </h2>
            <p className="text-slate-500 font-bold text-xs leading-relaxed px-2 flex items-center justify-center gap-1.5">
              <Clock size={14} className="text-indigo-600 shrink-0" />
              <span>
                {t('تم بدء دورة أمان جديدة لمدة')} {cycleDays} {t('يوم')}
              </span>
            </p>
            <Button
              onClick={() => router.back()}
              className="w-full py-7 rounded-2xl bg-slate-900 text-white font-black hover:bg-black transition-all shadow-md"
            >
              {t('العودة')}
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}