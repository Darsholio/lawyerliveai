'use client';

import React, { useState } from 'react';
import { auth, db } from '@/lib/firebase';
import { sendPasswordResetEmail, updatePassword } from 'firebase/auth';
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
  CheckCircle2,
  MailCheck,
  Lock,
  Eye,
  EyeOff,
  Clock,
  ShieldCheck,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLanguage } from '@/components/language-switcher';

type ChannelOption = 'email' | 'phone' | null;

const maskPhoneNumber = (rawPhone: string): string => {
  const trimmed = (rawPhone || '').trim();
  if (!trimmed) return '••••••••';
  const digitsOnly = trimmed.replace(/\D/g, '');
  if (digitsOnly.length <= 4) return '••••';
  const visibleEnd = digitsOnly.slice(-4);
  const prefix = trimmed.startsWith('+') ? '+' : '';
  const maskedCount = Math.max(4, digitsOnly.length - 4);
  return `${prefix}${'•'.repeat(maskedCount)} ${visibleEnd}`;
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

  if (digits.length === 12 && digits.startsWith('20')) {
    return `+${digits}`;
  }

  if (digits.length >= 9 && !digits.startsWith('0')) {
    return `+${digits}`;
  }

  return null;
};

const getCycleDaysByRole = (role: unknown): number => {
  return role === 'admin' ? 90 : 180;
};

