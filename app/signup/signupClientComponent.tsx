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
  X,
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
  const [agreedTerms, setAgreedTerms] = useState(false);
  const [showTermsDialog, setShowTermsDialog] = useState(false);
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

    if (!agreed || !agreedTerms) {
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
        agreedToTermsAt: serverTimestamp(),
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
    agreedTerms &&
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
            alt={isRtl ? 'شعار درشوليو تك - منصة محامي لايڤ AI' : 'Darsholio Tech Logo - LawyerLiveAI'}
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

              <div className="space-y-2.5 p-3.5 bg-slate-50 rounded-2xl border border-slate-100 mt-2">
                <div className="flex items-start gap-3">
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

                <div className="flex items-center gap-3 pt-2 border-t border-slate-200/70">
                  <input
                    type="checkbox"
                    id="termsAgreement"
                    checked={agreedTerms}
                    onChange={(e) => setAgreedTerms(e.target.checked)}
                    className="w-5 h-5 rounded border-slate-300 text-slate-900 cursor-pointer shrink-0"
                  />
                  <div
                    className={`text-xs font-medium text-slate-600 leading-relaxed flex flex-wrap items-center gap-1.5 ${
                      isRtl ? 'text-right' : 'text-left'
                    }`}
                  >
                    <label
                      htmlFor="termsAgreement"
                      className="cursor-pointer select-none"
                    >
                      {isRtl
                        ? 'أوافق على الشروط والأحكام'
                        : 'I agree to the Terms & Conditions'}
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowTermsDialog(true)}
                      className="text-blue-600 hover:text-blue-700 font-bold underline underline-offset-2 cursor-pointer"
                    >
                      {isRtl ? 'اضغط هنا' : 'Click here'}
                    </button>
                  </div>
                </div>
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

      {/* دايلوج الشروط والأحكام */}
      {showTermsDialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 sm:p-6 overflow-hidden"
          onClick={() => setShowTermsDialog(false)}
          dir={isRtl ? 'rtl' : 'ltr'}
        >
          <div
            className={`bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-2xl h-[82vh] max-h-[82dvh] flex flex-col overflow-hidden ${
              isRtl ? 'text-right' : 'text-left'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="bg-slate-900 text-white px-5 py-4 sm:px-7 flex items-center justify-between gap-3 shrink-0">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-amber-400 font-semibold">
                  LawyerLiveAI
                </p>
                <h3 className="text-lg sm:text-xl font-bold">
                  {isRtl ? 'الشروط والأحكام' : 'Terms of Service'}
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  {isRtl
                    ? 'آخر تحديث: نوفمبر 2026 — منصة محامي لايڤAI'
                    : 'Last Updated: November 2026 — LawyerLiveAI Platform'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTermsDialog(false)}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white transition-colors shrink-0"
                aria-label={isRtl ? 'إغلاق' : 'Close'}
              >
                <X size={18} />
              </button>
            </div>

            {/* Scrollable Body */}
            <div
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y px-5 py-5 sm:px-7 space-y-5 text-sm leading-relaxed text-slate-700"
              style={{ WebkitOverflowScrolling: 'touch' }}
            >
              {isRtl ? (
                <>
                  <section className="space-y-1.5">
                    <h4 className="font-bold text-slate-900 text-base">
                      1. قبول الشروط ونطاق المنصة
                    </h4>
                    <p>
                      مرحباً بك في منصة <strong>محامي لايڤAI</strong> (المملوكة والمُدارة تقنياً بواسطة <strong>Darsholio Tech</strong>). بدخولك إلى التطبيق أو الموقع أو إنشاء حساب واستخدام أي من خدماتنا، فإنك تقر بموافقتك الكاملة على الالتزام بهذه الشروط والأحكام وسياسة الخصوصية المعمول بها. إذا كنت لا توافق على أي جزء من هذه الشروط، يرجى التوقف عن استخدام المنصة.
                    </p>
                    <p>
                      توفر المنصة بيئة وأدوات رقمية وتقنية تربط بين العملاء والباحثين عن خدمات قانونية وبين المحامين والمديرين لتنظيم طلبات الاستشارات القانونية، وإدارة العروض، وتنسيق المهام بين المحامين، والتواصل المباشر عبر المحادثات والإشعارات داخل المنصة، دون أن تُعد المنصة مكتب محاماة أو كياناً يزاول مهنة المحاماة باسم الشركة.
                    </p>
                  </section>

                  <section className="space-y-1.5">
                    <h4 className="font-bold text-slate-900 text-base">
                      2. الحسابات والأدوار داخل المنصة
                    </h4>
                    <ul className="list-disc pr-5 space-y-1">
                      <li>
                        تلتزم بتقديم بيانات صحيحة ودقيقة ومحدثة عند التسجيل أو استخدام المنصة، وتتحمل المسؤولية الكاملة عن الحفاظ على سرية بيانات الدخول وحسابك.
                      </li>
                      <li>
                        تختلف الصلاحيات والوظائف بحسب نوع الحساب (عميل، محامٍ، مدير، أو أي دور معتمد آخر). ويقر كل محامٍ يستخدم المنصة باستيفائه لمتطلبات القيد والضوابط المهنية المعمول بها في نطاق ممارسته، ويُحظر إساءة استخدام الحساب أو انتحال هوية أي شخص أو جهة.
                      </li>
                      <li>
                        يحق لإدارة المنصة تعليق أو إيقاف أي حساب يخالف هذه الشروط أو يسيء استخدام النظام أو يرتكب سلوكاً غير مشروع أو احتيالياً.
                      </li>
                    </ul>
                  </section>

                  <section className="space-y-1.5">
                    <h4 className="font-bold text-slate-900 text-base">
                      3. طبيعة الخدمات القانونية وإخلاء المسؤولية المهنية
                    </h4>
                    <p>
                      تعمل <strong>محامي لايڤAI</strong> و<strong>Darsholio Tech</strong> كمنصة تقنية وبنية رقمية لتيسير التواصل وتنظيم الطلبات والعروض والمهام؛ ولا تُعد المنصة مكتب محاماة ولا تمارس أعمال المحاماة أو الترافع أو التوكيل باسمها التجاري، ولا تُعد ضامناً لنتائج القضايا أو النزاعات، ولا تُنشئ مجرد استخدام المنصة وكالة قانونية أو تمثيلاً رسمياً إلا وفق الاتفاق المباشر بين أطراف الخدمة وبما يتوافق مع القواعد المهنية والقانونية السارية. كما لا يهدف عرض الأدوات والخدمات الرقمية عبر المنصة إلى مخالفة ضوابط الإعلان أو آداب مهنة المحاماة.
                    </p>
                    <p>
                      يتحمل كل محامٍ أو مقدم خدمة مسؤولية دقة واستيفاء واستقلال ما يقدمه من استشارات أو خدمات أو مهام قانونية وفق القوانين والضوابط المهنية المعمول بها، ويلتزم المستخدمون بعدم نشر محتوى غير قانوني أو تشهيري أو منتهك لحقوق الغير.
                    </p>
                  </section>

                  <section className="space-y-1.5">
                    <h4 className="font-bold text-slate-900 text-base">
                      4. العروض والمدفوعات والمعاملات
                    </h4>
                    <p>
                      عندما يطلب المستخدم استشارة أو خدمة أو مهمة، تظهر العروض أو التفاصيل المتاحة ليتم قبول العرض المناسب وفق آليات المنصة. وتُعد أي رسوم أو مقابل مرتبط بالمنصة في حدود الخدمات التقنية والرقمية والتنظيمية، بينما يخضع أي مقابل مهني أو اتفاق مالي بين العميل والمحامي للاتفاق المباشر بينهما وللقواعد المهنية والنظامية السارية، وتتم معالجة المدفوعات عبر القنوات وبوابات الدفع المعتمدة.
                    </p>
                    <p>
                      تُراعى في المعاملات المالية سياسات المنصة والالتزامات النظامية والمحاسبية المعمول بها، ولا تتحمل المنصة مسؤولية أي تأخير ناتج عن مزودي خدمات الدفع أو الشبكات الخارجية.
                    </p>
                  </section>

                  <section className="space-y-1.5">
                    <h4 className="font-bold text-slate-900 text-base">
                      5. الملكية الفكرية والمحتوى
                    </h4>
                    <p>
                      جميع حقوق الملكية الفكرية المتعلقة بالمنصة، بما في ذلك التصميم، والبرمجيات، والواجهات، والعلامات، والهوية البصرية، مملوكة لـ <strong>Darsholio Tech</strong> أو مرخصة لها، ولا يجوز نسخها أو إعادة استغلالها أو هندستها عكسياً دون إذن كتابي مسبق.
                    </p>
                    <p>
                      يحتفظ المستخدم بحقوق المحتوى أو البيانات التي يرفعها أو يرسلها عبر المنصة، مع منح المنصة ترخيصاً محدوداً لمعالجتها وعرضها وتشغيل الخدمات المطلوبة وحمايتها وفق سياسة الخصوصية.
                    </p>
                  </section>

                  <section className="space-y-1.5">
                    <h4 className="font-bold text-slate-900 text-base">
                      6. الخصوصية وحذف الحساب والبيانات
                    </h4>
                    <p>
                      تخضع معالجة البيانات الشخصية وحمايتها لسياسة الخصوصية الخاصة بـ <strong>LawyerLiveAI</strong>. يمكنك طلب حذف حسابك والبيانات المرتبطة به عبر إرسال طلب من البريد الإلكتروني المسجل لحسابك إلى{' '}
                      <a
                        href="mailto:contact@lawyerliveai.com"
                        className="text-blue-600 underline font-medium"
                      >
                        contact@lawyerliveai.com
                      </a>{' '}
                      مع توضيح بيانات الحساب المطلوب حذفه، وذلك مع مراعاة الالتزامات القانونية وفترات حفظ السجلات النظامية.
                    </p>
                  </section>

                  <section className="space-y-1.5">
                    <h4 className="font-bold text-slate-900 text-base">
                      7. تعديل الشروط والتواصل معنا
                    </h4>
                    <p>
                      يجوز تحديث هذه الشروط والأحكام من وقت لآخر لتواكب تطوير المنصة أو المتطلبات القانونية والتنظيمية، ويُعد استمرارك في استخدام المنصة بعد نشر التعديلات قبولاً لها.
                    </p>
                    <p>
                      لأي استفسارات أو بلاغات أو طلبات تتعلق بالشروط والأحكام أو حذف الحساب، يرجى التواصل عبر البريد الإلكتروني{' '}
                      <a
                        href="mailto:contact@lawyerliveai.com"
                        className="text-blue-600 underline font-medium"
                      >
                        contact@lawyerliveai.com
                      </a>{' '}
                      أو عبر قنوات الدعم المعتمدة داخل التطبيق.
                    </p>
                  </section>
                </>
              ) : (
                <>
                  <section className="space-y-1.5">
                    <h4 className="font-bold text-slate-900 text-base">
                      1. Acceptance of Terms and Platform Scope
                    </h4>
                    <p>
                      Welcome to <strong>LawyerLiveAI</strong> (owned and technically operated by <strong>Darsholio Tech</strong>). By accessing our application or website, creating an account, or using any of our services, you agree to be bound by these Terms of Service and our Privacy Policy. If you do not agree with any part of these terms, please discontinue using the platform.
                    </p>
                    <p>
                      The platform provides a digital environment and software tools connecting clients seeking legal services with lawyers and managers to organize consultation requests, manage offers, coordinate legal tasks among lawyers, and communicate through in-app chat and notifications—without acting as a law firm or practicing law in the corporate name of the technology company.
                    </p>
                  </section>

                  <section className="space-y-1.5">
                    <h4 className="font-bold text-slate-900 text-base">
                      2. Accounts and Platform Roles
                    </h4>
                    <ul className="list-disc pl-5 space-y-1">
                      <li>
                        You agree to provide accurate, current, and complete information when registering or using the platform, and you are responsible for maintaining the confidentiality of your login credentials and account.
                      </li>
                      <li>
                        Features and permissions vary by account role (such as client, lawyer, manager, or other authorized role). Each lawyer using the platform represents that they hold valid licensing/standing under applicable professional rules, and misusing an account or impersonating any person or entity is strictly prohibited.
                      </li>
                      <li>
                        Platform management reserves the right to suspend or terminate accounts that violate these terms, misuse the system, or engage in unlawful or fraudulent conduct.
                      </li>
                    </ul>
                  </section>

                  <section className="space-y-1.5">
                    <h4 className="font-bold text-slate-900 text-base">
                      3. Nature of Legal Services and Professional Disclaimer
                    </h4>
                    <p>
                      <strong>LawyerLiveAI</strong> and <strong>Darsholio Tech</strong> operate as a technology platform and digital infrastructure that facilitates communication, requests, offers, and task workflows. The platform is not a law firm, does not practice law or appear in court/proceedings in its corporate capacity, does not guarantee legal or dispute outcomes, and mere use of the platform does not automatically establish formal legal representation outside the direct engagement between the relevant parties and applicable professional rules. Platform tools and listings are intended as digital workflow and discovery infrastructure rather than prohibited commercial legal advertising.
                    </p>
                    <p>
                      Each lawyer or service provider is independent and responsible for the accuracy, professional compliance, and quality of the legal consultations, services, or tasks they provide under applicable laws and professional standards, and users must not submit unlawful, defamatory, or infringing content.
                    </p>
                  </section>

                  <section className="space-y-1.5">
                    <h4 className="font-bold text-slate-900 text-base">
                      4. Offers, Payments, and Transactions
                    </h4>
                    <p>
                      When a user submits a consultation, service, or task request, relevant offers or details may be presented so an appropriate option can be accepted in accordance with platform workflows. Any platform fees relate to technical, digital, and workflow services, while professional arrangements and fees between client and lawyer remain subject to their direct relationship and applicable professional rules. Payments and settlements are processed through supported payment channels integrated with the platform.
                    </p>
                    <p>
                      Financial transactions are subject to platform rules and applicable statutory or accounting obligations, and the platform is not liable for delays caused by third-party payment providers or external networks.
                    </p>
                  </section>

                  <section className="space-y-1.5">
                    <h4 className="font-bold text-slate-900 text-base">
                      5. Intellectual Property and User Content
                    </h4>
                    <p>
                      All intellectual property rights in the platform—including its design, software, interfaces, trademarks, and branding—belong to <strong>Darsholio Tech</strong> or its licensors and may not be copied, exploited, or reverse-engineered without prior written permission.
                    </p>
                    <p>
                      Users retain rights to content or data they upload or transmit through the platform, while granting the platform a limited license to process, display, deliver requested services, and protect the platform in accordance with the Privacy Policy.
                    </p>
                  </section>

                  <section className="space-y-1.5">
                    <h4 className="font-bold text-slate-900 text-base">
                      6. Privacy, Account Deletion, and Data Requests
                    </h4>
                    <p>
                      Personal data handling and protection are governed by the <strong>LawyerLiveAI</strong> Privacy Policy. You may request deletion of your account and associated data by sending an email from your registered account email address to{' '}
                      <a
                        href="mailto:contact@lawyerliveai.com"
                        className="text-blue-600 underline font-medium"
                      >
                        contact@lawyerliveai.com
                      </a>{' '}
                      specifying the account details to be deleted, subject to legal obligations and statutory record-retention requirements.
                    </p>
                  </section>

                  <section className="space-y-1.5">
                    <h4 className="font-bold text-slate-900 text-base">
                      7. Changes to Terms and Contact Us
                    </h4>
                    <p>
                      We may update these Terms of Service from time to time to reflect platform updates or legal and regulatory requirements. Continued use of the platform after changes are posted constitutes acceptance of the revised terms.
                    </p>
                    <p>
                      For questions, issue reports, or requests regarding these Terms of Service or account deletion, please contact us at{' '}
                      <a
                        href="mailto:contact@lawyerliveai.com"
                        className="text-blue-600 underline font-medium"
                      >
                        contact@lawyerliveai.com
                      </a>{' '}
                      or through official in-app support channels.
                    </p>
                  </section>
                </>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 sm:px-7 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowTermsDialog(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs sm:text-sm font-bold transition-colors"
              >
                {isRtl ? 'إغلاق' : 'Close'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAgreedTerms(true);
                  setShowTermsDialog(false);
                }}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-indigo-600 text-white text-xs sm:text-sm font-bold transition-colors"
              >
                {isRtl ? 'قرأت وأوافق على الشروط والأحكام' : 'I Have Read & Agree'}
              </button>
            </div>
          </div>
        </div>
      )}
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