"use client";

import React, { useState, useEffect, useRef, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { db, auth } from "@/lib/firebase";
import { onAuthStateChanged } from "firebase/auth";
import {
  collection,
  query,
  where,
  onSnapshot,
  doc,
  getDoc,
} from "firebase/firestore";
import { useLanguage } from "@/components/language-switcher";

const WALLET_TOPUP_CREDIT_RATE = 0.9;
const KASHIER_CHECKOUT_ENDPOINT = "/api/create-kashier-payment";

function CheckoutContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const languageContext = useLanguage() as any;
  const { t, language } = languageContext;

  const langParam = searchParams.get("lang") || searchParams.get("language");
  const [resolvedLang, setResolvedLang] = useState<"ar" | "en">(
    langParam === "en" || langParam === "ar"
      ? langParam
      : language === "en"
      ? "en"
      : "ar"
  );

  useEffect(() => {
    const queryLang = searchParams.get("lang") || searchParams.get("language");
    const storedLang =
      typeof window !== "undefined"
        ? localStorage.getItem("language") || localStorage.getItem("lang")
        : null;

    const nextLang: "ar" | "en" =
      queryLang === "en" || queryLang === "ar"
        ? queryLang
        : storedLang === "en" || storedLang === "ar"
        ? storedLang
        : language === "en"
        ? "en"
        : "ar";

    setResolvedLang(nextLang);
    if (
      typeof languageContext?.setLanguage === "function" &&
      language !== nextLang
    ) {
      languageContext.setLanguage(nextLang);
    }
  }, [searchParams, language, languageContext]);

  const activeLanguage =
    langParam === "en" || langParam === "ar" ? langParam : resolvedLang;
  const isRtl = activeLanguage === "ar";

  const amountParam = searchParams.get("amount") || "";
  const orderIdParam = searchParams.get("orderId") || "";
  const requestIdParam = searchParams.get("requestId") || "";
  const collectionParam = searchParams.get("col") || "wallet_topups";
  const currencyParam = searchParams.get("currency") || "EGP";

  const [currentUser, setCurrentUser] = useState<any>(null);
  const [paymentMethods, setPaymentMethods] = useState<any[]>([]);
  const [selectedMethodId, setSelectedMethodId] = useState<string>("");
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const submitLockRef = useRef(false);

  const numericAmount = Number(amountParam);
  const validAmount = !isNaN(numericAmount) && numericAmount > 0 ? numericAmount : 0;
  const isWalletTopUp = collectionParam === "wallet_topups";
  const creditedPreview = Number((validAmount * WALLET_TOPUP_CREDIT_RATE).toFixed(2));

  useEffect(() => {
    let unsubUser: (() => void) | undefined;

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      if (user) {
        setCurrentUser(user);
        try {
          const userRef = doc(db, "users", user.uid);
          const snap = await getDoc(userRef);
          if (snap.exists()) {
            const uData = snap.data();
            setWalletBalance(Number(uData.walletBalance ?? 0));
            const dbLang = uData.language || uData.lang;
            if (!langParam && (dbLang === "en" || dbLang === "ar")) {
              setResolvedLang(dbLang);
              if (
                typeof languageContext?.setLanguage === "function" &&
                language !== dbLang
              ) {
                languageContext.setLanguage(dbLang);
              }
            }
          }
          unsubUser = onSnapshot(userRef, (docSnap) => {
            if (docSnap.exists()) {
              setWalletBalance(Number(docSnap.data().walletBalance ?? 0));
            }
          });
        } catch (err) {
          console.error("Error loading user data on checkout:", err);
        } finally {
          setLoading(false);
        }
      } else {
        setCurrentUser(null);
        setLoading(false);
        if (unsubUser) unsubUser();
      }
    });

    return () => {
      unsubAuth();
      if (unsubUser) unsubUser();
    };
  }, [langParam, language, languageContext]);

  useEffect(() => {
    if (!currentUser?.uid) return;

    const q = query(
      collection(db, "payment_methods"),
      where("userId", "==", currentUser.uid)
    );

    const unsubMethods = onSnapshot(q, (snapshot) => {
      const methods = snapshot.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      }));
      setPaymentMethods(methods);
      if (methods.length > 0 && !selectedMethodId) {
        setSelectedMethodId(methods[0].id);
      }
    });

    return () => unsubMethods();
  }, [currentUser, selectedMethodId]);

  const handleProceedPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || isSubmitting) return;
    setErrorMessage("");

    if (!currentUser?.uid) {
      setErrorMessage(t("الرجاء تسجيل الدخول أولاً ⚠️"));
      return;
    }

    if (validAmount <= 0) {
      setErrorMessage(t("مبلغ غير صحيح للدفع ❌"));
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);

    try {
      const targetOrderId = orderIdParam || requestIdParam || Date.now().toString();
      const response = await fetch(KASHIER_CHECKOUT_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          amount: validAmount,
          currency: currencyParam,
          orderId: targetOrderId,
          userId: currentUser.uid,
          requestId: requestIdParam || targetOrderId,
          collectionName: collectionParam,
          paymentMethodId: selectedMethodId || null,
          language: activeLanguage,
          displayLang: activeLanguage,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data?.success || !data?.paymentUrl) {
        throw new Error(data?.error || t("تعذر إنشاء جلسة الدفع عبر Kashier ❌"));
      }

      const redirectUrl = new URL(data.paymentUrl, window.location.origin);
      if (!redirectUrl.searchParams.has("lang")) {
        redirectUrl.searchParams.set("lang", activeLanguage);
      }
      if (!redirectUrl.searchParams.has("displayLang")) {
        redirectUrl.searchParams.set("displayLang", activeLanguage);
      }

      window.location.href = redirectUrl.toString();
    } catch (err: any) {
      console.error("Checkout initiation error:", err);
      setErrorMessage(err?.message || t("حدث خطأ أثناء بدء عملية الدفع ❌"));
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  return (
    <div
      className="max-w-xl mx-auto p-6 space-y-6"
      dir={isRtl ? "rtl" : "ltr"}
    >
      <div className="bg-white rounded-2xl shadow-xl border border-slate-100 p-6 space-y-6">
        {/* شعار المنصة والعنوان */}
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <img
              src="/logo.jpg"
              alt="LawyerLiveAI Logo"
              className="w-12 h-12 rounded-xl object-cover border border-slate-200 bg-slate-950"
            />
            <div className={isRtl ? "text-right" : "text-left"}>
              <h1 className="text-lg font-extrabold text-slate-900">
                {t("عملية الدفع")}
              </h1>
              <p className="text-xs text-slate-500">
                {t("محامي لايڤ AI")}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => !isSubmitting && router.back()}
            className="text-xs font-bold text-slate-600 hover:text-slate-900 disabled:opacity-50 disabled:pointer-events-none bg-slate-100 hover:bg-slate-200 px-3 py-2 rounded-xl transition"
          >
            {t("رجوع")}
          </button>
        </div>

        {/* ملخص العملية */}
        <div className="bg-slate-50 rounded-2xl p-4 space-y-2 border border-slate-100">
          <div className="flex justify-between items-center text-sm">
            <span className="text-slate-600 font-medium">{t("المبلغ المطلوب")}</span>
            <span className="font-extrabold text-slate-900 font-mono" dir="ltr">
              {validAmount.toFixed(2)} {currencyParam}
            </span>
          </div>

          {isWalletTopUp && validAmount > 0 && (
            <div className="flex justify-between items-center text-sm">
              <span className="text-slate-600 font-medium">
                {t("الرصيد المضاف للمحفظة (90%)")}
              </span>
              <span className="font-extrabold text-blue-700 font-mono" dir="ltr">
                {creditedPreview.toFixed(2)} {currencyParam}
              </span>
            </div>
          )}

          <div className="flex justify-between items-center text-xs text-slate-500 pt-1 border-t border-slate-200/70">
            <span>{t("رصيد المحفظة")}</span>
            <span className="font-mono font-bold text-slate-700" dir="ltr">
              {walletBalance.toFixed(2)} $
            </span>
          </div>

          {orderIdParam && (
            <div className="flex justify-between items-center text-xs text-slate-500">
              <span>{t("رقم العملية")}</span>
              <span className="font-mono text-slate-700">{orderIdParam}</span>
            </div>
          )}
        </div>

        {/* وسائل الدفع المحفوظة */}
        <form onSubmit={handleProceedPayment} className="space-y-4">
          <div className="space-y-2">
            <label className="block text-sm font-bold text-slate-800">
              {t("وسائل الدفع المسجلة")}
            </label>

            {paymentMethods.length === 0 ? (
              <p className="text-xs text-slate-500 bg-slate-50 p-3.5 rounded-xl border border-slate-100">
                {t("لا توجد وسائل دفع مسجلة حالياً و يمكنك المتابعة لإتمام الدفع")}
              </p>
            ) : (
              <div className="space-y-2">
                {paymentMethods.map((method: any) => (
                  <label
                    key={method.id}
                    className={`flex items-center justify-between p-3.5 rounded-xl border cursor-pointer transition ${
                      selectedMethodId === method.id
                        ? "border-blue-600 bg-blue-50/50"
                        : "border-slate-200 hover:border-slate-300 bg-white"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="checkoutMethod"
                        checked={selectedMethodId === method.id}
                        onChange={() => setSelectedMethodId(method.id)}
                        className="accent-blue-600"
                      />
                      <div>
                        <div className="text-xs font-bold text-slate-800">
                          {method.type === "wallet"
                            ? t("📱 محفظة إلكترونية")
                            : t("💳 بطاقة بنكية")}
                        </div>
                        <div className="text-xs font-mono text-slate-600" dir="ltr">
                          {method.displayNumber}
                        </div>
                      </div>
                    </div>
                  </label>
                ))}
              </div>
            )}
          </div>

          {errorMessage && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold">
              {errorMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting || validAmount <= 0}
            className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-sm shadow-md transition"
          >
            {isSubmitting ? t("جاري الدفع") : t("متابعة للدفع")}
          </button>
        </form>
      </div>
    </div>
  );
}

export default function PaymentCheckoutPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[60vh] flex items-center justify-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
        </div>
      }
    >
      <CheckoutContent />
    </Suspense>
  );
}