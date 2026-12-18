'use client';
export const dynamicParams = true;
import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { useChat } from '@/app/hooks/useChat';
import { auth, db } from '@/lib/firebase';
import { doc, getDoc, updateDoc, serverTimestamp, addDoc, collection, query, where, getDocs, onSnapshot, runTransaction } from 'firebase/firestore';
import { Send, Loader2, Star, CheckCircle2 } from 'lucide-react';
import { useLanguage } from '@/components/language-switcher';

export default function ChatPage({ params }: { params: Promise<{ id: string }> | { id: string } }) {
  const [resolvedId, setResolvedId] = useState<string>('');
  const searchParams = useSearchParams();
  const urlCol = searchParams.get('col');
  const { t, language } = useLanguage();
  
  const [resolvedCollection, setResolvedCollection] = useState<string>(urlCol || 'emergency_lawyer');
  const [text, setText] = useState('');
  const [taskData, setTaskData] = useState<any>(null);
  const [loadingTask, setLoadingTask] = useState(true);
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  
  const [rating, setRating] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRated, setIsRated] = useState(false);
  
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const expirationTriggeredRef = useRef(false);
  const currentUser = auth.currentUser;

  // فك الـ params سواء كانت Promise أو Object عادي
  useEffect(() => {
    Promise.resolve(params).then((p) => {
      if (p?.id) setResolvedId(p.id);
    });
  }, [params]);

  // تحديث حالة تواجد المستخدم في الشات (حتى يتمكن الطرف الآخر من معرفة أنه فاتح الشات ولن يُرسل له إشعار أو توست)
  useEffect(() => {
    if (!currentUser || !resolvedId) return;

    const updatePresence = async (isInChat: boolean) => {
      try {
        const docRef = doc(db, resolvedCollection, resolvedId);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          const data = docSnap.data();
          const fieldToUpdate = currentUser.uid === data.clientId ? 'clientInChat' : 'lawyerInChat';
          await updateDoc(docRef, { [fieldToUpdate]: isInChat });
        }
      } catch (err) {
        // تجاهل الصامت لو المستند قيد التحميل
      }
    };

    // عند دخول الصفحة، تسجيل أن المستخدم داخل الشات
    updatePresence(true);

    const handleVisibilityChange = () => {
      const visible = !document.hidden;
      updatePresence(visible);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      // عند مغادرة الصفحة، تسجيل أن المستخدم لم يعد داخل الشات
      updatePresence(false);
    };
  }, [currentUser, resolvedId, resolvedCollection]);

  // دالة تحويل 90% لمحفظة المحامي باستخدام Transactions لضمان الأمان التام ومنع التكرار نهائياً
  const creditLawyerWallet = async () => {
    if (!resolvedId || !resolvedCollection) return;
    const docRef = doc(db, resolvedCollection, resolvedId);

    try {
      await runTransaction(db, async (transaction) => {
        const taskSnap = await transaction.get(docRef);
        if (!taskSnap.exists()) return;
        
        const data = taskSnap.data();

        // حماية صارمة: منع تكرار التحويل نهائياً لو تم مسبقاً
        if (data.walletCredited) return;

        const acceptedPrice = Number(data.acceptedPrice || data.offeredPrice || 0);
        const lawyerId = data.assignedTo || data.lawyerId;
        const clientNameVal = data.clientName || taskData?.clientName || t('عميل');

        if (acceptedPrice > 0 && lawyerId) {
          const lawyerRef = doc(db, 'users', lawyerId);
          const lawyerSnap = await transaction.get(lawyerRef);

          const currentWallet = lawyerSnap.exists() ? Number(lawyerSnap.data().walletBalance || 0) : 0;
          const transferAmount = acceptedPrice * 0.9; // 90% للمحامي

          // 1. تحديث رصيد محفظة المحامي
          transaction.update(lawyerRef, {
            walletBalance: currentWallet + transferAmount,
            updatedAt: serverTimestamp()
          });

          // 2. توثيق المعاملة المالية في جدول transactions
          const transRef = doc(collection(db, 'transactions'));
          transaction.set(transRef, {
            userId: lawyerId,
            amount: transferAmount,
            type: 'credit',
            description: `أرباح استشارة قانونية 90% من قيمة العرض: ${acceptedPrice})`,
            createdAt: serverTimestamp()
          });

          // 3. إرسال إشعار للمحامي متضمنًا المبلغ المضاف بدقة
          const notifRef = doc(collection(db, 'notifications'));
          transaction.set(notifRef, {
            userId: lawyerId,
            title: t('💰 أتعاب الاستشارة'),
            message: `${t('تم اضافة اتعاب استشارة')} ${clientNameVal} ${t('لمحفظتك بقيمة')} ${transferAmount.toLocaleString()} $`,
            type: 'wallet_credited',
            isRead: false,
            link: `/wallet`,
            requestId: resolvedId,
            createdAt: serverTimestamp()
          });

          // 4. تعليم الطلب أنه اكتمل وتم تحويل الرصيد
          transaction.update(docRef, {
            walletCredited: true,
            status: 'completed',
            updatedAt: serverTimestamp()
          });
        } else {
          transaction.update(docRef, {
            status: 'completed',
            updatedAt: serverTimestamp()
          });
        }
      });
    } catch (error) {
      console.error("Error in financial transaction:", error);
    }
  };

  // جلب بيانات الطلب والاستماع اللحظي للـ Document (لحل مشكلة العداد الفوري)
  useEffect(() => {
    if (!resolvedId) return;

    let unsubscribeDoc: (() => void) | undefined;

    const resolveCollectionAndFetch = async () => {
      const collections = [urlCol, 'Lawyer_live', 'consultation_requests', 'emergency_lawyer'].filter(Boolean) as string[];
      const uniqueCols = Array.from(new Set(collections));

      let foundCol = urlCol || 'emergency_lawyer';
      let fetchedData: any = null;
      let activeDocRef: any = null;

      for (const col of uniqueCols) {
        try {
          const docRef = doc(db, col, resolvedId);
          const snap = await getDoc(docRef);
          if (snap.exists()) {
            foundCol = col;
            fetchedData = snap.data();
            setTaskData(fetchedData);
            activeDocRef = docRef;
            break;
          }
        } catch (e) {
          console.error("Error checking collection:", col, e);
        }
      }
      setResolvedCollection(foundCol);

      // الاستماع اللحظي لتحديثات المستند لتحديث العداد فوراً
      if (activeDocRef) {
        unsubscribeDoc = onSnapshot(activeDocRef, (docSnap) => {
          if (docSnap.exists()) {
            const data = docSnap.data();
            setTaskData(data);
            if (data.status === 'completed') {
              expirationTriggeredRef.current = true;
            }
            
            if (data.startTime) {
              const startTimeMs = data.startTime.toDate ? data.startTime.toDate().getTime() : new Date(data.startTime).getTime();
              const elapsed = Math.floor((Date.now() - startTimeMs) / 1000);
              const remaining = 900 - elapsed; // 15 دقيقة = 900 ثانية
              setTimeLeft(remaining > 0 ? remaining : 0);
            } else {
              setTimeLeft(null);
            }
          }
        });
      }

      try {
        const ratingsQuery = query(
          collection(db, 'ratings'),
          where('consultationId', '==', resolvedId)
        );
        const ratingsSnapshot = await getDocs(ratingsQuery);
        
        if (!ratingsSnapshot.empty || fetchedData?.status === 'completed') {
          setIsRated(true);
        }
      } catch (err) {
        console.error("Error checking ratings table:", err);
      }

      setLoadingTask(false);
    };

    resolveCollectionAndFetch();

    return () => {
      if (unsubscribeDoc) unsubscribeDoc();
    };
  }, [resolvedId, urlCol]);

  const { messages, sendMessage, loading, chatStatus, completeTask } = useChat(resolvedCollection, resolvedId, currentUser?.uid || '');
  
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const submitInlineRating = async () => {
    if (!resolvedId || rating === 0) return;
    setIsSubmitting(true);
    try {
      const clientNameVal = taskData?.clientName || currentUser?.displayName || t('عميل');
      const lawyerNameVal = taskData?.assignedToName || t('محامي');
      const finalLawyerId = taskData?.assignedTo || taskData?.lawyerId || '';
      const finalClientId = taskData?.clientId || currentUser?.uid || '';

      await addDoc(collection(db, 'ratings'), {
        consultationId: resolvedId,
        lawyerId: finalLawyerId,
        clientId: finalClientId,
        clientName: clientNameVal,
        lawyerName: lawyerNameVal,
        lawyerType: 'lawyer',
        rating,
        evaluatorId: currentUser?.uid || '',
        evaluatorRole: currentUser?.uid === finalLawyerId ? 'lawyer' : 'client',
        createdAt: serverTimestamp(),
      });

      // تنفيذ تحويل أتعاب المحامي بأمان عبر الـ Transaction
      await creditLawyerWallet();

      await completeTask();
      setIsRated(true);
    } catch (e) {
      console.error("Error updating rating:", e);
      alert(t('حدث خطأ أثناء حفظ التقييم.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  // تشغيل العداد التنازلي ثانية بثانية وقفل الشات مرة واحدة فقط عند انتهاء الوقت
  useEffect(() => {
    if (
      timeLeft !== null &&
      timeLeft <= 0 &&
      chatStatus === 'active' &&
      taskData?.status !== 'completed' &&
      !expirationTriggeredRef.current
    ) {
      expirationTriggeredRef.current = true;
      void creditLawyerWallet().then(() => completeTask());
    }
    const timer = setInterval(() => {
      setTimeLeft((prev) => (prev !== null && prev > 0 ? prev - 1 : prev));
    }, 1000);
    return () => clearInterval(timer);
  }, [timeLeft, chatStatus, taskData?.status, completeTask]);

  // إرسال الرسالة مع المعالجة الفورية للعداد ومنع إنشاء إشعار/توست نهائياً لو الشات مفتوح عند الطرف الآخر
  const handleSend = async () => {
    if (isTimeEnded || isCompletedState) return;
    if (text.trim() && currentUser && resolvedId && resolvedCollection) {
      const messageText = text;
      setText(''); // تفريغ الحقل فوراً

      try {
        const docRef = doc(db, resolvedCollection, resolvedId);
        const docSnap = await getDoc(docRef);
        
        if (docSnap.exists()) {
          const data = docSnap.data();
          
          // 1. تفعيل العداد لحظياً لو المحامي هو اللي بعت أول رسالة ولسه مفيش startTime
          if (!data.startTime) {
            const userDocRef = doc(db, 'users', currentUser.uid);
            const userSnap = await getDoc(userDocRef);
            if (userSnap.exists() && userSnap.data().userType === 'lawyer') {
              await updateDoc(docRef, { startTime: serverTimestamp() });
              setTimeLeft(900);
            }
          }

          // 2. التحقق الدقيق من حالة الطرف الآخر: هل هو فاتح الشات حالياً؟
          const isClientSender = currentUser.uid === data.clientId;
          const recipientId = isClientSender ? (data.assignedTo || data.lawyerId) : data.clientId;
          const isRecipientInChat = isClientSender ? (data.lawyerInChat === true) : (data.clientInChat === true);

          // 3. قاعدة عدم إنشاء إشعار أو توست نهائياً لو الطرف الآخر فاتح الشات وعينه عليه
          if (recipientId && !isRecipientInChat) {
            const senderName = currentUser.displayName || data.assignedToName || data.clientName || 'مستخدم';
            await addDoc(collection(db, 'notifications'), {
              userId: recipientId,
              title: t('💬 رسالة جديدة في دردشة الاستشارة'),
              message: `${t('لديك رسالة من')} ${senderName}`,
              type: 'unread_chat_message',
              isRead: false,
              link: `/chat/${resolvedId}?col=${resolvedCollection}`,
              requestId: resolvedId,
              createdAt: serverTimestamp()
            });
          }
        }
      } catch (err) {
        console.error("Error handling send actions:", err);
      }

      // إرسال الرسالة عبر الهوك
      sendMessage(messageText, { id: currentUser.uid, name: currentUser.displayName || 'عميل أو محامي' });
    }
  };

  if (loading || loadingTask || !resolvedId) {
    return <div className="h-dvh flex items-center justify-center"><Loader2 className="animate-spin text-indigo-600" size={40} /></div>;
  }

  const isTimeEnded = timeLeft !== null && timeLeft <= 0;
  const isCompletedState = chatStatus === 'completed' || taskData?.status === 'completed' || isRated;

  return (
    <div className="flex flex-col h-[calc(100dvh-80px)] overflow-hidden bg-slate-50 p-3 sm:p-4" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      
      {/* 1. رأس الصفحة والعداد */}
      <div className="p-3 sm:p-4 bg-white rounded-2xl shadow-sm mb-3 border border-slate-100 flex justify-between items-center gap-2 shrink-0">
        <h2 className="font-black text-slate-800 text-base sm:text-lg truncate">{t('الدردشة')}</h2>
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {timeLeft !== null && chatStatus === 'active' && !isCompletedState ? (
            <div className="font-black text-lg sm:text-xl text-blue-600 tabular-nums">
              {Math.floor(timeLeft / 60)}:{String(timeLeft % 60).padStart(2, '0')}
            </div>
          ) : (
            !isCompletedState && (
              <span className="text-[11px] sm:text-xs bg-slate-100 text-slate-500 font-bold px-2.5 sm:px-3 py-1 rounded-full">
                {t('يبدأ العداد عند تفاعل المحامي')}
              </span>
            )
          )}
        </div>
      </div>

      {/* 2. حاوية الرسائل */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3 sm:space-y-4 bg-white rounded-3xl shadow-inner border border-slate-100 flex flex-col">
        {messages.map((msg: any) => {
          const isMine = msg.senderId === currentUser?.uid;
          return (
            <div
              key={msg.id || Math.random()}
              className={`p-3 sm:p-4 rounded-2xl max-w-[85%] sm:max-w-[75%] ${
                isMine ? 'bg-indigo-600 text-white self-start' : 'bg-slate-100 text-slate-800 self-end'
              }`}
            >
              <p className="text-xs font-bold opacity-75 mb-1">{msg.senderName}</p>
              <p className="text-sm break-words">{msg.text}</p>
            </div>
          );
        })}
        <div ref={messagesEndRef} />
      </div>

      {/* 3. صندوق الإرسال أو التقييم */}
      <div className="mt-3 p-3 sm:p-4 bg-white rounded-2xl shadow-sm border border-slate-100 shrink-0">
        {isTimeEnded || isCompletedState ? (
          isRated ? (
            <div className="flex flex-col items-center py-1">
              <div className="flex flex-col items-center text-green-600 font-black">
                <CheckCircle2 className="w-10 h-10 mb-1 text-green-500" /> 
                {t('تم التقييم بنجاح')}
              </div>
              <p className="text-slate-400 text-xs mt-1">{t('انتهي الوقت وتم إغلاق المحادثة.')}</p>
            </div>
          ) : (
            <div className="flex flex-col items-center py-1">
              <p className="font-bold text-slate-700 mb-2 text-sm text-center">{t('انتهت المحادثة نرجو تقييم الخدمة:')}</p>
              <div className="flex gap-2 mb-3">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button key={star} onClick={() => setRating(star)} className={`text-2xl ${rating >= star ? 'text-yellow-400' : 'text-slate-200'}`}>
                    <Star fill={rating >= star ? "currentColor" : "none"} />
                  </button>
                ))}
              </div>
              <button onClick={submitInlineRating} disabled={isSubmitting || rating === 0} className="w-full py-2.5 bg-indigo-600 text-white rounded-xl font-black hover:bg-indigo-700 transition-all text-sm">
                {isSubmitting ? <Loader2 className="animate-spin mx-auto" /> : t('إرسال التقييم')}
              </button>
            </div>
          )
        ) : (
          <div className="flex gap-2 items-center">
            <input 
              type="text" 
              className="flex-1 min-w-0 p-2.5 bg-transparent outline-none text-slate-800 text-sm"
              placeholder={t('اكتب هنا')}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSend()}
            />
            <button onClick={handleSend} className="bg-indigo-600 text-white p-2.5 rounded-full hover:bg-indigo-700 shrink-0">
              <Send size={18} />
            </button>
          </div>
        )}
      </div>

    </div>
  );
}