export default function ForgotPassword() {
  const router = useRouter();
  const { t, language } = useLanguage();

  // تبدأ بـ null حتى تكون الدوائر فاضية ويختار المستخدم بنفسه
  const [selectedChannel, setSelectedChannel] = useState<ChannelOption>(null);
  const [stage, setStage] = useState<'select' | 'email_sent' | 'otp' | 'new_password' | 'done'>('select');

  const [emailInput, setEmailInput] = useState('');
  const [phoneMatchInput, setPhoneMatchInput] = useState('');
  const [maskedPhone, setMaskedPhone] = useState('');
  const [targetUserId, setTargetUserId] = useState('');
  const [targetUserRole, setTargetUserRole] = useState('client');
  const [resolvedEmail, setResolvedEmail] = useState('');
  const [targetPhoneE164, setTargetPhoneE164] = useState('');

  const [otpInput, setOtpInput] = useState('');

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPw, setShowNewPw] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const findUserByEmail = async (rawEmail: string) => {
    const cleanEmail = rawEmail.trim().toLowerCase();
    const usersRef = collection(db, 'users');
    const q = query(usersRef, where('email', '==', cleanEmail), limit(1));
    const snap = await getDocs(q);
    if (snap.empty) return null;
    return { id: snap.docs[0].id, data: snap.docs[0].data() };
  };

  const findUserByPhone = async (rawInput: string) => {
    const cleanInput = rawInput.trim();
    const digitsInput = normalizeDigits(cleanInput);
    const usersRef = collection(db, 'users');

    const candidates = Array.from(
      new Set([
        cleanInput,
        digitsInput,
        digitsInput.startsWith('0') ? digitsInput.slice(1) : '',
      ].filter(Boolean))
    );

    for (const candidate of candidates) {
      const q = query(usersRef, where('phoneNumber', '==', candidate), limit(1));
      const snap = await getDocs(q);
      if (!snap.empty) {
        return { id: snap.docs[0].id, data: snap.docs[0].data() };
      }
    }

    if (digitsInput.length >= 8) {
      const allSnap = await getDocs(query(usersRef, limit(200)));
      const matched = allSnap.docs.find((d) => {
        const storedDigits = normalizeDigits(String(d.data()?.phoneNumber || ''));
        return (
          storedDigits &&
          (storedDigits === digitsInput ||
            (storedDigits.length >= 9 &&
              digitsInput.length >= 9 &&
              storedDigits.endsWith(digitsInput.slice(-9))))
        );
      });
      if (matched) return { id: matched.id, data: matched.data() };
    }

    return null;
  };

  const handleChooseChannel = (channel: 'email' | 'phone') => {
    setSelectedChannel(channel);
    setError('');
    setTargetPhoneE164('');
    if (channel === 'phone' && phoneMatchInput.trim()) {
      findUserByPhone(phoneMatchInput).then((found) => {
        if (found?.data?.phoneNumber) {
          setMaskedPhone(maskPhoneNumber(String(found.data.phoneNumber)));
        }
      });
    }
  };

  const handleContinue = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!selectedChannel) {
      setError(t('اختر أولاً طريقة الاستعادة: البريد الإلكتروني أم رقم الهاتف'));
      return;
    }

    setIsLoading(true);
    try {
      // 1. حالة البريد الإلكتروني: يبعت لينك إعادة التعيين
      if (selectedChannel === 'email') {
        const cleanEmail = emailInput.trim().toLowerCase();
        const found = await findUserByEmail(cleanEmail);
        if (!found) {
          setError(t('عذراً هذا البريد غير مسجل'));
          setIsLoading(false);
          return;
        }

        const actionCodeSettings =
          typeof window !== 'undefined'
            ? {
                url: `${window.location.origin}/login`,
                handleCodeInApp: false,
              }
            : undefined;

        await sendPasswordResetEmail(auth, cleanEmail, actionCodeSettings);
        setResolvedEmail(cleanEmail);
        setStage('email_sent');
        return;
      }

      // 2. حالة رقم الهاتف: يطابق الرقم ويبعت كود التحقق OTP عبر واتساب
      const found = await findUserByPhone(phoneMatchInput);
      if (!found || !found.data?.phoneNumber) {
        setError(t('الرقم المدخل غير مطابق للرقم المسجل في حسابك'));
        setIsLoading(false);
        return;
      }

      const rawStoredPhone = String(found.data.phoneNumber).trim();
      const enteredDigits = normalizeDigits(phoneMatchInput);
      const storedDigits = normalizeDigits(rawStoredPhone);
      const isMatched =
        enteredDigits.length >= 8 &&
        (storedDigits === enteredDigits ||
          (storedDigits.length >= 9 &&
            enteredDigits.length >= 9 &&
            storedDigits.endsWith(enteredDigits.slice(-9))));

      if (!isMatched) {
        setError(t('الرقم المدخل غير مطابق للرقم المسجل في حسابك'));
        setIsLoading(false);
        return;
      }

      const e164Phone = formatToE164(rawStoredPhone);
      if (!e164Phone) {
        setError(t('صيغة رقم الهاتف المسجل غير صالحة لإرسال رمز التحقق'));
        setIsLoading(false);
        return;
      }

      const res = await fetch('/api/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: e164Phone,
          uid: found.id,
          purpose: 'forgot_password',
          language,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setError(data?.message ? t(data.message) : t('تعذر إتمام الطلب، حاول مرة أخرى'));
        return;
      }

      setTargetPhoneE164(e164Phone);
      setTargetUserId(found.id);
      setTargetUserRole(String(found.data?.userType || found.data?.role || 'client'));
      setMaskedPhone(maskPhoneNumber(rawStoredPhone));
      setResolvedEmail(String(found.data?.email || '').trim().toLowerCase());
      setStage('otp');
    } catch (err: any) {
      console.error('ForgotPassword Error:', err?.code || err);
      setError(t('تعذر إتمام الطلب، حاول مرة أخرى'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmOtp = async (e: React.FormEvent) => {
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
          uid: targetUserId || null,
          purpose: 'forgot_password',
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setError(data?.message ? t(data.message) : t('رمز التحقق غير صحيح أو منتهي الصلاحية'));
        return;
      }

      setStage('new_password');
    } catch (err: any) {
      console.error('OTP Confirm Error:', err?.code || err);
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
      const nextCycleDays = getCycleDaysByRole(targetUserRole);
      const nextDueDate = new Date(Date.now() + nextCycleDays * 24 * 60 * 60 * 1000);

      if (auth.currentUser) {
        await updatePassword(auth.currentUser, newPassword);
      }

      if (targetUserId) {
        await updateDoc(doc(db, 'users', targetUserId), {
          lastPasswordChangeAt: serverTimestamp(),
          passwordCycleDays: nextCycleDays,
          nextPasswordChangeDueAt: nextDueDate,
          passwordVerifiedChannel: 'whatsapp',
          passwordVerifiedAt: serverTimestamp(),
        });
      }

      setNewPassword('');
      setConfirmPassword('');
      setStage('done');
    } catch (err: any) {
      console.error('Save Password Error:', err?.code || err);
      if (err?.code === 'auth/requires-recent-login') {
        setError(t('لأسباب أمنية، يرجى تسجيل الدخول ثم استخدام تغيير كلمة السر من الحساب'));
      } else if (err?.code === 'auth/weak-password') {
        setError(t('كلمة المرور الجديدة ضعيفة، اختر كلمة أقوى'));
      } else {
        setError(t('تعذر تحديث كلمة المرور، حاول مرة أخرى'));
      }
    } finally {
      setIsLoading(false);
    }
  };

  const activeCycleDays = getCycleDaysByRole(targetUserRole);

  return (
    <div
      className="min-h-screen flex items-center justify-center bg-slate-50 p-4"
      dir={language === 'ar' ? 'rtl' : 'ltr'}
    >
      <Card className="p-8 sm:p-10 rounded-[2.5rem] border-none shadow-2xl max-w-md w-full bg-white text-right">
        {stage === 'email_sent' ? (
          <div className="text-center space-y-5 py-4">
            <div className="w-20 h-20 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center mx-auto border border-emerald-100">
              <MailCheck size={42} />
            </div>
            <h2 className="text-2xl font-black text-slate-900">{t('افحص بريدك')}</h2>
            <p className="text-slate-500 font-bold text-xs leading-relaxed px-2">
              {t('لقد أرسلنا رابط إعادة تعيين كلمة المرور إلى بريدك الإلكتروني')}
              <span className="text-slate-900 font-black block mt-1 font-mono" dir="ltr">
                {resolvedEmail}
              </span>
            </p>
            <Button
              onClick={() => router.push('/login')}
              className="w-full py-6 rounded-2xl bg-[#0f172a] text-white font-black hover:bg-black transition-all"
            >
              {t('العودة لتسجيل الدخول')}
            </Button>
          </div>
        ) : stage === 'done' ? (
          <div className="text-center space-y-5 py-6">
            <div className="w-20 h-20 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center mx-auto border border-emerald-100">
              <CheckCircle2 size={42} />
            </div>
            <h2 className="text-2xl font-black text-slate-900">
              {t('تم تحديث كلمة السر بنجاح')}
            </h2>
            <p className="text-slate-500 font-bold text-xs leading-relaxed px-2 flex items-center justify-center gap-1.5">
              <Clock size={14} className="text-indigo-600 shrink-0" />
              <span>
                {t('تم بدء دورة أمان جديدة لمدة')} {activeCycleDays} {t('يوم')}
              </span>
            </p>
            <Button
              onClick={() => router.push('/login')}
              className="w-full py-6 rounded-2xl bg-[#0f172a] text-white font-black hover:bg-black transition-all"
            >
              {t('العودة لتسجيل الدخول')}
            </Button>
          </div>
        ) : (
          <>
            <div className="text-center mb-6 space-y-1.5">
              <div className="w-14 h-14 bg-[#0f172a] text-white rounded-2xl flex items-center justify-center mx-auto mb-2 shadow-lg">
                <Lock size={26} />
              </div>
              <h1 className="text-2xl font-black text-slate-900">{t('نسيت كلمة السر؟')}</h1>
              <p className="text-slate-400 font-bold text-xs">
                {t('اختر طريقة الاستعادة للمتابعة')}
              </p>
            </div>

            {error && (
              <div className="bg-red-50 text-red-600 p-3.5 rounded-2xl text-xs font-bold mb-5 text-center border border-red-100">
                {error}
              </div>
            )}

            {stage === 'select' && (
              <form onSubmit={handleContinue} className="space-y-4">
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => handleChooseChannel('email')}
                    className={`w-full flex items-center justify-between px-4 py-3.5 rounded-2xl border text-xs font-black transition-all ${
                      selectedChannel === 'email'
                        ? 'border-[#0f172a] bg-slate-50 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>{t('إرسال رابط استعادة إلى البريد الإلكتروني')}</span>
                    <span
                      className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                        selectedChannel === 'email' ? 'border-[#0f172a]' : 'border-slate-300'
                      }`}
                    >
                      {selectedChannel === 'email' && (
                        <span className="w-2 h-2 rounded-full bg-[#0f172a]" />
                      )}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleChooseChannel('phone')}
                    className={`w-full flex items-center justify-between px-4 py-3.5 rounded-2xl border text-xs font-black transition-all ${
                      selectedChannel === 'phone'
                        ? 'border-[#0f172a] bg-slate-50 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>{t('إرسال كود تحقق OTP إلى رقم الهاتف')}</span>
                    <span
                      className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                        selectedChannel === 'phone' ? 'border-[#0f172a]' : 'border-slate-300'
                      }`}
                    >
                      {selectedChannel === 'phone' && (
                        <span className="w-2 h-2 rounded-full bg-[#0f172a]" />
                      )}
                    </span>
                  </button>
                </div>

                {selectedChannel === 'email' && (
                  <Input
                    type="email"
                    placeholder={t('البريد الالكتروني')}
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    className="rounded-2xl py-6 border-slate-200 bg-slate-50 text-center font-bold text-slate-900"
                    required
                  />
                )}

                {selectedChannel === 'phone' && (
                  <div className="space-y-2.5">
                    {maskedPhone && (
                      <div className="text-center text-xs font-bold text-slate-500">
                        {t('الرقم المسجل')}:{' '}
                        <span className="font-mono text-slate-800" dir="ltr">
                          {maskedPhone}
                        </span>
                      </div>
                    )}
                    <Input
                      type="tel"
                      placeholder={t('أدخل رقم الهاتف المطابق للرقم المسجل')}
                      value={phoneMatchInput}
                      onChange={(e) => setPhoneMatchInput(e.target.value)}
                      className="rounded-2xl py-6 border-slate-200 bg-slate-50 text-center font-mono text-sm font-bold text-slate-900"
                      dir="ltr"
                      required
                    />
                  </div>
                )}

                {selectedChannel && (
                  <Button
                    type="submit"
                    disabled={isLoading}
                    className="w-full py-6 rounded-2xl bg-[#0f172a] font-black text-sm text-white hover:bg-black transition-all"
                  >
                    {isLoading ? (
                      <Loader2 className="animate-spin mx-auto" />
                    ) : selectedChannel === 'email' ? (
                      t('إرسال الرابط')
                    ) : (
                      t('إرسال رمز التحقق')
                    )}
                  </Button>
                )}
              </form>
            )}

            {stage === 'otp' && (
              <form onSubmit={handleConfirmOtp} className="space-y-4">
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-100 text-center space-y-1">
                  <p className="text-xs font-bold text-slate-500">
                    {t('تم إرسال رمز التحقق إلى رقم الهاتف')}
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
                  className="rounded-2xl py-6 border-slate-200 bg-slate-50 text-center font-mono text-lg font-bold tracking-widest text-slate-900"
                  required
                />

                <Button
                  type="submit"
                  disabled={isLoading}
                  className="w-full py-6 rounded-2xl bg-[#0f172a] font-black text-sm text-white hover:bg-black transition-all"
                >
                  {isLoading ? <Loader2 className="animate-spin mx-auto" /> : t('تأكيد الرمز')}
                </Button>

                <button
                  type="button"
                  onClick={() => {
                    setStage('select');
                    setOtpInput('');
                    setError('');
                  }}
                  className="w-full text-center text-xs font-bold text-slate-400 hover:text-slate-800 pt-1"
                >
                  {t('تغيير طريقة أو بيانات التحقق')}
                </button>
              </form>
            )}

            {stage === 'new_password' && (
              <form onSubmit={handleSaveNewPassword} className="space-y-4">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 bg-emerald-50 px-3.5 py-2.5 rounded-2xl border border-emerald-200">
                  <ShieldCheck size={16} className="shrink-0" />
                  <span>{t('تم التحقق بنجاح، أدخل كلمة المرور الجديدة')}</span>
                </div>

                <div className="relative">
                  <Input
                    type={showNewPw ? 'text' : 'password'}
                    placeholder={t('كلمة المرور الجديدة')}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className={`rounded-2xl py-6 border-slate-200 bg-slate-50 font-bold text-slate-900 ${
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
                  className={`rounded-2xl py-6 border-slate-200 bg-slate-50 font-bold text-slate-900 ${
                    language === 'ar' ? 'text-right' : 'text-left'
                  }`}
                  required
                />

                <Button
                  type="submit"
                  disabled={isLoading}
                  className="w-full py-6 rounded-2xl bg-[#0f172a] font-black text-sm text-white hover:bg-black transition-all"
                >
                  {isLoading ? <Loader2 className="animate-spin mx-auto" /> : t('حفظ كلمة المرور الجديدة')}
                </Button>
              </form>
            )}

            <button
              type="button"
              onClick={() => router.push('/login')}
              className="w-full flex items-center justify-center gap-2 text-slate-400 font-bold text-xs hover:text-slate-900 transition-colors pt-5"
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