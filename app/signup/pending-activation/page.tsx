'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { auth, db } from '@/lib/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { Button } from '@/components/ui/button';
import { Input as TextInput } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { Clock, ShieldCheck, ArrowRight, Phone, Loader2 } from 'lucide-react';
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

const formatToE164 = (rawPhone: string, countryCode?: string): string | null => {
  const trimmed = (rawPhone || '').trim();
  if (trimmed.startsWith('+')) {
    const digits = trimmed.replace(/\D/g, '');
    return digits.length >= 8 ? `+${digits}` : null;
  }

  const codeDigits = (countryCode || '+20').replace(/\D/g, '');
  let numDigits = trimmed.replace(/\D/g, '');
  if (!numDigits) return null;

  if (codeDigits === '20' && numDigits.startsWith('0') && numDigits.length === 11) {
    numDigits = numDigits.slice(1);
  }

  if (numDigits.startsWith(codeDigits) && numDigits.length >= 9) {
    return `+${numDigits}`;
  }

  const combined = `${codeDigits}${numDigits}`;
  return combined.length >= 8 ? `+${combined}` : null;
};

export default function PendingActivationPage() {
  const router = useRouter();
  const { t, language, setLanguage } = useLanguage();
  const isRtl = language === 'ar';

  const [userUid, setUserUid] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<string>('client');
  const [e164Phone, setE164Phone] = useState<string>('');
  const [maskedPhone, setMaskedPhone] = useState<string>('');

  const [otpSent, setOtpSent] = useState(false);
  const [otpInput, setOtpInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) return;
      setUserUid(user.uid);
      try {
        const snap = await getDoc(doc(db, 'users', user.uid));
        if (snap.exists()) {
          const data = snap.data();
          const role = String(data?.userType || data?.role || 'client');
          setUserRole(role);
          const formatted =
            String(data?.fullPhoneE164 || '').trim() ||
            formatToE164(String(data?.phoneNumber || ''), String(data?.countryCode || '+20')) ||
            '';
          setE164Phone(formatted);
          setMaskedPhone(maskPhoneNumber(formatted || String(data?.phoneNumber || '')));
        }
      } catch (err) {
        console.error('Error loading pending user phone:', err);
      }
    });

    return () => {
      unsub();
    };
  }, []);

  const handleVerifyNow = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (!e164Phone) {
      setErrorMsg(t('لا يوجد رقم هاتف مسجل للتحقق'));
      return;
    }

    setIsSending(true);
    try {
      const res = await fetch('/api/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: e164Phone,
          uid: userUid,
          purpose: 'pending_activation',
          language,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setErrorMsg(data?.message ? t(data.message) : t('تعذر إرسال رمز التحقق حالياً، حاول مرة أخرى'));
        return;
      }

      setOtpSent(true);
      setStatusMsg(t('تم إرسال رمز التحقق إلى رقم هاتفك'));
    } catch (err) {
      console.error('Pending WhatsApp OTP send error:', err);
      setErrorMsg(t('تعذر إرسال رمز التحقق حالياً، حاول مرة أخرى'));
    } finally {
      setIsSending(false);
    }
  };

  const handleConfirmOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!e164Phone || !userUid) return;
    setIsVerifying(true);
    setErrorMsg('');
    setStatusMsg('');

    try {
      const res = await fetch('/api/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: e164Phone,
          code: otpInput.trim(),
          uid: userUid,
          purpose: 'pending_activation',
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setErrorMsg(data?.message ? t(data.message) : t('رمز التحقق غير صحيح أو منتهي الصلاحية'));
        return;
      }

      const nextStatus = userRole === 'admin' ? 'pending' : 'active';
      await updateDoc(doc(db, 'users', userUid), {
        phoneVerified: true,
        phoneVerifiedAt: serverTimestamp(),
        verificationStep: 'completed',
        accountStatus: nextStatus,
      });

      setOtpSent(false);
      setOtpInput('');
      if (nextStatus === 'active') {
        router.replace(`/${userRole}/dashboard`);
      } else {
        setStatusMsg(t('تم تأكيد رقم الهاتف بنجاح، وحسابك الآن بانتظار اعتماد الإدارة'));
      }
    } catch (err) {
      console.error('Pending OTP confirm error:', err);
      setErrorMsg(t('رمز التحقق غير صحيح أو منتهي الصلاحية'));
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4 relative" dir={isRtl ? 'rtl' : 'ltr'}>
      {/* 🌐 زر تغيير اللغة في أعلى الصفحة */}
      <div className={`absolute top-6 ${isRtl ? 'left-6 md:left-12' : 'right-6 md:right-12'} z-50`}>
        <button
          onClick={() => setLanguage(language === 'ar' ? 'en' : 'ar')}
          className="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-200 bg-white hover:bg-slate-100 transition-colors text-slate-700 shadow-sm"
          title="تغيير اللغة / Change Language"
        >
          <span>🌐</span>
          <span>{language === 'ar' ? t('English') : t('العربية')}</span>
        </button>
      </div>

      <Card className="p-8 md:p-10 rounded-[2.5rem] border-none shadow-2xl max-w-md w-full bg-white text-center space-y-6 animate-in fade-in zoom-in duration-300">
        {/* الهيدر الذي يجمع اللوجو مع عنوان التطبيق */}
        <div className="flex flex-col items-center justify-center gap-3">
          <div className="w-14 h-14 rounded-2xl overflow-hidden shadow-md bg-black border border-slate-900 p-2 flex items-center justify-center flex-shrink-0">
            <img src="/logo.jpg" alt="LawyerLive Logo" className="w-full h-full object-contain" />
          </div>

          <div className="space-y-0.5">
            <h1 className="text-3xl font-black text-slate-900 tracking-tighter italic">
              {t('محامي لايڤ AI')}
            </h1>
            <p className="text-[10px] font-bold text-indigo-600 tracking-widest uppercase">
              {t('منظومة المراجعة والأمان')}
            </p>
          </div>
        </div>

        {/* الأيقونة العائمة المبتكرة */}
        <div className="relative w-24 h-24 mx-auto flex items-center justify-center">
          <div className="absolute inset-0 rounded-full bg-amber-100/60 animate-ping opacity-30"></div>
          <div className="w-20 h-20 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 shadow-inner">
            <Clock size={38} className="animate-pulse" />
          </div>
          <div className="absolute bottom-1 right-1 bg-emerald-500 text-white p-1.5 rounded-full shadow-md">
            <ShieldCheck size={16} />
          </div>
        </div>

        {/* نصوص حالة الطلب */}
        <div className="space-y-3">
          <h2 className="text-2xl font-black text-slate-800">{t('حسابك قيد المراجعة')}</h2>
          <p className="text-xs font-bold text-slate-500 leading-relaxed px-2">
            {t('شكرًا لتسجيلك ! نعمل حاليًا على مراجعة بيانات حسابك سيتم إعلامك فور تفعيل الحساب')}
          </p>
        </div>

        {/* الرقم المقنّع وزر التحقق الآن */}
        {maskedPhone && (
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 text-right">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-black text-slate-800">
                <Phone size={15} className="text-indigo-600 shrink-0" />
                <span>{t('رقم الهاتف')}</span>
              </div>
              <span className="font-mono text-xs font-bold text-slate-700" dir="ltr">
                {maskedPhone}
              </span>
            </div>

            {errorMsg && (
              <p className="text-[11px] font-bold text-red-600 bg-red-50 p-2 rounded-xl text-center">
                {errorMsg}
              </p>
            )}

            {statusMsg && (
              <p className="text-[11px] font-bold text-emerald-700 bg-emerald-50 p-2 rounded-xl text-center">
                {statusMsg}
              </p>
            )}

            {!otpSent ? (
              <Button
                type="button"
                disabled={isSending}
                onClick={handleVerifyNow}
                className="w-full py-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs"
              >
                {isSending ? <Loader2 className="animate-spin mx-auto" size={18} /> : t('التحقق الآن')}
              </Button>
            ) : (
              <form onSubmit={handleConfirmOtp} className="space-y-2.5 pt-1">
                <TextInput
                  type="text"
                  inputMode="numeric"
                  placeholder={t('أدخل رمز التحقق')}
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value)}
                  className="rounded-xl py-5 bg-white border-slate-200 text-center font-mono text-base font-bold tracking-widest text-slate-900"
                  required
                />
                <Button
                  type="submit"
                  disabled={isVerifying}
                  className="w-full py-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs"
                >
                  {isVerifying ? <Loader2 className="animate-spin mx-auto" size={18} /> : t('تأكيد الرمز')}
                </Button>
              </form>
            )}
          </div>
        )}

        {/* تنبيه بالوقت المتوقع */}
        <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-100 text-[11px] font-bold text-amber-800 leading-normal">
          {t('قد تستغرق عملية التفعيل والمراجعة بعض الوقت  نقدر لك صبرك')}
        </div>

        {/* زر العودة للصفحة الرئيسية */}
        <Button
          onClick={() => router.push('/')}
          className="w-full py-7 rounded-2xl bg-slate-900 hover:bg-black text-white font-black text-sm transition-all shadow-lg active:scale-[0.98] flex items-center justify-center gap-2 group mt-2"
        >
          <span>{t('العودة إلى الصفحة الرئيسية')}</span>
          <ArrowRight
            size={18}
            className={`transition-transform duration-200 ${
              isRtl ? 'group-hover:-translate-x-1 rotate-180' : 'group-hover:translate-x-1'
            }`}
          />
        </Button>
      </Card>
    </div>
  );
}