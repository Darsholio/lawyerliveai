'use client';

import React, { useState, useEffect } from 'react';
import { db, auth } from '@/lib/firebase';
import { collection, query, where, onSnapshot, addDoc, serverTimestamp, doc, updateDoc, arrayUnion, getDoc, getDocs } from 'firebase/firestore';
import { useRouter } from 'next/navigation';
import { 
  MapPin, Clock, ArrowLeft, Loader2, DollarSign, Send, Phone, CheckCircle2, Zap, User, Star, Bell, ChevronDown, ChevronUp, X
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from "@/components/ui/input";
import { useToast } from '@/app/hooks/use-toast';
import { useLanguage } from '@/components/language-switcher';

const superAdminId = "XHRJQedcrcVNpSHGCwUWiCwlQdq2";

function isIosTasksDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    Capacitor?: { getPlatform?: () => string };
  };
  if (win.Capacitor?.getPlatform?.() === 'ios') return true;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /iPhone|iPad|iPod/i.test(ua);
}

// دالة حساب المسافة بدقة (Haversine Formula)
const calculateDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  if (!lat1 || !lon1 || !lat2 || !lon2) return null;
  const R = 6371; 
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = 
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c; 
};

const extractCoords = (rawLoc: any): { lat: number; lng: number } | null => {
  if (!rawLoc) return null;
  const nested = rawLoc?.coords || rawLoc;
  const lat = typeof nested?.lat === 'number' ? nested.lat : (typeof nested?.latitude === 'number' ? nested.latitude : null);
  const lng = typeof nested?.lng === 'number' ? nested.lng : (typeof nested?.longitude === 'number' ? nested.longitude : null);
  if (lat === null || lng === null) return null;
  return { lat, lng };
};

