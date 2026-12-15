'use client';
import React, { useEffect, useState, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { db, auth } from '@/lib/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc, updateDoc, setDoc, addDoc, collection, query, where, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { Loader2, CheckCircle2, AlertCircle, ArrowLeft, ArrowRight } from 'lucide-react';
import { useLanguage } from '@/components/language-switcher';
import { Button } from '@/components/ui/button';

function PaymentSuccessContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const orderId = searchParams.get('orderId');
  const collectionName = searchParams.get('col') || 'consultation_requests';
  
  const { t, language } = useLanguage();
  const isRtl = language === 'ar';

  const [statusKey, setStatusKey] = useState('جاري تأكيد الدفع، برجاء الانتظار...');
  const [hasError, setHasError] = useState(false);
  const [receiptDetails, setReceiptDetails] = useState<any>(null);

  // ⬅️ مسار الفشل (الرجوع لقائمة العروض حسب نوع الكولكشن الظاهر في قاعدة البيانات)
  const getFallbackRoute = () => {
    if (!orderId) return '/';

    if (collectionName === 'wallet_topups') {
      return '/payments';
    } else if (collectionName === 'colleague_requests') {
      // ⬅️ مسار فشل "خدمة من زميل": يرجع لصفحة الزملاء مع فتح الـ requestId لتظهر عروض الزملاء
      return `/lawyer/colleagues?requestId=${orderId}`;
    } else if (collectionName === 'emergency_lawyer') {
      // ⬅️ مسار فشل "طوارئ المحامين": يرجع لصفحة الطوارئ مع فتح الـ openId لتظهر عروض المحامين
      return `/emergency-lawyer?openId=${orderId}`;
    } else {
      // ⬅️ مسار فشل "الاستشارات العامة / consultation_requests": يرجع لصفحة تفاصيل الاستشارة وقائمة عروضها
      return `/consultations/${orderId}`;
    }
  };

  useEffect(() => {
    if (!orderId) {
      setHasError(true);
      setStatusKey('رقم الطلب غير موجود.');
      return;
    }

    // ربط خاص بعمليات شحن المحفظة (wallet_topups) مع الويب هوك والإيصال في notifications
    if (collectionName === 'wallet_topups') {
      let isMounted = true;
      let unsubOrder: (() => void) | undefined;
      let unsubNotifTarget: (() => void) | undefined;
      let unsubNotifUser: (() => void) | undefined;
      let redirectTimer: ReturnType<typeof setTimeout> | undefined;

      const finishTopUpSuccess = (details?: any) => {
        if (!isMounted) return;
        if (details) {
          setReceiptDetails(details);
        }
        setHasError(false);
        setStatusKey('تم الدفع بنجاح، برجاء الانتظار');
        if (!redirectTimer) {
          redirectTimer = setTimeout(() => {
            if (isMounted) {
              router.push('/payments');
            }
          }, 1500);
        }
      };

      const checkReceiptSnapshot = (snapshot: any) => {
        if (!isMounted) return;
        const docs = snapshot.docs.map((d: any) => ({ id: d.id, ...d.data() }));
        const matchedReceipt: any = docs.find((item: any) => {
          const isReceiptDoc = item.isReceipt === true || item.type === 'payment_success' || Boolean(item.receiptDetails);
          return isReceiptDoc && String(item.receiptDetails?.orderId || '') === String(orderId);
        });
        if (matchedReceipt) {
          finishTopUpSuccess(matchedReceipt.receiptDetails || null);
        }
      };

      const orderRef = doc(db, 'wallet_topups', orderId);
      unsubOrder = onSnapshot(orderRef, (snap) => {
        if (!isMounted) return;
        if (snap.exists()) {
          const data = snap.data();
          if (data?.status === 'completed' || data?.status === 'paid') {
            finishTopUpSuccess({
              orderId: orderId,
              transactionId: data?.transactionId,
              amountPaid: data?.grossAmount ?? data?.amount,
              creditedAmount: data?.creditedAmount,
              currency: 'EGP',
            });
          }
        }
      }, (err) => {
        console.error("Error watching wallet_topups doc:", err);
      });

      const unsubAuth = onAuthStateChanged(auth, (user) => {
        if (unsubNotifTarget) {
          unsubNotifTarget();
          unsubNotifTarget = undefined;
        }
        if (unsubNotifUser) {
          unsubNotifUser();
          unsubNotifUser = undefined;
        }
        if (!isMounted || !user) return;

        const targetQuery = query(
          collection(db, 'notifications'),
          where('targetUserId', '==', user.uid)
        );
        unsubNotifTarget = onSnapshot(targetQuery, checkReceiptSnapshot, (err) => {
          console.error("Error watching receipt notification (targetUserId):", err);
        });

        const userQuery = query(
          collection(db, 'notifications'),
          where('userId', '==', user.uid)
        );
        unsubNotifUser = onSnapshot(userQuery, checkReceiptSnapshot, (err) => {
          console.error("Error watching receipt notification (userId):", err);
        });
      });

      return () => {
        isMounted = false;
        if (unsubOrder) unsubOrder();
        if (unsubNotifTarget) unsubNotifTarget();
        if (unsubNotifUser) unsubNotifUser();
        if (redirectTimer) clearTimeout(redirectTimer);
        unsubAuth();
      };
    }

    const processSuccessfulPayment = async () => {
      try {
        const docRef = doc(db, collectionName, orderId);
        const docSnap = await getDoc(docRef);

        if (!docSnap.exists()) {
          setHasError(true);
          setStatusKey('لم يتم العثور على بيانات الطلب.');
          return;
        }

        const taskData = docSnap.data();
        const clientId = taskData.clientId || taskData.requesterId;
        const assignedLawyerId = taskData.assignedTo || taskData.lawyerId || taskData.assignedLawyerId;

        // 1. تحديث حالة الطلب في قاعدة البيانات حسب الكولكشن
        const newStatus = collectionName === 'colleague_requests' ? 'assigned' : 'active';
        await updateDoc(docRef, {
          status: newStatus,
          updatedAt: serverTimestamp()
        });

        // 2. إنشاء مستند الشات تلقائياً إذا لم يكن موجوداً (للخدمات التي تفتح محادثة)
        if (clientId && assignedLawyerId && collectionName !== 'emergency_lawyer') {
          const chatDocRef = doc(db, collectionName, orderId, 'chat', 'chat');
          await setDoc(chatDocRef, {
            participants: [clientId, assignedLawyerId],
            createdAt: serverTimestamp(),
            lastMessage: "تم الدفع بنجاح"
          }, { merge: true });

          const talkCollectionRef = collection(db, collectionName, orderId, 'chat', 'chat', 'Talk');
          await addDoc(talkCollectionRef, {
            senderId: 'system',
            text: "تم الدفع بنجاح",
            createdAt: serverTimestamp()
          });
        }

        setHasError(false);
        setStatusKey('تم الدفع بنجاح، برجاء الانتظار');

        // 3. ⬅️ مسارات التوجيه التلقائي بعد النجاح (حسب كل دور وخدمة من واقع الـ Collections) بعد ثانية ونصف
        setTimeout(() => {
          if (collectionName === 'colleague_requests') {
            // ⬅️ مسار نجاح "خدمة من زميل": يوجه لصفحة الزملاء وتحديداً كارت المهمة المعينة
            router.push(`/lawyer/colleagues?requestId=${orderId}`);
          } else if (collectionName === 'emergency_lawyer') {
            // ⬅️ مسار نجاح "طوارئ المحامين": يوجه لسجل الطوارئ مع فتح تفاصيل الطلب والمحامي المعين
            router.push(`/emergency-lawyer?openId=${orderId}`);
          } else {
            // ⬅️ مسار نجاح "الاستشارات العامة / consultation_requests": يوجه مباشرة لغرفة الشات النشطة
            router.push(`/chat/${orderId}?col=${collectionName}`);
          }
        }, 1500);

      } catch (error) {
        console.error("Error processing successful payment:", error);
        setHasError(true);
        setStatusKey('حدث خطأ أثناء معالجة الدفع، يرجى الإبلاغ عن مشكلة');
      }
    };

    processSuccessfulPayment();
  }, [orderId, collectionName, router]);

  return (
    <div className="h-screen w-screen fixed inset-0 bg-slate-50 flex flex-col items-center justify-center p-4 z-50 overflow-hidden" dir={isRtl ? 'rtl' : 'ltr'}>
      <div className="w-full max-w-sm flex flex-col items-center space-y-4">
        
        {/* هيدر اللوجو بتغليفك المحدد واستجابة اللغة */}
        <div className="flex items-center gap-3 bg-white p-4 rounded-[2rem] shadow-sm border border-slate-100 w-full justify-center">
          <div className="w-12 h-12 rounded-2xl overflow-hidden shadow-md bg-black border border-slate-900 p-0 flex items-center justify-center flex-shrink-0">
            <img 
              src="/logo.jpg" 
              alt="LawyerLiveAI Logo" 
              className="w-full h-full object-contain" 
            />
          </div>
          <div className={isRtl ? 'text-right' : 'text-left'}>
            <h1 className="text-base font-black text-slate-800">{t('محامي لايڤ AI')}</h1>
          </div>
        </div>

        {/* بطاقة الحالة (نجاح أو خطأ) */}
        <div className="bg-white p-8 rounded-[2rem] shadow-sm border border-slate-100 flex flex-col items-center w-full text-center space-y-4">
          <div className={`w-16 h-16 rounded-full flex items-center justify-center ${hasError ? 'bg-red-50 text-red-600' : 'bg-emerald-50 text-emerald-600'}`}>
            {hasError ? <AlertCircle size={32} /> : <CheckCircle2 size={32} />}
          </div>
          
          <h2 className="text-lg font-black text-slate-800">
            {hasError ? t('فشلت عملية الدفع') : t('تمت عملية الدفع بنجاح')}
          </h2>
          
          <p className="text-xs text-slate-500 font-medium">{t(statusKey)}</p>

          {receiptDetails && (
            <div className={`w-full text-xs text-slate-700 bg-slate-50 rounded-2xl p-3 border border-slate-100 space-y-1 ${isRtl ? 'text-right' : 'text-left'}`} dir={isRtl ? 'rtl' : 'ltr'}>
              {receiptDetails.orderId && (
                <div><span className="font-bold">{t('رقم العملية / الطلب')}:</span> <span className="font-mono">{receiptDetails.orderId}</span></div>
              )}
              {receiptDetails.transactionId && (
                <div><span className="font-bold">{t('رقم معاملة البوابة')}:</span> <span className="font-mono">{receiptDetails.transactionId}</span></div>
              )}
              {receiptDetails.amountPaid !== undefined && (
                <div><span className="font-bold">{t('المبلغ المدفوع')}:</span> <span className="font-mono">{receiptDetails.amountPaid} {receiptDetails.currency || 'EGP'}</span></div>
              )}
              {receiptDetails.creditedAmount !== undefined && (
                <div><span className="font-bold">{t('الرصيد المضاف للمحفظة (90%)')}:</span> <span className="font-mono text-blue-700 font-extrabold">{receiptDetails.creditedAmount} {receiptDetails.currency || 'EGP'}</span></div>
              )}
            </div>
          )}
          
          {hasError ? (
            <Button 
              onClick={() => router.push(getFallbackRoute())}
              className="mt-2 w-full bg-slate-900 hover:bg-slate-800 text-white rounded-xl flex items-center justify-center gap-2 text-xs font-bold"
            >
              {isRtl ? <ArrowRight size={16} /> : <ArrowLeft size={16} />}
              <span>{t('رجوع')}</span>
            </Button>
          ) : (
            <Loader2 className="animate-spin text-indigo-600 mt-2" size={24} />
          )}
        </div>

      </div>
    </div>
  );
}

export default function PaymentSuccessPage() {
  return (
    <Suspense
      fallback={
        <div className="h-screen w-screen flex items-center justify-center bg-slate-50">
          <Loader2 className="animate-spin text-indigo-600" size={28} />
        </div>
      }
    >
      <PaymentSuccessContent />
    </Suspense>
  );
}