'use client';
import React, { useState, useEffect } from 'react';
import { db } from '@/lib/firebase';
import { doc, getDoc, updateDoc, addDoc, setDoc, collection, serverTimestamp, query, where, getDocs, onSnapshot } from 'firebase/firestore';
import { useParams, useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Loader2, User, Siren, Star, ChevronDown, ChevronUp } from 'lucide-react';
import { useToast } from '@/app/hooks/use-toast';
import { useLanguage } from '@/components/language-switcher';

export default function TaskDetailsPage() {
  const params = useParams();
  const taskid = params.id || params.taskid;
  const router = useRouter();
  const [task, setTask] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [acceptingOfferId, setAcceptingOfferId] = useState<string | null>(null);
  const [lawyerData, setLawyerData] = useState<Record<string, { photo: string }>>({});
  const [lawyerRatings, setLawyerRatings] = useState<Record<string, { avg: number; count: number }>>({});
  const [activeCollection, setActiveCollection] = useState<string | null>(null);
  
  const [expandedOffers, setExpandedOffers] = useState<Record<string, boolean>>({});
  
  const { toast } = useToast();
  const { t, language } = useLanguage();

  const toggleExpand = (index: number) => {
    setExpandedOffers(prev => ({
      ...prev,
      [index]: !prev[index]
    }));
  };

  const handleAcceptOffer = async (offer: any) => {
    const lId = offer.bidderId || offer.lawyerId || offer.uid;
    const lName = offer.bidderName || offer.lawyerName || t('محامي');
    
    if (!taskid || !activeCollection || !lId) {
      toast({ variant: 'destructive', title: t("خطأ"), description: t("لم يتم التعرف على نوع الطلب أو المحامي.") });
      return;
    }

    const offerPrice = Number(offer.price || offer.fee || 0);
    const clientId = task?.clientId;

    if (!clientId) {
      toast({ variant: 'destructive', title: t("خطأ"), description: t("لم يتم تحديد معرف العميل.") });
      return;
    }

    setAcceptingOfferId(lId);

    try {
      const clientDocRef = doc(db, 'users', clientId);
      const clientSnap = await getDoc(clientDocRef);

      if (!clientSnap.exists()) {
        throw new Error(t("لم يتم العثور على بيانات حساب العميل."));
      }

      const clientData = clientSnap.data();
      const currentBalance = Number(clientData.walletBalance || 0);

      if (currentBalance < offerPrice) {
        toast({ 
          title: t("الدفع الإلكتروني"), 
          description: t("رصيد المحفظة لا يكفي، جاري إنشاء جلسة الدفع عبر كاشير...") 
        });

        const res = await fetch('/api/create-kashier-payment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            amount: offerPrice,
            currency: 'EGP',
            orderId: taskid,
            userId: clientId,
            lawyerId: lId,
            collection: activeCollection
          })
        });

        const data = await res.json();
        
        if (data.success && data.paymentUrl) {
          window.location.href = data.paymentUrl;
          return;
        } else {
          throw new Error(data.error || t("فشل في إنشاء رابط الدفع الإلكتروني"));
        }
      }

      const lawyerDocRef = doc(db, 'users', lId);
      const lawyerSnap = await getDoc(lawyerDocRef);
      const lData = lawyerSnap.exists() ? lawyerSnap.data() : {};
      const lawyerPhone = lData.phoneNumber || lData.phone || '';

      const newBalance = currentBalance - offerPrice;
      await updateDoc(clientDocRef, {
        walletBalance: newBalance,
        updatedAt: serverTimestamp()
      });

      const taskRef = doc(db, activeCollection, taskid as string);
      await updateDoc(taskRef, {
        status: 'active',
        assignedTo: lId,
        assignedToName: lName,
        assignedToPhone: lawyerPhone,
        acceptedPrice: offerPrice,
        offers: [],
        updatedAt: serverTimestamp()
      });

      const chatDocRef = doc(db, activeCollection, taskid as string, 'chat', 'chat');
      await setDoc(chatDocRef, {
        participants: [clientId, lId],
        createdAt: serverTimestamp(),
        lastMessage: t("تم قبول العرض و فتح الدردشة")
      }, { merge: true });

      const talkCollectionRef = collection(db, activeCollection, taskid as string, 'chat', 'chat', 'Talk');
      await addDoc(talkCollectionRef, {
        senderId: 'system',
        text: t("تم فتح الدردشة يمكنك البدء الآن"),
        createdAt: serverTimestamp()
      });

      const clientNameVal = task?.clientName || task?.clientNameVal || t('الموكل');
      const taskSubject = task?.subject || task?.situationDescription || t('الاستشارة القانونية');

      await addDoc(collection(db, 'notifications'), {
        userId: lId,
        title: `🤝 ${t('تم قبول عرضك من')} ${clientNameVal}`,
        message: `${t('على موضوع:')} (${taskSubject}) - ${t('تم فتح الدردشة يمكنك البدء الآن')}`,
        type: 'chat_opened',
        isRead: false,
        link: `/chat/${taskid}?col=${activeCollection}`,
        requestId: taskid,
        createdAt: serverTimestamp()
      });

      await addDoc(collection(db, 'transactions'), {
        userId: clientId,
        amount: offerPrice,
        type: 'deduction',
        description: `خصم قيمة الاستشارة وقبول العرض`,
        createdAt: serverTimestamp()
      });

      toast({ title: t("تم قبول العرض"), description: t("تم خصم القيمة بنجاح، تعيين المحامي وبدء الدردشة") });
      router.push(`/chat/${taskid}?col=${activeCollection}`);
    } catch (error: any) {
      console.error("خطأ أثناء قبول العرض:", error);
      toast({ variant: 'destructive', title: t("خطأ"), description: error.message || t("خطأ أثناء قبول العرض") });
      setAcceptingOfferId(null);
    }
  };

  useEffect(() => {
    if (!taskid) return;
    const collections = [ 'Lawyer_live', 'consultation_requests'];

    let unsubscribes: (() => void)[] = [];

    const initListeners = async () => {
      for (const col of collections) {
        const docRef = doc(db, col, taskid as string);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          setActiveCollection(col);
          
          const unsub = onSnapshot(docRef, async (docSnapshot) => {
            if (docSnapshot.exists()) {
              const data = docSnapshot.data();
              setTask(data);

              if (data.offers && Array.isArray(data.offers)) {
                const lawyerPhotos: Record<string, { photo: string }> = {};
                const ratingsMap: Record<string, { avg: number; count: number }> = {};

                await Promise.all(data.offers.map(async (offer: any) => {
                  const lId = offer.bidderId || offer.lawyerId || offer.uid;
                  if (lId) {
                    try {
                      const lawyerDoc = await getDoc(doc(db, 'users', lId));
                      if (lawyerDoc.exists()) {
                        const lData = lawyerDoc.data();
                        lawyerPhotos[lId] = {
                          photo: lData.photoURL || lData.photo || lData.avatar || ''
                        };
                      } else {
                        lawyerPhotos[lId] = { photo: '' };
                      }
                    } catch (e) {
                      lawyerPhotos[lId] = { photo: '' };
                    }

                    try {
                      const ratingsQuery = query(collection(db, 'ratings'), where('lawyerId', '==', lId));
                      const ratingsSnap = await getDocs(ratingsQuery);
                      if (!ratingsSnap.empty) {
                        let totalRating = 0;
                        let count = 0;
                        ratingsSnap.forEach((rDoc) => {
                          const rData = rDoc.data();
                          if (rData.rating) {
                            totalRating += Number(rData.rating);
                            count++;
                          }
                        });
                        ratingsMap[lId] = {
                          avg: count > 0 ? Number((totalRating / count).toFixed(1)) : 0,
                          count: count
                        };
                      } else {
                        ratingsMap[lId] = { avg: 0, count: 0 };
                      }
                    } catch (err) {
                      ratingsMap[lId] = { avg: 0, count: 0 };
                    }
                  }
                }));

                setLawyerData(lawyerPhotos);
                setLawyerRatings(ratingsMap);
              }
              setLoading(false);
            }
          });

          unsubscribes.push(unsub);
          break;
        }
      }
      setLoading(false);
    };

    initListeners();

    return () => {
      unsubscribes.forEach(unsub => unsub());
    };
  }, [taskid]);

  if (loading) return <div className="h-screen flex items-center justify-center bg-slate-50">
  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-black"></div>
