'use client';

import React, { useState, Suspense, useEffect, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { auth, db } from '@/lib/firebase';
import {
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  type ConfirmationResult,
} from 'firebase/auth';
import {
  doc,
  setDoc,
  addDoc,
  collection,
  serverTimestamp,
  query,
  where,
  getDocs,
  getDoc,
  updateDoc,
} from 'firebase/firestore';
import PhoneInput from 'react-phone-input-2';
import 'react-phone-input-2/lib/style.css';
import {
  Loader2,
  ShieldCheck,
  Phone,
  Eye,
  EyeOff,
  MessageCircle,
  MessageSquare,
} from 'lucide-react';
import { useLanguage } from '@/components/language-switcher';

type VerificationMethod = 'whatsapp' | 'sms';

const ATTORNEY_DEV_LOGO_SRC = '/Attorney-Developer-logo-black&white.png';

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

const formatFullPhoneE164 = (countryCode: string, phoneNumber: string): string | null => {
  const codeDigits = (countryCode || '').replace(/\D/g, '');
  let numDigits = (phoneNumber || '').replace(/\D/g, '');
  if (!codeDigits || !numDigits) return null;

  if (codeDigits === '20') {
    if (numDigits.startsWith('20') && numDigits.length > 10) {
      numDigits = numDigits.slice(2);
    }
    if (numDigits.startsWith('0') && numDigits.length === 11) {
      numDigits = numDigits.slice(1);
    }
    // أرقام الموبايل في مصر 10 أرقام بعد كود 20 وتبدأ بـ 1
    if (!/^1\d{9}$/.test(numDigits)) {
      return null;
    }
    return `+20${numDigits}`;
  }

  if (numDigits.startsWith(codeDigits) && numDigits.length > 6) {
    numDigits = numDigits.slice(codeDigits.length);
  }

  // لأي دولة أخرى: اشتراط رقم محلي منطقي (من 6 إلى 14 رقماً)
  if (!/^\d{6,14}$/.test(numDigits)) {
    return null;
  }

  return `+${codeDigits}${numDigits}`;
};

function SignupForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialRole = searchParams.get('role') || '';
  const [showPassword, setShowPassword] = useState(false);
  const { t, language, setLanguage } = useLanguage();
  const isRtl = language === 'ar';

  const recaptchaContainerRef = useRef<HTMLDivElement | null>(null);
  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);
  const smsConfirmationRef = useRef<ConfirmationResult | null>(null);
  const recaptchaCounterRef = useRef<number>(0);

  const [selectedRole, setSelectedRole] = useState<string>(initialRole);

  // إعداد تفعيل التحقق من لوحة المستشار + اختيار فاضي افتراضياً بين واتساب ورسالة نصية
  const [verificationEnabled, setVerificationEnabled] = useState<boolean>(true);
  const [selectedVerificationMethod, setSelectedVerificationMethod] =
    useState<VerificationMethod | null>(null);

  const [formData, setFormData] = useState({
    fullName: '',
    nationalId: '',
    countryCode: '+20',
    phoneNumber: '',
    email: '',
    password: '',
    barId: '',
    specialization: '',
  });

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [isEgypt, setIsEgypt] = useState(true);
  const [agreed, setAgreed] = useState(false);
  const [phoneFocused, setPhoneFocused] = useState(false);

  // خطوة التحقق من رقم التليفون بعد إنشاء الحساب
  const [createdUserUid, setCreatedUserUid] = useState<string | null>(null);
  const [fullPhoneDisplay, setFullPhoneDisplay] = useState<string>('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpInput, setOtpInput] = useState('');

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
    let active = true;
    const loadVerificationConfig = async () => {
      try {
        const configSnap = await getDoc(doc(db, 'settings', 'global_config'));
        if (active && configSnap.exists()) {
          setVerificationEnabled(configSnap.data()?.whatsappOtpEnabled !== false);
        }
      } catch {
        // الافتراضي مفعّل
      }
    };
    loadVerificationConfig();

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(async (pos) => {
        try {
          const response = await fetch(
            `https://maps.googleapis.com/maps/api/geocode/json?latlng=${pos.coords.latitude},${pos.coords.longitude}&key=${process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY}`
          );
          const data = await response.json();
          const country = data.results.find((r: any) => r.types.includes('country'));
          if (country?.address_components[0].short_name !== 'EG') {
            setIsEgypt(false);
          }
        } catch {
          console.log('Location check skipped or failed');
        }
      });
    }

    return () => {
      active = false;
      clearRecaptchaVerifier();
    };
  }, []);

  const createFreshRecaptchaVerifier = (): RecaptchaVerifier => {
    clearRecaptchaVerifier();
    const hostEl = recaptchaContainerRef.current;
    if (!hostEl) {
      throw new Error('RECAPTCHA_CONTAINER_MISSING');
    }
    recaptchaCounterRef.current += 1;
    const childEl = document.createElement('div');
    childEl.id = `recaptcha-signup-slot-${recaptchaCounterRef.current}-${Date.now()}`;
    hostEl.appendChild(childEl);

    const verifier = new RecaptchaVerifier(auth, childEl, {
      size: 'invisible',
    });
    recaptchaVerifierRef.current = verifier;
    return verifier;
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    if (name === 'nationalId' && isEgypt) {
      const onlyNums = value.replace(/[^0-9]/g, '');
      if (onlyNums.length <= 14) {
        setFormData({ ...formData, [name]: onlyNums });
      }
      return;
    }
    setFormData({ ...formData, [name]: value });
  };

  const sendOtpToRegisteredPhone = async (
    e164Phone: string,
    uid?: string | null,
    methodOverride?: VerificationMethod | null
  ) => {
    const method = methodOverride ?? selectedVerificationMethod ?? 'whatsapp';
    setIsLoading(true);
    setError('');
    try {
      if (method === 'sms') {
        const appVerifier = createFreshRecaptchaVerifier();
        const confirmation = await signInWithPhoneNumber(auth, e164Phone, appVerifier);
        smsConfirmationRef.current = confirmation;
        setOtpSent(true);
        return;
      }

      const res = await fetch('/api/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: e164Phone,
          uid: uid ?? createdUserUid ?? null,
          purpose: 'signup',
          channel: 'whatsapp',
          language,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setError(data?.message ? t(data.message) : t('تعذر إرسال رمز التحقق للرقم المسجل'));
        return;
      }

      setOtpSent(true);
    } catch (err: any) {
      console.error('Signup OTP Error:', err);
      if (method === 'sms') {
        clearRecaptchaVerifier();
        if (err?.code === 'auth/too-many-requests') {
          setError(t('تم تجاوز الحد المسموح لطلبات الرسائل النصية، يرجى الانتظار قليلاً'));
        } else {
          setError(t('تعذر إرسال رمز التحقق للرقم المسجل'));
        }
      } else {
        setError(t('تعذر إرسال رمز التحقق للرقم المسجل'));
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!selectedRole) {
      setError(t('يرجى اختيار نوع الحساب أولاً'));
      return;
    }

    // --- التحقق من إعداد التحقق من لوحة المستشار ---
    let whatsappOtpEnabled = verificationEnabled;
    try {
      const configSnap = await getDoc(doc(db, 'settings', 'global_config'));
      if (configSnap.exists()) {
        whatsappOtpEnabled = configSnap.data()?.whatsappOtpEnabled !== false;
        setVerificationEnabled(whatsappOtpEnabled);
      }
    } catch (cfgErr) {
      console.error('Error reading whatsappOtpEnabled config:', cfgErr);
    }

    if (whatsappOtpEnabled && !selectedVerificationMethod) {
      setError(t('يرجى اختيار وسيلة التحقق: واتساب أو رسالة نصية'));
      return;
    }

    if (!agreed) {
      setError(t('يجب الموافقة على صحة البيانات وشروط الاستخدام'));
      return;
    }

    if (isEgypt && formData.nationalId.length !== 14) {
      setError(t('الرقم القومي 14 رقم'));
      return;
    }

    if (selectedRole === 'lawyer') {
      if (!formData.barId) {
        setError(t('يرجى إدخال رقم القيد النقابي'));
        return;
      }
      if (formData.specialization.length < 15) {
        setError(t('حد أدني 15 حرف'));
        return;
      }
    }

    const e164Phone = formatFullPhoneE164(formData.countryCode, formData.phoneNumber);
    if (!e164Phone) {
      setError(
        formData.countryCode === '+20'
          ? t('يرجى إدخال رقم هاتف مصري صحيح مكون من 11 رقم يبدأ بـ 01')
          : t('يرجى إدخال رقم هاتف صحيح')
      );
      return;
    }

    setIsLoading(true);
    setError('');

    try {
      const usersRef = collection(db, 'users');

      // --- فحص تكرار البيانات وفحص الحظر ---
      const qNat = query(usersRef, where('nationalId', '==', formData.nationalId));
      const snapNat = await getDocs(qNat);
      if (!snapNat.empty) {
        const userData = snapNat.docs[0].data();
        if (userData.accountStatus === 'blocked') {
          throw new Error(t('بسبب مخالفات سابقة هذا الحساب محظور نهائياً'));
        }
        throw new Error(t('الرقم القومي أو جواز السفر مسجل مسبقاً'));
      }

      const qPhone = query(usersRef, where('phoneNumber', '==', e164Phone));
      const snapPhone = await getDocs(qPhone);
      if (!snapPhone.empty) {
        throw new Error(t('رقم الهاتف  مسجل مسبقاً'));
      }

      if (selectedRole === 'lawyer') {
        const qBar = query(usersRef, where('barId', '==', formData.barId));
        const snapBar = await getDocs(qBar);
        if (!snapBar.empty) {
          throw new Error(t('رقم القيد النقابي مسجل بالفعل'));
        }
      }

      // --- إنشاء الحساب بحالة pending_activation حتى يتم التحقق من التليفون ---
      const userCredential = await createUserWithEmailAndPassword(auth, formData.email, formData.password);
      const user = userCredential.user;

      await updateProfile(user, { displayName: formData.fullName });

      const userDoc = {
        id: user.uid,
        fullName: formData.fullName,
        email: formData.email,
        countryCode: formData.countryCode,
        phoneNumber: e164Phone,
        fullPhoneE164: e164Phone,
        phoneVerified: false,
        verificationStep: 'phone',
        nationalId: formData.nationalId,
        userType: selectedRole,
        country: isEgypt ? 'EG' : 'Other',
        accountStatus: 'pending_activation',
        createdAt: serverTimestamp(),
        agreedToTerms: true,
        ...(selectedRole === 'lawyer' && {
          barId: formData.barId,
          licenseNumber: formData.barId,
          specialization: formData.specialization,
        }),
      };

      await setDoc(doc(db, 'users', user.uid), userDoc);

      // --- إرسال الإشعارات بناءً على نوع الحساب ---
      if (selectedRole === 'admin') {
        await addDoc(collection(db, 'notifications'), {
          userId: 'XHRJQedcrcVNpSHGCwUWiCwlQdq2',
          title: t('🔔 طلب تسجيل حساب مدير '),
          message: `New Admin Registration Request for ${formData.fullName}: please approve or decline admin account signup`,
          createdAt: serverTimestamp(),
          type: 'admin_signup_request',
          targetUserId: user.uid,
          userType: 'admin',
        });
      } else {
        await addDoc(collection(db, 'notifications'), {
          userId: 'XHRJQedcrcVNpSHGCwUWiCwlQdq2',
          title: t('🔔 تسجيل مستخدم جديد'),
          isRead: false,
          message: `${t('انضم إلينا الآن')} ${formData.fullName} ${t('بصفة')} [${
            selectedRole === 'lawyer' ? t('محامي') : t('عميل')
          }].`,
          imageUrl:
            'https://firebasestorage.googleapis.com/v0/b/studio-4874747706-60478.firebasestorage.app/o/Notification%20icons%2F1789238945154%20(2).png?alt=media&token=d2e545c4-5b64-453c-ac00-fb4ccf8e93f9',
          createdAt: serverTimestamp(),
          type: 'new_user_alert',
          userType: selectedRole,
        });
      }

      if (!whatsappOtpEnabled) {
        const nextStatus = selectedRole === 'admin' ? 'pending' : 'active';
        await updateDoc(doc(db, 'users', user.uid), {
          phoneVerified: false,
          verificationStep: 'completed',
          accountStatus: nextStatus,
        });

        if (selectedRole === 'admin' || nextStatus === 'pending') {
          await signOut(auth);
          router.push('/signup/pending-activation');
        } else {
          router.push(`/${selectedRole}/dashboard`);
        }
        return;
      }

      // --- الانتقال داخل نفس الصفحة لخطوة التحقق من رقم التليفون وإرسال الكود حسب الاختيار ---
      setCreatedUserUid(user.uid);
      setFullPhoneDisplay(e164Phone);
      await sendOtpToRegisteredPhone(e164Phone, user.uid, selectedVerificationMethod);
    } catch (err: any) {
      if (err.code === 'auth/email-already-in-use') {
        setError(t('هذا البريد الإلكتروني مسجل بالفعل'));
      } else {
        setError(err.message || t('حدث خطأ أثناء التسجيل تأكد من البيانات'));
      }
      setIsLoading(false);
    }
  };

  const handleConfirmSignupOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullPhoneDisplay || !createdUserUid) return;

    setIsLoading(true);
    setError('');
    try {
      if (selectedVerificationMethod === 'sms') {
        const confirmation = smsConfirmationRef.current;
        if (!confirmation) {
          setError(t('انتهت جلسة رمز التحقق، يرجى إعادة إرسال الرمز'));
          return;
        }
        await confirmation.confirm(otpInput.trim());
      } else {
        const res = await fetch('/api/otp/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: fullPhoneDisplay,
            code: otpInput.trim(),
            uid: createdUserUid,
            purpose: 'signup',
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          setError(data?.message ? t(data.message) : t('رمز التحقق غير صحيح أو منتهي الصلاحية'));
          return;
        }
      }

      const nextStatus = selectedRole === 'admin' ? 'pending' : 'active';
      await updateDoc(doc(db, 'users', createdUserUid), {
        phoneVerified: true,
        phoneVerifiedAt: serverTimestamp(),
        verificationStep: 'completed',
        accountStatus: nextStatus,
      });

      if (selectedRole === 'admin' || nextStatus === 'pending') {
        await signOut(auth);
        router.push('/signup/pending-activation');
      } else {
        router.push(`/${selectedRole}/dashboard`);
      }
    } catch (err: any) {
      console.error('Signup OTP Confirm Error:', err?.code || err);
      setError(t('رمز التحقق غير صحيح أو منتهي الصلاحية'));
    } finally {
      setIsLoading(false);
    }
  };

  const canSubmitSignup =
    Boolean(selectedRole) &&
    agreed &&
    (!verificationEnabled || Boolean(selectedVerificationMethod)) &&
    !isLoading;

  return (
    <div
      className="min-h-dvh w-full overflow-y-auto flex items-center justify-center bg-slate-50 px-4 sm:px-6 pb-8 pt-[calc(env(safe-area-inset-top,0px)+28px)] sm:pt-[6rem] relative box-border"
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      <div ref={recaptchaContainerRef} className="hidden" />

      {/* 🌐 زر تغيير اللغة المحدد أعلى الصفحة */}
      <div
        className={`fixed top-[calc(env(safe-area-inset-top,0px)+10px)] sm:top-4 ${
          isRtl ? 'left-4 sm:left-10' : 'right-4 sm:right-10'
        } z-40`}
      >
        <button
          type="button"
          onClick={() => setLanguage(language === 'ar' ? 'en' : 'ar')}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs sm:text-sm font-medium rounded-xl border border-slate-200 bg-white hover:bg-slate-100 transition-colors text-slate-700 shadow-xs shrink-0"
          title="تغيير اللغة / Change Language"
        >
          <span>🌐</span>
          <span>{language === 'ar' ? t('English') : t('العربية')}</span>
        </button>
      </div>

      <div
        className={`bg-white px-6 sm:px-9 pb-6 sm:pb-9 pt-4 sm:pt-6 rounded-[2.5rem] shadow-xl max-w-md w-full space-y-5 my-auto ${
          isRtl ? 'text-right' : 'text-left'
        }`}
        dir={isRtl ? 'rtl' : 'ltr'}
      >
        <div className="text-center space-y-1.5">
          <img
            src={ATTORNEY_DEV_LOGO_SRC}
            alt="Attorney Developer"
            className="h-16 sm:h-20 w-auto max-w-[180px] object-contain mx-auto mb-0.5"
          />
          <h2 className="text-2xl font-black text-slate-800 tracking-tight">{t('محامي لايڤ AI')}</h2>
          <p className="text-slate-500 font-bold text-xs leading-relaxed">
            {createdUserUid
              ? t('التحقق من رقم الهاتف لتفعيل الحساب')
              : selectedRole === 'lawyer'
              ? t('إنشاء حساب محامي جديد')
              : selectedRole === 'client'
              ? t('إنشاء حساب عميل جديد')
              : selectedRole === 'admin'
              ? t('إنشاء حساب مدير جديد')
              : t('إنشاء حساب جديد')}
          </p>
        </div>

        {error && (
          <div className="bg-red-50 text-red-600 p-3 rounded-xl text-xs font-bold text-center leading-relaxed">
            {error}
          </div>
        )}

        {createdUserUid ? (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-black text-slate-800">
                <Phone size={15} className="text-indigo-600 shrink-0" />
                <span>{t('الرقم المسجل')}</span>
              </div>
              <span className="font-mono text-xs font-bold text-slate-700" dir="ltr">
                {maskPhoneNumber(fullPhoneDisplay)}
              </span>
            </div>

            {!otpSent ? (
              <Button
                type="button"
                disabled={isLoading}
                onClick={() => sendOtpToRegisteredPhone(fullPhoneDisplay, createdUserUid)}
                className="w-full py-6 rounded-2xl bg-slate-900 text-white font-black text-sm hover:bg-black"
              >
                {isLoading ? <Loader2 className="animate-spin mx-auto" /> : t('التحقق الآن')}
              </Button>
            ) : (
              <form onSubmit={handleConfirmSignupOtp} className="space-y-4">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 bg-emerald-50 px-3.5 py-2.5 rounded-2xl border border-emerald-200 leading-relaxed">
                  <ShieldCheck size={16} className="shrink-0" />
                  <span>{t('تم إرسال رمز التحقق إلى رقم هاتفك')}</span>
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
                  className="w-full py-6 rounded-2xl bg-indigo-600 font-black text-sm text-white hover:bg-indigo-700 transition-all shadow-lg"
                >
                  {isLoading ? <Loader2 className="animate-spin mx-auto" /> : t('تأكيد الرمز')}
                </Button>

                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => sendOtpToRegisteredPhone(fullPhoneDisplay, createdUserUid)}
                  className="w-full text-center text-xs font-bold text-slate-400 hover:text-slate-800 transition-colors"
                >
                  {t('إعادة إرسال الرمز')}
                </button>
              </form>
            )}
          </div>
        ) : (
          <>
            {/* اختيارات نوع الحساب */}
            <div className="space-y-1.5">
              <label className={`block text-xs font-bold text-slate-700 ${isRtl ? 'text-right' : 'text-left'}`}>
                {t('اختر نوع الحساب')} <span className="text-red-500">*</span>
              </label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedRole('client');
                    setError('');
                  }}
                  className={`py-3 rounded-xl text-xs font-bold transition-all border ${
                    selectedRole === 'client'
                      ? 'bg-blue-600 text-white border-blue-600 shadow-md'
                      : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {t('عميل')}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedRole('lawyer');
                    setError('');
                  }}
                  className={`py-3 rounded-xl text-xs font-bold transition-all border ${
                    selectedRole === 'lawyer'
                      ? 'bg-black text-white border-black shadow-md'
                      : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {t('محامي')}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedRole('admin');
                    setError('');
                  }}
                  className={`py-3 rounded-xl text-xs font-bold transition-all border ${
                    selectedRole === 'admin'
                      ? 'bg-blue-600 text-white border-blue-600 shadow-md'
                      : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {t('مدير')}
                </button>
              </div>
            </div>

            <form onSubmit={handleSignup} className="space-y-4">
              <Input
                name="fullName"
                placeholder={t('الاسم')}
                onChange={handleChange}
                required
                className={`rounded-xl font-medium text-slate-600 placeholder:text-slate-400/75 py-6 border-slate-200 ${
                  isRtl ? 'text-right' : 'text-left'
                }`}
              />

              <div className="space-y-1">
                <Input
                  name="nationalId"
                  placeholder={isEgypt ? t('الرقم القومي 14 رقم') : t('الرقم القومي - جواز السفر')}
                  value={formData.nationalId}
                  onChange={handleChange}
                  required
                  className={`rounded-xl font-medium text-slate-600 placeholder:text-slate-400/75 py-6 border-slate-200 ${
                    isRtl ? 'text-right' : 'text-left'
                  }`}
                />
              </div>

              <div className="w-full relative" dir="ltr">
                <PhoneInput
                  country={'eg'}
                  placeholder=""
                  value={formData.phoneNumber}
                  onFocus={() => setPhoneFocused(true)}
                  onBlur={() => setPhoneFocused(false)}
                  onChange={(phone, countryData: any) => {
                    const dialCode = countryData?.dialCode || '20';
                    let localNum = phone;
                    if (localNum.startsWith(dialCode)) {
                      localNum = localNum.slice(dialCode.length);
                    }
                    setFormData({
                      ...formData,
                      countryCode: `+${dialCode}`,
                      phoneNumber: localNum,
                    });
                  }}
                  inputProps={{
                    placeholder: '',
                  }}
                  containerStyle={{ display: 'flex', gap: '8px', width: '100%' }}
                  buttonStyle={{
                    borderRadius: '0.75rem',
                    border: '1px solid #e2e8f0',
                    backgroundColor: '#ffffff',
                    height: '56px',
                    width: '56px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  inputStyle={{
                    width: '100%',
                    height: '56px',
                    borderRadius: '0.75rem',
                    border: '1px solid #e2e8f0',
                    fontSize: '15px',
                    fontWeight: '500',
                    color: '#475569',
                    backgroundColor: '#ffffff',
                    paddingLeft: '48px',
                    textAlign: 'left',
                  }}
                  dropdownStyle={{
                    borderRadius: '0.75rem',
                    boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)',
                  }}
                />
                {!formData.phoneNumber && !phoneFocused && (
                  <span
                    className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-sm font-medium text-slate-400/75"
                    style={{ left: '112px' }}
                  >
                    {t('رقم الهاتف')}
                  </span>
                )}
              </div>

              {selectedRole === 'lawyer' && (
                <>
                  <Input
                    name="barId"
                    placeholder={t('رقم القيد ')}
                    value={formData.barId}
                    onChange={handleChange}
                    required
                    className={`rounded-xl border-indigo-200 bg-indigo-50/30 font-medium text-slate-600 placeholder:text-slate-400/75 py-6 ${
                      isRtl ? 'text-right' : 'text-left'
                    }`}
                  />
                  <Textarea
                    name="specialization"
                    placeholder={t('اكتب تخصصك والخدمات التي تقدمها (حد أدنى 15 حرف)')}
                    value={formData.specialization}
                    onChange={handleChange}
                    maxLength={250}
                    required
                    className={`rounded-xl border-slate-200 font-medium text-slate-600 placeholder:text-slate-400/75 min-h-[100px] bg-white ${
                      isRtl ? 'text-right' : 'text-left'
                    }`}
                  />
                </>
              )}

              <Input
                name="email"
                type="email"
                placeholder={t('البريد الإلكتروني')}
                onChange={handleChange}
                required
                className={`rounded-xl font-medium text-slate-600 placeholder:text-slate-400/75 py-6 border-slate-200 ${
                  isRtl ? 'text-right' : 'text-left'
                }`}
              />

              <div className="relative">
                <Input
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder={t('كلمة المرور')}
                  onChange={handleChange}
                  required
                  className={`rounded-xl font-medium text-slate-600 placeholder:text-slate-400/75 py-6 border-slate-200 ${
                    isRtl ? 'text-right pr-4 pl-11' : 'text-left pl-4 pr-11'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className={`absolute top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-900 transition-colors ${
                    isRtl ? 'left-3.5' : 'right-3.5'
                  }`}
                  aria-label={showPassword ? t('إخفاء كلمة المرور') : t('إظهار كلمة المرور')}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>

              {/* اختياران مبسطان عند تفعيل التحقق (اختيار افتراضي فاضي) */}
              {verificationEnabled && (
                <div className="space-y-2 pt-1">
                  <span className="block text-xs font-bold text-slate-700">
                    {t('اختر وسيلة التحقق')} <span className="text-red-500">*</span>
                  </span>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedVerificationMethod('whatsapp');
                        setError('');
                      }}
                      className={`flex items-center justify-center gap-2 py-3 px-3 rounded-xl border text-xs font-bold transition-all ${
                        selectedVerificationMethod === 'whatsapp'
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <MessageCircle size={15} className="shrink-0" />
                      <span>{t('واتساب')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedVerificationMethod('sms');
                        setError('');
                      }}
                      className={`flex items-center justify-center gap-2 py-3 px-3 rounded-xl border text-xs font-bold transition-all ${
                        selectedVerificationMethod === 'sms'
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <MessageSquare size={15} className="shrink-0" />
                      <span>{t('رسالة نصية')}</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-start gap-3 p-3.5 bg-slate-50 rounded-2xl border border-slate-100 mt-2">
                <input
                  type="checkbox"
                  id="agreement"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                  className="mt-1 w-5 h-5 rounded border-slate-300 text-slate-900 cursor-pointer shrink-0"
                />
                <label
                  htmlFor="agreement"
                  className={`text-xs font-medium text-slate-600 leading-relaxed cursor-pointer select-none ${
                    isRtl ? 'text-right' : 'text-left'
                  }`}
                >
                  {t(
                    'أقر بصحة البيانات المدخلة وأوافق على مشاركة معلوماتي الشخصية مع تطبيق "محامي لايڤ AI" لتقديم الخدمات القانونية'
                  )}
                </label>
              </div>

              <Button
                type="submit"
                disabled={!canSubmitSignup}
                className={`w-full py-6 rounded-2xl font-black text-base sm:text-lg transition-all mt-3 ${
                  canSubmitSignup
                    ? 'bg-slate-900 text-white hover:bg-indigo-600 shadow-lg'
                    : 'bg-slate-300 text-slate-500 cursor-not-allowed shadow-none'
                }`}
              >
                {isLoading ? t('جاري إنشاء الحساب') : t('إنشاء حساب')}
              </Button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

export default function SignupClientComponent() {
  return (
    <Suspense
      fallback={
        <div className="min-h-dvh flex items-center justify-center bg-slate-50">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-black"></div>
        </div>
      }
    >
      <SignupForm />
    </Suspense>
  );
}