export default function LawyerTasksPage() {
  const [tasks, setTasks] = useState<any[]>([]);
  const [myOngoingTasks, setMyOngoingTasks] = useState<any[]>([]); 
  const [loading, setLoading] = useState(true);
  const [isIosDevice, setIsIosDevice] = useState(false);
  const [activeOfferTaskId, setActiveOfferTaskId] = useState<string | null>(null);
  const [inlineOfferPrice, setInlineOfferPrice] = useState('');
  const [isSubmittingOfferId, setIsSubmittingOfferId] = useState<string | null>(null);
  const [isRejectingId, setIsRejectingId] = useState<string | null>(null);
  const [expandedTasks, setExpandedTasks] = useState<{ [key: string]: boolean }>({});
  
  const currentLawyerId = auth.currentUser?.uid;
  const isSuperAdmin = currentLawyerId === superAdminId;
  const router = useRouter();
  const { toast } = useToast();
  const { t, language } = useLanguage();

  useEffect(() => {
    setIsIosDevice(isIosTasksDevice());
  }, []);

  const toggleExpand = (taskId: string) => {
    setExpandedTasks(prev => ({ ...prev, [taskId]: !prev[taskId] }));
  };

  const handleOpenInlineOffer = (taskId: string) => {
    if (activeOfferTaskId === taskId) {
      setActiveOfferTaskId(null);
      setInlineOfferPrice('');
      return;
    }
    setActiveOfferTaskId(taskId);
    setInlineOfferPrice('');
  };

  const handleCloseInlineOffer = () => {
    setActiveOfferTaskId(null);
    setInlineOfferPrice('');
  };

  useEffect(() => {
    const currentUser = auth.currentUser;
    if (!currentUser) return;

    const userIsSuperAdmin = currentUser.uid === superAdminId;

    let unsubscribeOpen: () => void;
    let unsubscribeAssigned: () => void;
    let unsubscribeConsultations: () => void;
    let unsubscribeLawyerLive: () => void;
    let timeCheckInterval: NodeJS.Timeout;

    const getLawyerDataAndFilterTasks = async () => {
      try {
        const userDoc = await getDoc(doc(db, 'users', currentUser.uid));
        const userData = userDoc.data();
        const currentCoords = extractCoords(userData?.currentLocation);

        let currentColleagueTasks: any[] = [];
        let currentConsultationTasks: any[] = [];
        let currentLiveTasks: any[] = [];

        const fetchClientRating = async (clientId: string) => {
          if (!clientId) return { rating: null, count: 0 };
          try {
            const ratingsQuery = query(
              collection(db, 'ratings'),
              where('clientId', '==', clientId)
            );
            const ratingSnap = await getDocs(ratingsQuery);
            
            if (ratingSnap.empty) return { rating: null, count: 0 };

            let totalScore = 0;
            let validCount = 0;
            
            ratingSnap.forEach((rDoc) => {
              const rData = rDoc.data();
              if (typeof rData.rating === 'number') {
                totalScore += rData.rating;
                validCount++;
              }
            });

            if (validCount === 0) return { rating: null, count: 0 };
            return {
              rating: Number((totalScore / validCount).toFixed(1)),
              count: validCount
            };
          } catch (e) {
            console.error("Error fetching rating:", e);
            return { rating: null, count: 0 };
          }
        };

        const handleDataUpdate = async (colleagueDocs: any[], consultationDocs: any[], liveDocs: any[]) => {
            const now = new Date().getTime();
            const maxDurationMs = 15 * 60 * 1000;

            const combinedRaw = [...colleagueDocs, ...consultationDocs, ...liveDocs]
            .map((task: any) => {
              const rawTaskLoc = task.locationCoords || task.userLocation || task.currentLocation || task.location;
              const taskCoords = extractCoords(rawTaskLoc);
              const distanceKm =
                currentCoords && taskCoords
                  ? calculateDistance(currentCoords.lat, currentCoords.lng, taskCoords.lat, taskCoords.lng)
                  : null;
              return { ...task, distanceKm };
            })
            .filter((task: any) => {
              const isMyTask = (task.requesterId === currentUser?.uid) || (task.clientId === currentUser?.uid);
              const alreadyBid = task.bidders?.some((b: any) => 
                (typeof b === 'string' ? b === currentUser?.uid : b.bidderId === currentUser?.uid)
              ) || task.offers?.some((o: any) => o.bidderId === currentUser?.uid);
              const alreadyDeclined = task.declinedLawyers?.some((d: any) =>
                typeof d === 'string' ? d === currentUser?.uid : d?.lawyerId === currentUser?.uid
              );
              
              if (isMyTask || alreadyBid || alreadyDeclined) return false;

              if (task.createdAt) {
                const createdTimeMs = task.createdAt.seconds 
                  ? task.createdAt.seconds * 1000 
                  : new Date(task.createdAt).getTime();
                
                if (now - createdTimeMs > maxDurationMs) {
                  return false; 
                }
              }

              // كوبري السوبر أدمن لطلبات consultation_requests فقط دون المساس ببقية الطلبات أو المحامين
              if (userIsSuperAdmin && task.source === 'consultation') {
                return true;
              }

              if (typeof task.distanceKm !== 'number') {
                return true; 
              }

              return task.distanceKm <= 10; 
            });

            const enrichedTasks = await Promise.all(
              combinedRaw.map(async (task) => {
                const targetClientId = task.clientId || task.requesterId;
                const ratingData = await fetchClientRating(targetClientId);
                return {
                  ...task,
                  clientRating: ratingData.rating,
                  ratingCount: ratingData.count
                };
              })
            );
            
            setTasks(enrichedTasks.sort((a: any, b: any) => {
              const timeA = a.createdAt?.seconds ? a.createdAt.seconds * 1000 : new Date(a.createdAt || 0).getTime();
              const timeB = b.createdAt?.seconds ? b.createdAt.seconds * 1000 : new Date(b.createdAt || 0).getTime();
              return timeB - timeA;
            }));
            setLoading(false);
        };

        const qOpen = query(collection(db, 'colleague_requests'), where('status', '==', 'open'));
        unsubscribeOpen = onSnapshot(qOpen, async (snapshot) => {
            currentColleagueTasks = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data(), source: 'colleague' }));
            await handleDataUpdate(currentColleagueTasks, currentConsultationTasks, currentLiveTasks);
        });

        const qConsultations = query(collection(db, 'consultation_requests'), where('status', '==', 'pending'));
        unsubscribeConsultations = onSnapshot(qConsultations, async (snapshot) => {
            currentConsultationTasks = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data(), source: 'consultation' }));
            await handleDataUpdate(currentColleagueTasks, currentConsultationTasks, currentLiveTasks);
        });

        const qLawyerLive = query(collection(db, 'Lawyer_live'), where('status', '==', 'pending'));
        unsubscribeLawyerLive = onSnapshot(qLawyerLive, async (snapshot) => {
            currentLiveTasks = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data(), source: 'live_client' }));
            await handleDataUpdate(currentColleagueTasks, currentConsultationTasks, currentLiveTasks);
        });

        timeCheckInterval = setInterval(async () => {
          await handleDataUpdate(currentColleagueTasks, currentConsultationTasks, currentLiveTasks);
        }, 60 * 1000);

        const qAssigned = query(collection(db, 'colleague_requests'), where('assignedTo', '==', currentUser.uid), where('status', '==', 'assigned'));
        unsubscribeAssigned = onSnapshot(qAssigned, (snapshot) => {
            setMyOngoingTasks(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
        });

      } catch (error) {
        console.error("Error fetching tasks:", error);
        setLoading(false);
      }
    };

    getLawyerDataAndFilterTasks();
    
    return () => {
        unsubscribeOpen?.();
        unsubscribeAssigned?.();
        unsubscribeConsultations?.();
        unsubscribeLawyerLive?.();
        if (timeCheckInterval) clearInterval(timeCheckInterval);
    };
  }, []);

  const handleRejectTask = async (task: any) => {
    const currentUser = auth.currentUser;
    if (!currentUser) return;

    setIsRejectingId(task.id);
    try {
      let collectionName = 'colleague_requests';
      if (task.source === 'consultation') collectionName = 'consultation_requests';
      if (task.source === 'live_client') collectionName = 'Lawyer_live';

      const taskRef = doc(db, collectionName, task.id);
      await updateDoc(taskRef, {
        declinedLawyers: arrayUnion(currentUser.uid)
      });

      toast({ title: t("تم تجاهل الطلب") });
    } catch (error) {
      console.error("Error rejecting task:", error);
      toast({ variant: 'destructive', title: t("حدث خطأ، حاول مرة أخرى") });
    } finally {
      setIsRejectingId(null);
    }
  };

  const handleSubmitOffer = async (targetTask: any, rawPrice?: string) => {
    if (!targetTask || isSubmittingOfferId === targetTask.id) return;
    const cleanFee = (rawPrice ?? inlineOfferPrice).replace(/\D/g, '');
    const numericPrice = Number(cleanFee);

    if (!cleanFee || isNaN(numericPrice) || numericPrice < 300 || numericPrice > 10000) {
      toast({ variant: 'destructive', title: t("قيمة العرض غير مناسبة"), description: t("يجب أن تكون الأتعاب بين 300 و 10,000") });
      return;
    }

    setIsSubmittingOfferId(targetTask.id);
    try {
      const currentUser = auth.currentUser;
      if (!currentUser) return;

      let collectionName = 'colleague_requests';
      if (targetTask.source === 'consultation') collectionName = 'consultation_requests';
      if (targetTask.source === 'live_client') collectionName = 'Lawyer_live';

      const taskRef = doc(db, collectionName, targetTask.id);

      await updateDoc(taskRef, {
        bidders: arrayUnion(currentUser.uid),
        offers: arrayUnion({
          bidderId: currentUser.uid,
          bidderName: currentUser.displayName || t('زميل'),
          bidderPhone: currentUser.phoneNumber || '',
          price: numericPrice,
          createdAt: new Date().toISOString(),
          status: 'pending'
        })
      });

      await addDoc(collection(db, 'notifications'), {
        senderId: currentUser.uid,
        targetUserId: targetTask.requesterId || targetTask.clientId,
        title: `${t("عرض سعر من")} ${currentUser.displayName || t('محام')} ${t("بقيمة")} ${numericPrice} ${t("جنيه")} : ${targetTask.subject || targetTask.taskDescription || t('عام')}`,
        type: 'consultation_new_offer',
        imageUrl: "https://firebasestorage.googleapis.com/v0/b/studio-4874747706-60478.firebasestorage.app/o/Notification%20icons%2F1789238945154%20(2).png?alt=media&token=d2e545c4-5b64-453c-ac00-fb4ccf8e93f9",
        requestId: targetTask.id,
        createdAt: serverTimestamp(),
        isRead: false,
        pushed: false
      });

      toast({ title: t("تم إرسال عرضك ✅") });
      setActiveOfferTaskId(null);
      setInlineOfferPrice('');
    } catch (error) {
      console.error("Error submitting offer:", error);
      toast({ variant: 'destructive', title: t("خطأ") });
    } finally {
      setIsSubmittingOfferId(null);
    }
  };

  if (loading) return (
    <div className="h-screen flex items-center justify-center bg-slate-50">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-black"></div>
    </div>
  );

  return (
    <div
      className={
        isIosDevice
          ? "fixed inset-0 h-dvh w-full box-border overflow-hidden bg-[#f8fafc] pb-4 px-3.5 flex flex-col z-10"
          : "h-[calc(100vh-5rem)] overflow-hidden bg-[#f8fafc] pt-4 px-4 flex flex-col"
      }
      style={
        isIosDevice
          ? { paddingTop: 'calc(env(safe-area-inset-top, 0px) + 84px)' }
          : undefined
      }
      dir={language === 'ar' ? 'rtl' : 'ltr'}
    >
      <div className="max-w-2xl mx-auto w-full flex flex-col h-full min-h-0 space-y-4 pb-4">
        
       {/* Header */}
       <div className="flex items-center justify-between bg-white p-4 rounded-[2rem] shadow-sm border border-slate-100 shrink-0">
         <div className="flex items-center gap-3">
           <div className="w-12 h-12 rounded-2xl overflow-hidden shadow-md bg-black border border-slate-900 p-0 flex items-center justify-center flex-shrink-0">
             <img 
               src="/logo.jpg" 
               alt="LawyerLive Logo" 
               className="w-full h-full object-contain" 
             />
           </div>
           <div>
             <h1 className="text-lg font-black text-slate-800 tracking-tight">{t("سجل المهمات")}</h1>
           </div>
         </div>
       </div>

       {/* قائمة المهام (رادار) - مساحة التمرير الوحيدة */}
       <div className="flex-1 min-h-0 overflow-y-auto space-y-3.5 pr-1 pl-1"> 
         {tasks.filter(task => {
           const isPending = (!task.status || task.status === 'pending');
           const hasAlreadyBidded = task.bidders?.some((b: any) => 
             typeof b === 'string' ? b === currentLawyerId : b?.bidderId === currentLawyerId
           ) || task.offers?.some((o: any) => o.bidderId === currentLawyerId);
           const hasDeclined = task.declinedLawyers?.some((d: any) =>
             typeof d === 'string' ? d === currentLawyerId : d?.lawyerId === currentLawyerId
           );

           return isPending && !hasAlreadyBidded && !hasDeclined;
         }).length === 0 ? (
           <div className="bg-white p-12 rounded-[3rem] text-center border-2 border-dashed border-slate-200">
             <p className="text-slate-400 font-bold">{t("لا يوجد مهمات حالياً")}</p>
           </div>
         ) : (
           tasks
             .filter(task => {
               const isPending = (!task.status || task.status === 'pending');
               const hasAlreadyBidded = task.bidders?.some((b: any) => 
                 typeof b === 'string' ? b === currentLawyerId : b?.bidderId === currentLawyerId
               ) || task.offers?.some((o: any) => o.bidderId === currentLawyerId);
               const hasDeclined = task.declinedLawyers?.some((d: any) =>
                 typeof d === 'string' ? d === currentLawyerId : d?.lawyerId === currentLawyerId
               );
               
               return isPending && !hasAlreadyBidded && !hasDeclined;
             })
             .map((task) => {
               const isExpanded = expandedTasks[task.id];
               const isOfferBoxOpen = activeOfferTaskId === task.id;
               const isSubmittingThisOffer = isSubmittingOfferId === task.id;

               return (
                 <div key={task.id} className={`bg-white p-3.5 sm:p-4 rounded-2xl border ${task.source === 'live_client' ? 'border-rose-200 shadow-rose-50' : task.source === 'consultation' ? 'border-amber-200 shadow-amber-50' : 'border-slate-100'} shadow-sm relative overflow-hidden transition-all hover:shadow-md`}>
                   <div className="flex justify-between items-start gap-2 mb-3">
                     <div className="space-y-1 min-w-0">
                       <h3 className="font-black text-slate-900 text-base sm:text-lg leading-snug">
                         {task.source === 'consultation' ? t('استشارة من عميل') : ''}
                       </h3>
                       <div className="flex items-center gap-2 text-slate-400 text-xs font-bold flex-wrap">
                         {typeof task.distanceKm === 'number' && (
                           <span className="inline-flex items-center gap-1 text-[11px] bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full font-black border border-blue-200">
                             <MapPin size={12} className="text-blue-600" />
                             {language === 'ar' ? `يبعد ${task.distanceKm.toFixed(1)} كم` : `${task.distanceKm.toFixed(1)} km away`}
                           </span>
                         )}
                         {task.clientRating !== null && (
                           <span className={`inline-flex items-center gap-1 text-[11px] bg-amber-50 text-amber-700 px-2 py-0.5 rounded-full font-black border border-amber-200 ${language === 'ar' ? 'mr-1' : 'ml-1'}`}>
                             <Star size={12} className="fill-amber-400 text-amber-400" />
                             {task.clientRating} <span className="text-[9px] text-slate-400 font-normal">({task.ratingCount})</span>
                           </span>
                         )}
                       </div>
                     </div>
                     <div className={`px-3 py-1 rounded-full text-[9px] font-black shrink-0 ${task.source === 'live_client' ? 'bg-rose-100 text-rose-700' : task.source === 'consultation' ? 'bg-amber-100 text-amber-700' : 'bg-indigo-50 text-indigo-600'}`}>
                       {task.source === 'consultation' ? t('استشارة من عميل') : ''}
                     </div>
                   </div>

                   <div className="bg-slate-50/60 p-3.5 rounded-2xl mb-3 space-y-2">
                     <p className="text-indigo-600 font-black text-[11px]">{t("التفاصيل")}</p>
                     <p className="text-slate-600 text-xs sm:text-sm leading-relaxed font-medium break-words">
                       {task.taskDescription || task.description || task.subject || t('لا يوجد تفاصيل إضافية')}
                     </p>

                     {task.summary && (
                       <div className="pt-2 border-t border-slate-200/60 mt-2">
                         <button 
                           type="button"
                           onClick={() => toggleExpand(task.id)}
                           className="flex items-center justify-between w-full text-xs font-black text-indigo-600 hover:text-indigo-700 py-1"
                         >
                           <span>{isExpanded ? t('إخفاء') : t('المزيد')}</span>
                           {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                         </button>

                         {isExpanded && (
                           <div className="mt-2 text-xs text-slate-600 bg-white p-3 rounded-xl border border-slate-100 leading-relaxed font-normal break-words">
                             <p className="font-bold text-slate-700 mb-1">{t("ملخص")}</p>
                             {task.summary}
                           </div>
                         )}
                       </div>
                     )}
                   </div>

                   <div className="flex items-center justify-between gap-2 pt-2.5 mt-2.5 border-t border-slate-100 flex-wrap">
                     <div className="flex items-center gap-1.5 text-slate-400 font-black text-[10px] shrink-0">
                       <Clock size={14} /> {task.sessionDate || t('الآن')}
                     </div>

                     <div className="flex items-center gap-2 sm:gap-3 flex-1 justify-end flex-wrap">
                       {isOfferBoxOpen ? (
                         <div className="flex items-center gap-1.5 bg-slate-50 border border-indigo-200 rounded-xl p-1">
                           <Input
                             type="text"
                             inputMode="numeric"
                             placeholder={t('اكتب هنا')}
                             value={inlineOfferPrice}
                             onChange={(e) => {
                               const val = e.target.value.replace(/\D/g, '');
                               setInlineOfferPrice(val);
                             }}
                             disabled={isSubmittingThisOffer}
                             className="w-24 sm:w-28 h-8 rounded-lg bg-white border-slate-200 font-black text-xs text-center px-2"
                           />
                           <button
                             type="button"
                             onClick={handleCloseInlineOffer}
                             disabled={isSubmittingThisOffer}
                             aria-label={t('إلغاء')}
                             className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-200/70 transition-colors"
                           >
                             <X size={14} />
                           </button>
                         </div>
                       ) : (
                         <Button 
                           type="button"
                           onClick={() => handleRejectTask(task)}
                           disabled={isRejectingId === task.id}
                           className="bg-orange-500 hover:bg-orange-600 text-white font-bold text-xs h-9 px-3 sm:px-4 rounded-xl transition-all"
                         >
                           {isRejectingId === task.id ? <Loader2 className="h-4 w-4 animate-spin text-white" /> : t('آسف لا أستطيع')}
                         </Button>
                       )}

                       {isOfferBoxOpen ? (
                         <Button
                           type="button"
                           onClick={() => handleSubmitOffer(task, inlineOfferPrice)}
                           disabled={isSubmittingThisOffer}
                           className="bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl px-3.5 sm:px-4 h-9 font-bold text-xs gap-1.5 shadow-sm"
                         >
                           {isSubmittingThisOffer ? <Loader2 className="h-3.5 w-3.5 animate-spin text-white" /> : <Send size={13} />}
                           <span>{t('إرسال')}</span>
                         </Button>
                       ) : (
                         <Button
                           type="button"
                           onClick={() => handleOpenInlineOffer(task.id)}
                           disabled={isSubmittingThisOffer}
                           className="bg-slate-900 hover:bg-slate-800 text-white rounded-xl px-3.5 sm:px-4 h-9 font-bold text-xs gap-1.5 shadow-sm"
                         >
                           <DollarSign size={13} /> {t('قدم عرض')}
                         </Button>
                       )}
                     </div>
                   </div>
                 </div>
               );
             })
         )}
       </div>
      </div>
    </div>
  );
}