</div>;

  if (!task) return <div className="p-10 text-center font-bold text-slate-600" dir={language === 'ar' ? 'rtl' : 'ltr'}>{t('عذراً، لم يتم العثور على هذا الطلب.')}</div>;

  const getTitle = () => {
    if (task.subject) return task.subject;
    if (task.situationDescription) return task.situationDescription;
    return task.summary || t('التفاصيل');
  };

  const sortedLatestOffers = Array.isArray(task.offers)
    ? [...task.offers]
        .sort((a: any, b: any) => {
          const timeA = a?.createdAt?.seconds
            ? a.createdAt.seconds * 1000
            : a?.createdAt
              ? new Date(a.createdAt).getTime()
              : 0;
          const timeB = b?.createdAt?.seconds
            ? b.createdAt.seconds * 1000
            : b?.createdAt
              ? new Date(b.createdAt).getTime()
              : 0;
          return timeB - timeA;
        })
        .slice(0, 10)
    : [];

  return (
    <div className="p-3.5 sm:p-8 max-w-xl mx-auto font-sans pt-4 sm:pt-8" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <div className="flex items-center justify-center gap-3 mb-4 sm:mb-6 bg-white p-4 sm:p-5 rounded-[2rem] shadow-sm border border-slate-100 text-center">
          <Siren className="text-rose-500 shrink-0" size={24} />
          <h1 className="text-sm sm:text-base font-black text-slate-800 line-clamp-1">{getTitle()}</h1>
      </div>

      <div className="space-y-3 max-h-[calc(100dvh-11.5rem)] sm:max-h-[calc(100vh-14rem)] overflow-y-auto pr-1 pl-1">
        {sortedLatestOffers.length > 0 ? (
          sortedLatestOffers.map((offer: any, index: number) => {
            const lId = offer.bidderId || offer.lawyerId || offer.uid;
            const lawyerName = offer.lawyerName || offer.bidderName || t('محامي');
            const lawyerPhoto = lawyerData[lId]?.photo || '';
            const lawyerRatingInfo = lawyerRatings[lId] || { avg: 0, count: 0 };
            const isThisAccepting = acceptingOfferId === lId;
            const isExpanded = !!expandedOffers[index];
            const offerNotes = offer.notes || offer.comment || offer.description || '';

            return (
              <Card key={index} className="p-4 sm:p-5 rounded-[1.5rem] border border-slate-100 shadow-sm bg-white hover:shadow-md transition-all overflow-hidden">
                <div className="flex items-center justify-between gap-3">
                  
                  {/* حاوية موحدة بـ direction LTR داخلياً لضمان تثبيت الصورة دائماً في اليسار والاسم بجاورها (أو العكس بشكل دقيق غير متأثر بانعكاس الـ RTL الكلي) */}
                  <div className="flex items-center gap-3 flex-grow min-w-0" dir={language === 'ar' ? 'rtl' : 'ltr'}>
                    
                    {/* الصورة */}
                    {lawyerPhoto ? (
                      <img src={lawyerPhoto} alt="Lawyer" className="w-11 h-11 rounded-full object-cover border border-slate-100 shrink-0" />
                    ) : (
                      <div className="bg-indigo-50 p-2.5 rounded-full shrink-0"><User className="text-indigo-600" size={18} /></div>
                    )}

                    {/* تفاصيل المحامي (الاسم، التقييم، والسعر) */}
                    <div className={`min-w-0 flex-grow ${language === 'ar' ? 'text-right' : 'text-left'}`}>
                      <p className="font-black text-slate-800 text-sm truncate">{lawyerName}</p>
                      
                      <div className={`flex items-center gap-1 mt-0.5 ${language === 'ar' ? 'flex-row-reverse justify-end' : 'flex-row justify-start'}`}>
                        <span className="text-[11px] font-bold text-slate-500 truncate">
                          {lawyerRatingInfo.count > 0 ? `${lawyerRatingInfo.avg} (${lawyerRatingInfo.count} ${t('تقييم')})` : t('لا توجد تقييمات')}
                        </span>
                        <Star size={12} className="text-yellow-400 fill-yellow-400 shrink-0" />
                      </div>

                      <p className="text-xs text-indigo-600 font-black mt-1">{t('السعر')} : {Number(offer.price || offer.fee || 0).toLocaleString()} $</p>
                    </div>

                  </div>

                  {/* أزرار القبول والتفاصيل */}
                  <div className="flex items-center gap-2 shrink-0">
                    <Button 
                      onClick={() => handleAcceptOffer(offer)} 
                      disabled={acceptingOfferId !== null || task.status === 'active'}
                      className="rounded-xl font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm px-4 h-9 text-xs"
                    >
                      {isThisAccepting ? t('جاري القبول') : t('قبول العرض')}
                    </Button>

                    {offerNotes && (
                      <button
                        onClick={() => toggleExpand(index)}
                        className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 transition-colors"
                        title={t('التفاصيل')}
                      >
                        {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                      </button>
                    )}
                  </div>
                </div>

                {isExpanded && offerNotes && (
                  <div className={`mt-3 pt-3 border-t border-slate-50 text-slate-600 text-xs font-medium leading-relaxed bg-slate-50/70 p-3 rounded-xl break-all ${language === 'ar' ? 'text-right' : 'text-left'}`}>
                    <p className="font-black text-slate-700 mb-1">{t('التفاصيل')}</p>
                    <p>{offerNotes}</p>
                  </div>
                )}
              </Card>
            );
          })
        ) : (
          <div className="bg-white p-10 rounded-[2rem] text-center shadow-sm border border-slate-100">
            <p className="text-slate-400 font-bold text-xs">{t('لا توجد عروض مقدمة لهذا الطلب')}</p>
          </div>
        )}
      </div>
    </div>
  );
}