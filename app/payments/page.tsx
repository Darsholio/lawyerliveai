"use client";

import React, { useState, useEffect, useRef } from "react";
import { db, auth } from "@/lib/firebase";
import { onAuthStateChanged } from "firebase/auth";
import { 
  collection, 
  query, 
  where, 
  onSnapshot, 
  addDoc,
  updateDoc, 
  deleteDoc, 
  doc, 
  getDoc,
  setDoc,
  serverTimestamp 
} from "firebase/firestore";
import CryptoJS from "crypto-js";
import { useLanguage } from '@/components/language-switcher';

const SECRET_KEY = process.env.NEXT_PUBLIC_ENCRYPTION_KEY || "your-secure-fallback-key";
const MIN_TOP_UP_AMOUNT = 200;

export default function PaymentsPage() {
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [userRole, setUserRole] = useState<string>("lawyer");
  const [paymentMethods, setPaymentMethods] = useState<any[]>([]);
  const [statementItems, setStatementItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const { t, language } = useLanguage();
  const isRtl = language === 'ar';
  
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [selectedType, setSelectedType] = useState<string | null>(null);
  const [showStatementModal, setShowStatementModal] = useState(false);
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const [showTopUpModal, setShowTopUpModal] = useState(false);
  
  const [withdrawAmount, setWithdrawAmount] = useState<string>("");
  const [topUpAmount, setTopUpAmount] = useState<string>("");
  const [topUpError, setTopUpError] = useState<string>("");
  const [selectedMethodId, setSelectedMethodId] = useState<string>("");

  const [methodToDelete, setMethodToDelete] = useState<string | null>(null);
  const [isDeletingMethod, setIsDeletingMethod] = useState(false);
  const deleteLockRef = useRef(false);
  const [toastMessage, setToastMessage] = useState("");

  const [cardHolder, setCardHolder] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [walletNumber, setWalletNumber] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  useEffect(() => {
    let unsubscribeUser: (() => void) | undefined;

    const unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
      if (user) {
        setCurrentUser(user);
        const userDocRef = doc(db, "users", user.uid);
        unsubscribeUser = onSnapshot(userDocRef, (docSnap) => {
          if (docSnap.exists()) {
            const userData = docSnap.data();
            setWalletBalance(userData.walletBalance ?? 0);
            setUserRole(userData.userType || userData.role || "lawyer");
          } else {
            setWalletBalance(0);
            setUserRole("lawyer");
          }
          setLoading(false);
        }, (err) => {
          console.error("Error listening to user balance:", err);
          setLoading(false);
        });
      } else {
        setCurrentUser(null);
        setWalletBalance(0);
        setUserRole("lawyer");
        setStatementItems([]);
        setLoading(false);
        if (unsubscribeUser) unsubscribeUser();
      }
    });

    return () => {
      unsubscribeAuth();
      if (unsubscribeUser) unsubscribeUser();
    };
  }, []);

  useEffect(() => {
    if (!currentUser?.uid) return;

    const q = query(
      collection(db, "payment_methods"),
      where("userId", "==", currentUser.uid)
    );

    const unsubscribeSnapshot = onSnapshot(q, (snapshot) => {
      const methods = snapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }));
      setPaymentMethods(methods);
      if (methods.length > 0 && !selectedMethodId) {
        setSelectedMethodId(methods[0].id);
      }
      setLoading(false);
    }, (error) => {
      console.error("Error fetching payment methods:", error);
      setLoading(false);
    });

    return () => unsubscribeSnapshot();
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser?.uid) return;

    const qByTarget = query(
      collection(db, "notifications"),
      where("targetUserId", "==", currentUser.uid)
    );

    const qByUser = query(
      collection(db, "notifications"),
      where("userId", "==", currentUser.uid)
    );

    let targetDocs: any[] = [];
    let userDocs: any[] = [];

    const mergeAndSet = () => {
      const map = new Map<string, any>();
      [...targetDocs, ...userDocs].forEach((item) => {
        const isStatementDoc =
          item.isReceipt === true ||
          item.type === "payment_success" ||
          item.type === "payout_success" ||
          item.type === "payout_failed" ||
          Boolean(item.receiptDetails);
        if (isStatementDoc) {
          map.set(item.id, item);
        }
      });

      const sorted = Array.from(map.values()).sort((a, b) => {
        const timeA = a.createdAt?.toMillis
          ? a.createdAt.toMillis()
          : a.timestamp
          ? new Date(a.timestamp).getTime()
          : 0;
        const timeB = b.createdAt?.toMillis
          ? b.createdAt.toMillis()
          : b.timestamp
          ? new Date(b.timestamp).getTime()
          : 0;
        return timeB - timeA;
      });

      setStatementItems(sorted);
    };

    const unsubTarget = onSnapshot(qByTarget, (snap) => {
      targetDocs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      mergeAndSet();
    }, (err) => {
      console.error("Error fetching statement by targetUserId:", err);
    });

    const unsubUser = onSnapshot(qByUser, (snap) => {
      userDocs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      mergeAndSet();
    }, (err) => {
      console.error("Error fetching statement by userId:", err);
    });

    return () => {
      unsubTarget();
      unsubUser();
    };
  }, [currentUser]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(""), 3500);
  };

  const validateLuhnCardNumber = (cardNum: string) => {
    const cleanNum = cardNum.replace(/\D/g, "");
    if (cleanNum.length < 13 || cleanNum.length > 19) return false;

    let sum = 0;
    let shouldDouble = false;

    for (let i = cleanNum.length - 1; i >= 0; i--) {
      let digit = parseInt(cleanNum.charAt(i), 10);

      if (shouldDouble) {
        digit *= 2;
        if (digit > 9) digit -= 9;
      }

      sum += digit;
      shouldDouble = !shouldDouble;
    }

    return sum % 10 === 0;
  };

  const handleExpiryChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let value = e.target.value.replace(/\D/g, "");
    if (value.length > 4) value = value.slice(0, 4);

    if (value.length >= 3) {
      value = value.slice(0, 2) + "/" + value.slice(2);
    }
    setExpiryDate(value);
  };

  const validateCardExpiry = (expiry: string) => {
    const parts = expiry.split("/");
    if (parts.length !== 2) return false;
    
    const month = parseInt(parts[0], 10);
    const yearInput = parts[1];
    if (!yearInput || yearInput.length < 2) return false;

    const year = parseInt(`20${yearInput}`, 10);

    if (isNaN(month) || isNaN(year) || month < 1 || month > 12) return false;

    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;

    if (year < currentYear) return false;
    if (year === currentYear && month < currentMonth) return false;

    return true;
  };

  const handleAddPaymentMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || isSubmitting) return;
    if (!currentUser?.uid) {
      showToast(t("الرجاء تسجيل الدخول أولاً ⚠️"));
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);

    try {
      const userDocRef = doc(db, "users", currentUser.uid);
      const userSnap = await getDoc(userDocRef);
      if (!userSnap.exists() || userSnap.data().walletBalance === undefined) {
        await setDoc(userDocRef, { 
          walletBalance: 0,
          email: currentUser.email || "",
          updatedAt: serverTimestamp()
        }, { merge: true });
        setWalletBalance(0);
      }

      const payload: Record<string, any> = {
        userId: currentUser.uid,
        createdAt: serverTimestamp(),
        isPrimary: paymentMethods.length === 0
      };

      if (selectedType === 'card') {
        if (!cardNumber || !cardHolder || !expiryDate) {
          showToast(t("جميع بيانات البطاقة مطلوبة ⚠️"));
          return;
        }
        
        const cleanCard = cardNumber.replace(/\s+/g, "");

        if (!validateLuhnCardNumber(cleanCard)) {
          showToast(t("رقم البطاقة غير صحيح أو غير معتمد ❌"));
          return;
        }
        
        if (!validateCardExpiry(expiryDate)) {
          showToast(t("هذه البطاقة منتهية الصلاحية ⚠️"));
          return;
        }

        const displayNumber = `**** **** **** ${cleanCard.slice(-4)}`;
        const rawSecretData = JSON.stringify({ cardNumber: cleanCard });
        const secureData = CryptoJS.AES.encrypt(rawSecretData, SECRET_KEY).toString();

        payload.type = 'card';
        payload.cardHolder = cardHolder.trim();
        payload.expiryDate = expiryDate.trim();
        payload.displayNumber = displayNumber;
        payload.secureData = secureData;

      } else {
        if (!walletNumber) {
          showToast(t("الرجاء إدخال رقم المحفظة ⚠️"));
          return;
        }

        const cleanWallet = walletNumber.trim().replace(/\D/g, "");
        const egyptianWalletRegex = /^01[0125][0-9]{8}$/;
        
        if (!egyptianWalletRegex.test(cleanWallet)) {
          showToast(t("رقم المحفظة غير صحيح ❌"));
          return;
        }

        const displayNumber = `${cleanWallet.slice(0, 3)}****${cleanWallet.slice(-4)}`;
        const rawSecretData = JSON.stringify({ walletNumber: cleanWallet });
        const secureData = CryptoJS.AES.encrypt(rawSecretData, SECRET_KEY).toString();

        payload.type = 'wallet';
        payload.displayNumber = displayNumber;
        payload.secureData = secureData;
      }

      await addDoc(collection(db, "payment_methods"), payload);

      setCardNumber("");
      setCardHolder("");
      setExpiryDate("");
      setWalletNumber("");
      setSelectedType(null);
      setIsDropdownOpen(false);
      
      showToast(t("تم إضافة وسيلة الدفع بنجاح وتشفيرها بأمان 🔒"));
    } catch (error: any) {
      console.error("Error adding payment method:", error.message);
      showToast(t("حدث خطأ أثناء حفظ وسيلة الدفع ❌"));
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const confirmDeleteMethod = async () => {
    if (deleteLockRef.current || isDeletingMethod || !methodToDelete) return;

    deleteLockRef.current = true;
    setIsDeletingMethod(true);
    try {
      await deleteDoc(doc(db, "payment_methods", methodToDelete));
      showToast(t("تم حذف وسيلة الدفع بنجاح"));
      setMethodToDelete(null);
    } catch (error) {
      console.error("Error deleting payment method:", error);
      showToast(t("فشل الحذف ❌"));
    } finally {
      deleteLockRef.current = false;
      setIsDeletingMethod(false);
    }
  };

  const handleTopUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || isSubmitting) return;
    setTopUpError("");

    if (!currentUser?.uid) {
      showToast(t("الرجاء تسجيل الدخول أولاً ⚠️"));
      return;
    }

    const numAmount = parseFloat(topUpAmount);

    if (isNaN(numAmount) || numAmount <= 0) {
      setTopUpError(t("مبلغ غير صحيح للشحن"));
      return;
    }

    if (numAmount < MIN_TOP_UP_AMOUNT) {
      setTopUpError(t("الحد الأدنى للشحن هو 200"));
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);

    try {
      const selectedMethodObj = paymentMethods.find((m: any) => m.id === selectedMethodId);
      const paymentMethodInfo = selectedMethodObj
        ? { type: selectedMethodObj.type, displayNumber: selectedMethodObj.displayNumber }
        : { type: "kashier", displayNumber: "Kashier" };

      const topUpDocRef = await addDoc(collection(db, "wallet_topups"), {
        userId: currentUser.uid,
        userRole: userRole,
        amount: numAmount,
        paymentMethod: paymentMethodInfo,
        status: "pending_payment",
        createdAt: serverTimestamp(),
      });

      const checkoutParams = new URLSearchParams({
        amount: String(numAmount),
        currency: "EGP",
        orderId: topUpDocRef.id,
        requestId: topUpDocRef.id,
        col: "wallet_topups",
      });

      if (selectedMethodId) {
        checkoutParams.set("methodId", selectedMethodId);
      }

      setTopUpAmount("");
      setTopUpError("");
      setShowTopUpModal(false);
      window.location.href = `/payments/checkout?${checkoutParams.toString()}`;
    } catch (error: any) {
      console.error("Top-up payment error:", error);
      showToast(error.message || t("حدث خطأ أثناء بدء عملية الدفع ❌"));
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || isSubmitting) return;
    if (!currentUser?.uid) return;

    if (userRole === "client") {
      showToast(t("سحب الأرباح غير متاح لحساب العميل ❌"));
      setShowWithdrawModal(false);
      return;
    }

    const numAmount = parseFloat(withdrawAmount);

    if (isNaN(numAmount) || numAmount <= 0) {
      showToast(t(" مبلغ غير صحيح للسحب ⚠️"));
      return;
    }

    if (numAmount > walletBalance) {
      showToast(t("المبلغ المطلوب أكبر من الرصيد المتاح في المحفظة ❌"));
      return;
    }

    if (!selectedMethodId) {
      showToast(t("الرجاء اختيار وسيلة السحب محفظة أو حساب بنكي ⚠️"));
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);

    try {
      const userDocRef = doc(db, "users", currentUser.uid);
      const userSnap = await getDoc(userDocRef);
      const userData = userSnap.exists() ? userSnap.data() : {};
      
      const userName = `${userData.firstName || ''} ${userData.lastName || ''}`.trim() || userData.name || currentUser.displayName || t('مستخدم');
      const resolvedRole = userData.userType || userData.role || 'lawyer';

      if (resolvedRole === "client") {
        showToast(t("سحب الأرباح غير متاح لحساب العميل ❌"));
        return;
      }

      const selectedMethodObj = paymentMethods.find((m: any) => m.id === selectedMethodId);
      const paymentMethodInfo = {
        type: selectedMethodObj?.type || 'wallet',
        displayNumber: selectedMethodObj?.displayNumber || '****',
      };

      await addDoc(collection(db, "payout_requests"), {
        userId: currentUser.uid,
        userName: userName,
        userRole: resolvedRole,
        amount: numAmount,
        paymentMethodId: selectedMethodId,
        paymentMethod: paymentMethodInfo,
        status: 'pending',
        reviewedBy: null,
        reviewedAt: null,
        
        details: {
          source: resolvedRole === 'admin' ? 'admin_salary' : 'consultation_or_services',
          requestedAt: serverTimestamp(),
        },

        createdAt: serverTimestamp(),
      });
      
      const newBalance = walletBalance - numAmount;
      await updateDoc(userDocRef, {
        walletBalance: newBalance,
        updatedAt: serverTimestamp()
      });

      setWalletBalance(newBalance);
      setWithdrawAmount("");
      setShowWithdrawModal(false);
      showToast(t("تم إرسال طلب السحب بنجاح، بانتظار مراجعة الإدارة 🚀💸"));

    } catch (error: any) {
      console.error("Withdrawal error:", error);
      showToast(error.message || t("حدث خطأ أثناء تنفيذ طلب السحب ❌"));
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="h-screen flex items-center justify-center bg-slate-50">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  return (
    <div 
      className="max-w-4xl mx-auto p-6 space-y-6 relative select-none" 
      dir={isRtl ? 'rtl' : 'ltr'}
      onContextMenu={(e) => e.preventDefault()}
    >
      
      {toastMessage && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-[70] p-4">
          <div className="bg-white w-full max-w-sm rounded-2xl p-6 shadow-2xl space-y-3 text-center border border-gray-100">
            <div className="w-12 h-12 bg-blue-50 text-blue-600 rounded-full flex items-center justify-center mx-auto text-xl shadow-inner">
              ✨
            </div>
            <h3 className="text-base font-bold text-gray-800">{toastMessage}</h3>
          </div>
        </div>
      )}

      {/* بطاقة الرصيد الرئيسي */}
      <div className="bg-gradient-to-br from-blue-900 to-blue-700 text-white p-8 rounded-2xl shadow-xl flex flex-col md:flex-row justify-between items-center relative overflow-visible">
        <div className={`space-y-2 z-10 ${isRtl ? 'text-right' : 'text-left'}`}>
        <p className="text-blue-200 text-sm font-medium">{t('إجمالي الرصيد')}</p>
<h2
  className="text-4xl font-extrabold tracking-tight inline-flex items-baseline gap-2"
  dir={language === 'ar' ? 'rtl' : 'ltr'}
>
  {language === 'ar' ? (
    <>
      <span dir="ltr">{walletBalance.toFixed(2)}</span>
      <span>{t('جنيه')}</span>
    </>
  ) : (
    <>
      <span dir="ltr">{walletBalance.toFixed(2)}</span>
      <span>{t('جنيه')}</span>
    </>
  )}
</h2>
        </div>

        <div className="flex items-center gap-3 mt-6 md:mt-0 z-20">
          <div className="relative">
            <button 
              type="button"
              disabled={isSubmitting || isDeletingMethod}
              onClick={() => setIsDropdownOpen(!isDropdownOpen)}
              className="bg-white text-blue-900 px-4 py-2.5 rounded-xl flex items-center gap-2 font-bold shadow-lg hover:bg-blue-50 disabled:opacity-60 transition text-sm"
            >
              <span className="w-6 h-6 bg-blue-900 text-white rounded-lg flex items-center justify-center text-base">+</span>
              <span>{t('خيارات المحفظة')}</span>
            </button>

            {isDropdownOpen && (
              <div className={`absolute mt-3 w-56 bg-white text-gray-800 rounded-2xl shadow-2xl border border-gray-100 py-2 z-50 ${isRtl ? 'left-0' : 'right-0'}`}>
                <div className={`px-4 py-1.5 text-xs font-bold text-gray-400 border-b mb-1 ${isRtl ? 'text-right' : 'text-left'}`}>{t('إضافة وسائل الدفع')}</div>
                <button 
                  type="button"
                  onClick={() => { setSelectedType('card'); setIsDropdownOpen(false); }}
                  className={`w-full px-4 py-2 text-sm hover:bg-blue-50 hover:text-blue-600 flex items-center gap-2.5 font-medium transition ${isRtl ? 'text-right flex-row' : 'text-left flex-row-reverse justify-end'}`}
                >
                  <span>{t('بطاقة بنكية')}</span>
                </button>
                <button 
                  type="button"
                  onClick={() => { setSelectedType('wallet'); setIsDropdownOpen(false); }}
                  className={`w-full px-4 py-2 text-sm hover:bg-blue-50 hover:text-blue-600 flex items-center gap-2.5 font-medium transition ${isRtl ? 'text-right flex-row' : 'text-left flex-row-reverse justify-end'}`}
                >
                  <span>{t('محفظة إلكترونية')}</span>
                </button>

                <div className={`px-4 py-1.5 text-xs font-bold text-gray-400 border-b border-t my-1 ${isRtl ? 'text-right' : 'text-left'}`}>{t('العمليات')}</div>
                <button 
                  type="button"
                  onClick={() => { setTopUpError(""); setShowTopUpModal(true); setIsDropdownOpen(false); }}
                  className={`w-full px-4 py-2 text-sm hover:bg-blue-50 hover:text-blue-600 flex items-center gap-2.5 font-medium transition ${isRtl ? 'text-right flex-row' : 'text-left flex-row-reverse justify-end'}`}
                >
                  <span>{t('شحن المحفظة')}</span>
                </button>
                <button 
                  type="button"
                  onClick={() => { setShowStatementModal(true); setIsDropdownOpen(false); }}
                  className={`w-full px-4 py-2 text-sm hover:bg-blue-50 hover:text-blue-600 flex items-center gap-2.5 font-medium transition ${isRtl ? 'text-right flex-row' : 'text-left flex-row-reverse justify-end'}`}
                >
                  <span>{t('كشف الحساب')}</span>
                </button>
                
                {userRole !== 'client' && (
                  <button 
                    type="button"
                    disabled={walletBalance <= 0 || paymentMethods.length === 0}
                    onClick={() => { 
                      if (walletBalance > 0 && paymentMethods.length > 0) {
                        setShowWithdrawModal(true); 
                        setIsDropdownOpen(false);
                      }
                    }}
                    className={`w-full px-4 py-2 text-sm flex items-center gap-2.5 font-medium transition ${
                      walletBalance <= 0 || paymentMethods.length === 0
                        ? 'opacity-40 cursor-not-allowed bg-gray-50 text-gray-400' 
                        : 'hover:bg-blue-50 hover:text-blue-600 text-gray-800'
                    } ${isRtl ? 'text-right flex-row' : 'text-left flex-row-reverse justify-end'}`}
                  >
                    <span>{t('سحب الأرباح')} {paymentMethods.length === 0 ? t('') : ''}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* نموذج إضافة وسيلة دفع جديدة */}
      {selectedType && (
        <div className={`bg-white p-6 rounded-2xl shadow-lg border border-gray-100 transition-all ${isRtl ? 'text-right' : 'text-left'}`}>
          <div className="flex justify-between items-center mb-4">
            <h3 className="text-lg font-bold text-gray-800">
              {selectedType === 'card' ? t('إضافة بطاقة بنكية جديدة') : t('إضافة رقم محفظة إلكترونية')}
            </h3>
            <button 
              type="button"
              disabled={isSubmitting}
              onClick={() => setSelectedType(null)} 
              className="text-gray-400 hover:text-gray-600 disabled:opacity-50 text-sm font-semibold"
            >
              {t('إلغاء ✕')}
            </button>
          </div>

          <form onSubmit={handleAddPaymentMethod} className="space-y-4">
            {selectedType === 'card' ? (
              <>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{t('اسم حامل البطاقة')}</label>
                  <input 
                    type="text"
                    disabled={isSubmitting}
                    value={cardHolder}
                    onChange={(e) => setCardHolder(e.target.value)}
                    required
                    className={`w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm disabled:opacity-60 ${isRtl ? 'text-right' : 'text-left'}`}
                    placeholder={t('الاسم مكتوب على البطاقة')}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{t('رقم البطاقة')}</label>
                  <input 
                    type="text" 
                    maxLength={19}
                    disabled={isSubmitting}
                    value={cardNumber}
                    onChange={(e) => setCardNumber(e.target.value)}
                    required
                    className="w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-blue-500 outline-none font-mono text-sm text-left disabled:opacity-60"
                    dir="ltr"
                    placeholder="1234 5678 9876 5432"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{t('تاريخ الانتهاء')}</label>
                  <input 
                    type="text" 
                    maxLength={5}
                    disabled={isSubmitting}
                    value={expiryDate}
                    onChange={handleExpiryChange}
                    required
                    className="w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-blue-500 outline-none font-mono text-sm text-left disabled:opacity-60"
                    dir="ltr"
                    placeholder="MM/YY"
                  />
                </div>
              </>
            ) : (
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('رقم المحفظة الإلكترونية (رقم الهاتف)')}</label>
                <input 
                  type="text"
                  maxLength={11}
                  disabled={isSubmitting}
                  value={walletNumber}
                  onChange={(e) => setWalletNumber(e.target.value)}
                  required
                  className="w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-blue-500 outline-none font-mono text-sm text-left disabled:opacity-60"
                  dir="ltr"
                  placeholder="01012345678"
                />
              </div>
            )}

            <button 
              type="submit" 
              disabled={isSubmitting}
              className="w-full bg-blue-600 text-white py-2.5 rounded-xl font-medium hover:bg-blue-700 transition disabled:opacity-50 text-sm shadow-md"
            >
              {isSubmitting ? t('جاري التحقق والحفظ') : t('حفظ وسيلة الدفع بأمان')}
            </button>
          </form>
        </div>
      )}

      {/* قائمة وسائل الدفع المسجلة */}
      <div className={`space-y-3 pt-2 ${isRtl ? 'text-right' : 'text-left'}`}>
        <h3 className="text-md font-semibold text-gray-700">{t('وسائل الدفع المسجلة')}</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {paymentMethods.length === 0 ? (
            <p className="text-gray-400 text-sm col-span-2 bg-white p-6 rounded-2xl border border-gray-100 text-center shadow-sm">
              {t('لا توجد وسائل دفع مسجلة حالياً')}
            </p>
          ) : (
            paymentMethods.map((method: any) => (
              <div key={method.id} className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 relative flex flex-col justify-between">
                <div>
                  <div className={`flex justify-between items-center mb-3 ${isRtl ? 'flex-row' : 'flex-row-reverse'}`}>
                    <span className="text-xs font-semibold text-blue-600 bg-blue-50 px-3 py-1 rounded-full">
                      {method.type === 'wallet' ? t('📱 محفظة إلكترونية') : t('💳 بطاقة بنكية')}
                    </span>
                    <button 
                      type="button"
                      disabled={isDeletingMethod}
                      onClick={() => setMethodToDelete(method.id)}
                      className="text-red-400 hover:text-red-600 disabled:opacity-50 text-xs font-medium bg-red-50 px-2.5 py-1 rounded-lg transition"
                    >
                      {t('حذف')}
                    </button>
                  </div>
                  <p className="text-lg font-mono tracking-wider text-gray-800 mb-2 text-left" dir="ltr">{method.displayNumber}</p>
                  {method.cardHolder && <p className="text-xs text-gray-500">{t('الاسم')} <span className="font-medium text-gray-700">{method.cardHolder}</span></p>}
                  {method.expiryDate && <p className="text-xs text-gray-500">{t('الانتهاء')} <span className="font-medium text-gray-700" dir="ltr">{method.expiryDate}</span></p>}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* نافذة تأكيد الحذف */}
      {methodToDelete && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className={`bg-white w-full max-w-sm rounded-2xl p-6 shadow-2xl space-y-4 text-center ${isRtl ? 'text-right' : 'text-left'}`}>
            <div className="w-12 h-12 bg-red-50 text-red-500 rounded-full flex items-center justify-center mx-auto text-xl">
              ⚠️
            </div>
            <div className="space-y-1">
              <h3 className="text-lg font-bold text-gray-800">{t('حذف وسيلة الدفع')}</h3>
              <p className="text-sm text-gray-500">{t('هل أنت متأكد من رغبتك في حذف وسيلة الدفع هذه؟ لا يمكن التراجع عن هذا الإجراء.')}</p>
            </div>
            <div className={`flex gap-3 pt-2 ${isRtl ? 'flex-row' : 'flex-row-reverse'}`}>
              <button 
                type="button"
                disabled={isDeletingMethod}
                onClick={() => setMethodToDelete(null)}
                className="flex-1 bg-gray-100 text-gray-700 py-2.5 rounded-xl text-sm font-medium hover:bg-gray-200 disabled:opacity-50 transition"
              >
                {t('إلغاء')}
              </button>
              <button 
                type="button"
                disabled={isDeletingMethod}
                onClick={confirmDeleteMethod}
                className="flex-1 bg-red-600 text-white py-2.5 rounded-xl text-sm font-medium hover:bg-red-700 disabled:opacity-50 transition shadow-md"
              >
                {t('تأكيد الحذف')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* نافذة كشف الحساب */}
      {showStatementModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className={`bg-white w-full max-w-lg rounded-2xl p-6 shadow-2xl space-y-4 ${isRtl ? 'text-right' : 'text-left'}`}>
            <div className={`flex justify-between items-center border-b pb-3 ${isRtl ? 'flex-row' : 'flex-row-reverse'}`}>
              <h3 className="text-lg font-bold text-gray-800">{t('كشف الحساب والمعاملات')}</h3>
              <button 
                type="button"
                onClick={() => setShowStatementModal(false)}
                className="text-gray-400 hover:text-gray-600 font-bold text-lg"
              >
                ✕
              </button>
            </div>
            <div className="space-y-3 max-h-72 overflow-y-auto text-sm py-2">
              {statementItems.length === 0 ? (
                <p className="text-gray-500 text-center py-4">{t('لا توجد عمليات سحب أو إيداع مسجلة حتى الآن.')}</p>
              ) : (
                statementItems.map((item: any) => {
                  const details = item.receiptDetails || {};
                  return (
                    <div key={item.id} className="border border-gray-100 bg-slate-50 rounded-xl p-3.5 space-y-1.5">
                      <div className="flex justify-between items-center gap-2">
                        <span className="font-bold text-gray-800">{t(item.title) || item.title}</span>
                        {details.paymentDate && (
                          <span className="text-xs text-gray-400" dir="ltr">{details.paymentDate}</span>
                        )}
                      </div>
                      {item.message && (
                        <p className="text-xs text-gray-600 leading-relaxed">{t(item.message) || item.message}</p>
                      )}
                      {(details.orderId || details.transactionId || details.amountPaid !== undefined) && (
                        <div className="text-xs text-gray-700 bg-white rounded-lg p-2.5 border border-gray-100 space-y-1">
                          {details.orderId && (
                            <div><span className="font-semibold">{t('رقم العملية / الطلب')}:</span> <span className="font-mono">{details.orderId}</span></div>
                          )}
                          {details.transactionId && (
                            <div><span className="font-semibold">{t('رقم معاملة البوابة')}:</span> <span className="font-mono">{details.transactionId}</span></div>
                          )}
                          {details.amountPaid !== undefined && (
                            <div><span className="font-semibold">{t('المبلغ المدفوع')}:</span> <span className="font-mono">{details.amountPaid} {details.currency || "EGP"}</span></div>
                          )}
                          {details.isWalletTopUp && details.creditedAmount !== undefined && (
                            <div><span className="font-semibold">{t('الرصيد المضاف للمحفظة (90%)')}:</span> <span className="font-mono text-blue-700 font-bold">{details.creditedAmount} {details.currency || "EGP"}</span></div>
                          )}
                        </div>
                      )}
                      {!details.orderId && !details.transactionId && details.amountPaid === undefined && item.receiptBody && (
                        <pre className="text-xs text-gray-700 bg-white rounded-lg p-2.5 border border-gray-100 whitespace-pre-wrap font-sans">
                          {item.receiptBody}
                        </pre>
                      )}
                    </div>
                  );
                })
              )}
            </div>
            <button 
              type="button"
              onClick={() => setShowStatementModal(false)}
              className="w-full bg-gray-100 text-gray-700 py-2.5 rounded-xl text-sm font-medium hover:bg-gray-200 transition"
            >
              {t('إغلاق')}
            </button>
          </div>
        </div>
      )}

      {/* نافذة شحن المحفظة */}
      {showTopUpModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className={`bg-white w-full max-w-sm rounded-2xl p-6 shadow-2xl space-y-4 relative ${isRtl ? 'text-right' : 'text-left'}`} dir={isRtl ? 'rtl' : 'ltr'}>
            <button 
              type="button"
              disabled={isSubmitting}
              onClick={() => { setShowTopUpModal(false); setTopUpError(""); }}
              className={`absolute top-4 text-gray-400 hover:text-gray-600 disabled:opacity-50 font-bold text-base ${isRtl ? 'left-4' : 'right-4'}`}
            >
              ✕
            </button>

            <div className="text-center">
              <div className="w-12 h-12 bg-blue-50 text-blue-600 rounded-full flex items-center justify-center mx-auto text-xl mb-2">
                ⚡
              </div>
              <h3 className="text-lg font-bold text-gray-800">{t('شحن المحفظة')}</h3>
              <p className="text-sm text-gray-500 mt-1">
                {t('الرصيد الحالي:')} <span className="font-semibold text-blue-600" dir="ltr">{walletBalance.toFixed(2)} $</span>
              </p>
            </div>

            <form onSubmit={handleTopUpSubmit} className="space-y-4 pt-2" noValidate>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('المبلغ المراد شحنه')}</label>
                <input 
                  type="number"
                  step="0.01"
                  disabled={isSubmitting}
                  value={topUpAmount}
                  onChange={(e) => {
                    setTopUpAmount(e.target.value);
                    if (topUpError) setTopUpError("");
                  }}
                  placeholder={t('أدخل المبل')}
                  className="w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm font-mono text-left disabled:opacity-60"
                  dir="ltr"
                  required
                />
                {topUpError && (
                  <p className="text-red-600 font-bold text-xs mt-1.5">{topUpError}</p>
                )}
              </div>

              {paymentMethods.length > 0 && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{t('اختر وسيلة الدفع')}</label>
                  <select
                    disabled={isSubmitting}
                    value={selectedMethodId}
                    onChange={(e) => setSelectedMethodId(e.target.value)}
                    className={`w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-blue-500 outline-none bg-white text-sm disabled:opacity-60 ${isRtl ? 'text-right' : 'text-left'}`}
                  >
                    {paymentMethods.map((method: any) => (
                      <option key={method.id} value={method.id}>
                        {method.type === 'wallet' ? t('📱 محفظة إلكترونية') : t('💳 بطاقة بنكية')} ({method.displayNumber})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <button 
                type="submit"
                disabled={isSubmitting}
                className="w-full bg-blue-600 text-white py-2.5 rounded-xl font-medium hover:bg-blue-700 transition disabled:opacity-50 text-sm shadow-md mt-2"
              >
                {isSubmitting ? t('جاري التحويل لصفحة الدفع...') : t('متابعة للدفع')}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* نافذة سحب الأرباح */}
      {showWithdrawModal && userRole !== 'client' && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className={`bg-white w-full max-w-sm rounded-2xl p-6 shadow-2xl space-y-4 relative ${isRtl ? 'text-right' : 'text-left'}`} dir={isRtl ? 'rtl' : 'ltr'}>
            
            <button 
              type="button"
              disabled={isSubmitting}
              onClick={() => setShowWithdrawModal(false)}
              className={`absolute top-4 text-gray-400 hover:text-gray-600 disabled:opacity-50 font-bold text-base ${isRtl ? 'left-4' : 'right-4'}`}
            >
              ✕
            </button>

            <div className="text-center">
              <div className="w-12 h-12 bg-blue-50 text-blue-600 rounded-full flex items-center justify-center mx-auto text-xl mb-2">
                💸
              </div>
              <h3 className="text-lg font-bold text-gray-800">{t('سحب الأرباح')}</h3>
              <p className="text-sm text-gray-500 mt-1">
                {t('الرصيد المتاح للسحب هو:')} <span className="font-semibold text-blue-600" dir="ltr">{walletBalance.toFixed(2)} $</span>
              </p>
            </div>

            <form onSubmit={handleWithdrawSubmit} className="space-y-4 pt-2">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('المبلغ المراد سحبه')}</label>
                <input 
                  type="number"
                  step="0.01"
                  max={walletBalance}
                  min="1"
                  disabled={isSubmitting}
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  placeholder={t('أدخل المبلغ')}
                  className="w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm font-mono text-left disabled:opacity-60"
                  dir="ltr"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('اختر وسيلة السحب')}</label>
                <select
                  disabled={isSubmitting}
                  value={selectedMethodId}
                  onChange={(e) => setSelectedMethodId(e.target.value)}
                  className={`w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-blue-500 outline-none bg-white text-sm disabled:opacity-60 ${isRtl ? 'text-right' : 'text-left'}`}
                  required
                >
                  {paymentMethods.map((method: any) => (
                    <option key={method.id} value={method.id}>
                      {method.type === 'wallet' ? t('📱 محفظة إلكترونية') : t('💳 حساب بنكي')} ({method.displayNumber})
                    </option>
                  ))}
                </select>
              </div>

              <button 
                type="submit"
                disabled={isSubmitting}
                className="w-full bg-blue-600 text-white py-2.5 rounded-xl font-medium hover:bg-blue-700 transition disabled:opacity-50 text-sm shadow-md mt-2"
              >
                {isSubmitting ? t('جاري معالجة طلب السحب...') : t('إتمام الطلب')}
              </button>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
