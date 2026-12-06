'use client';

import React, { useState, useEffect } from 'react';
import { Card } from '@/components/ui/card';
import { Loader2, Star, CheckCircle2 } from 'lucide-react';
import { db } from '@/lib/firebase';
import { collection, addDoc, serverTimestamp, doc, updateDoc, query, where, getDocs, getDoc } from 'firebase/firestore';
import { useUser } from '@/app/firebase/provider';

interface RatingModalProps {
  consultationId: string;
  lawyerId: string;
  clientId: string;
  onClose: () => void;
  userRole?: 'lawyer' | 'client';
}

export default function RatingModal({ 
  consultationId, lawyerId, clientId, onClose, userRole = 'client' 
}: RatingModalProps) {
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [checking, setChecking] = useState(true);
  const { user } = useUser(); 

  // التحقق القاطع: لو الاستشارة مكتملة أو تم تقييمها مسبقاً، اقفل المودال فوراً ونهائياً
  useEffect(() => {
    const checkIfAlreadyRated = async () => {
      if (!consultationId) return;
      try {
        // 1. فحص جدول ratings هل فيه أي تقييم لنفس الـ consultationId
        const ratingsQuery = query(
          collection(db, 'ratings'),
          where('consultationId', '==', consultationId)
        );
        const ratingsSnapshot = await getDocs(ratingsQuery);
        
        if (!ratingsSnapshot.empty) {
          setIsSuccess(true);
          setChecking(false);
          return;
        }

        // 2. فحص حالة الاستشارة في consultation_requests
        const consultationDocRef = doc(db, 'consultation_requests', consultationId);
        const consultationSnap = await getDoc(consultationDocRef);
        
        if (consultationSnap.exists()) {
          const data = consultationSnap.data();
          if (data.status === 'completed') {
            setIsSuccess(true);
          }
        }
      } catch (error) {
        console.error("Error checking rating status:", error);
      } finally {
        setChecking(false);
      }
    };
    checkIfAlreadyRated();
  }, [consultationId]);

  const handleSubmit = async () => {
    if (!consultationId || !user || rating === 0) return;

    setIsLoading(true);
    try {
      // جلب المستند الأساسي للاستشارة لنضمن جلب الأسماء بدقة
      const consultationDocRef = doc(db, 'consultation_requests', consultationId);
      const consultationSnap = await getDoc(consultationDocRef);
      
      let clientNameVal = clientId;
      let lawyerNameVal = lawyerId;
      let finalLawyerId = lawyerId;
      let finalClientId = clientId;

      if (consultationSnap.exists()) {
        const data = consultationSnap.data();
        clientNameVal = data.clientName || clientId;
        lawyerNameVal = data.assignedToName || lawyerId;
        finalLawyerId = data.assignedTo || lawyerId;
        finalClientId = data.clientId || clientId;
      }

      // حفظ التقييم مع كافة الحقول المطلوبة بدقة
      await addDoc(collection(db, 'ratings'), {
        consultationId,
        lawyerId: finalLawyerId,
        clientId: finalClientId,
        clientName: clientNameVal,         // اسم العميل القادم من clientName
        lawyerName: lawyerNameVal,         // اسم المحامي القادم من assignedToName
        lawyerType: 'lawyer',              // طبيعي نوع المحامي لويار دائماً
        rating,
        evaluatorId: user.uid,
        evaluatorRole: userRole, 
        createdAt: serverTimestamp(),
      });

      // تحديث حالة الطلب إلى completed لمنع فتحه مرة أخرى نهائياً
      await updateDoc(consultationDocRef, {
        status: 'completed'
      });

      setIsSuccess(true);
    } catch (error) {
      console.error("Error saving rating:", error);
      alert("حدث خطأ أثناء حفظ التقييم.");
    } finally {
      setIsLoading(false);
    }
  };

  if (checking) return null;

  return (
    <div className="absolute inset-0 bg-white/90 flex items-center justify-center z-50 p-4" dir="rtl">
      <Card className="p-8 w-full max-w-sm text-center rounded-[2.5rem] shadow-2xl">
        {isSuccess ? (
          <div className="flex flex-col items-center">
            <CheckCircle2 className="w-16 h-16 text-green-500 mb-4" />
            <h2 className="text-xl font-black text-slate-800 mb-2">تم التقييم بنجاح</h2>
            <p className="text-slate-500 font-bold text-sm mb-6">شكراً لك، لقد تم إتمام وتقييم هذه الاستشارة مسبقاً ولا يمكن تكرارها.</p>
            <button 
              onClick={onClose} 
              className="w-full py-3 rounded-2xl bg-slate-100 text-slate-700 font-bold hover:bg-slate-200"
            >
              إغلاق
            </button>
          </div>
        ) : (
          <>
            <h2 className="text-xl font-black text-slate-800 mb-4">انتهت الدردشة</h2>
            <p className="text-slate-500 mb-6 font-bold text-sm">
              يرجى تقييم الخدمة لضمان الجودة.
            </p>
            
            <div className="flex justify-center gap-2 mb-8">
              {[1, 2, 3, 4, 5].map((star) => (
                <button 
                  key={star} 
                  type="button"
                  className={`text-3xl transition-colors ${
                    (hover || rating) >= star ? 'text-yellow-400' : 'text-slate-200'
                  }`}
                  onClick={() => setRating(star)}
                  onMouseEnter={() => setHover(star)}
                  onMouseLeave={() => setHover(0)}
                >
                  <Star fill={(hover || rating) >= star ? "currentColor" : "none"} />
                </button>
              ))}
            </div>

            <button 
              onClick={handleSubmit} 
              disabled={isLoading || rating === 0}
              className="w-full py-4 rounded-2xl bg-[#0f172a] text-white font-black hover:bg-slate-800 transition-all"
            >
              {isLoading ? <Loader2 className="animate-spin mx-auto" /> : 'إرسال التقييم'}
            </button>
          </>
        )}
      </Card>
    </div>
  );
}