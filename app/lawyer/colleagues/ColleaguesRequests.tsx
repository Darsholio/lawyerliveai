'use client';
import React, { useState, useEffect, useRef } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Plus, Search, ArrowUpCircle, ArrowDownCircle, AlertCircle } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import GooglePlacesAutocomplete, { geocodeByPlaceId, getLatLng } from 'react-google-places-autocomplete';
import { db } from '@/lib/firebase';
import { getAuth  } from 'firebase/auth';
import { collection, addDoc, serverTimestamp, query, orderBy, onSnapshot, updateDoc, doc, getDoc, getDocs, arrayUnion, increment } from 'firebase/firestore';
import { useToast } from "../../hooks/use-toast";
import { useSearchParams } from 'next/navigation';
import { useLanguage } from '@/components/language-switcher';

const auth = getAuth();
const user = auth.currentUser;

function isIosColleaguesDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    Capacitor?: { getPlatform?: () => string };
  };
  if (win.Capacitor?.getPlatform?.() === 'ios') return true;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /iPhone|iPad|iPod/i.test(ua);
}

// --- دوال مساعدة ---
const calculateDistance = (loc1: any, loc2: any) => {
  if (!loc1 || !loc2 || typeof loc1.lat !== 'number' || typeof loc2.lat !== 'number') return Infinity;
  const R = 6371;
  const dLat = (loc2.lat - loc1.lat) * Math.PI / 180;
  const dLon = (loc2.lng - loc1.lng) * Math.PI / 180;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(loc1.lat * Math.PI / 180) * Math.cos(loc2.lat * Math.PI / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const formatDate = (timestamp: any, currentLang: string = 'ar') => {
  if (!timestamp) return "";
  const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
  return date.toLocaleString(currentLang === 'ar' ? 'ar-EG' : 'en-US', { 
    day: '2-digit', 
    month: '2-digit', 
    year: 'numeric', 
    hour: '2-digit', 
    minute: '2-digit', 
    hour12: true 
  });
};

export default function ColleaguesPage() {
  const auth = getAuth();
  const { toast } = useToast();
  const currentUserId = auth.currentUser?.uid;
  const { t, language } = useLanguage();
  
  // States
  const [isIosDevice, setIsIosDevice] = useState(false);
  const [requests, setRequests] = useState<any[]>([]);
  const [userData, setUserData] = useState<any>(null);
  const [serviceType, setServiceType] = useState<'session' | 'other' | null>(null);
  const notifiedBidsRef = useRef<{ [key: string]: number }>({});
  const notifiedRequestsRef = useRef<Set<string>>(new Set());
  const notifiedCommentsRef = useRef<Set<string>>(new Set());
  const hasOpenedFromParamRef = useRef(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [open, setOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [biddingReqId, setBiddingReqId] = useState<string | null>(null);
  const [decliningId, setDecliningId] = useState<string | null>(null);
  const [submittingCommentId, setSubmittingCommentId] = useState<string | null>(null);
  const [acceptingBidKey, setAcceptingBidKey] = useState<string | null>(null);
  const [ratingReqId, setRatingReqId] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);
  const [error, setError] = useState("");
  const [comment, setComment] = useState('');
  const [rating, setRating] = useState(0);
  const [isRated, setIsRated] = useState(false);
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [betrayalId, setBetrayalId] = useState<string | null>(null);
  const [betrayalConfirmReq, setBetrayalConfirmReq] = useState<any>(null);
  const [declinedRequests, setDeclinedRequests] = useState({});
  const [confirmingBid, setConfirmingBid] = useState<any>(null);
  const isInitialMount = useRef(true);
  const [formData, setFormData] = useState({
    court: '', clientName: '', opponentName: '', circuit: '', date: '', description: '', location: { address: '', lat: 0, lng: 0 }
  });

  useEffect(() => {
    setIsIosDevice(isIosColleaguesDevice());
  }, []);
  
  const handleCannotHelp = async (reqId: string) => {
    if (!auth.currentUser || decliningId === reqId) return;
    try {
      setDecliningId(reqId);
      setIsSubmitting(true);
      const reqRef = doc(db, "colleague_requests", reqId);
      await updateDoc(reqRef, {
        declinedLawyers: arrayUnion(auth.currentUser.uid)
      });

      toast({
        title: t("تم الاعتذار عن الطلب"),
        description: t("تم تسجيل ردك بنجاح"),
      });
    } catch (error) {
      console.error("Error declining request:", error);
      toast({
        title: t("خطأ"),
        description: t("حدث خطأ أثناء تسجيل الاعتذار"),
        variant: "destructive"
      });
    } finally {
      setDecliningId(null);
      setIsSubmitting(false);
    }
  };

  useEffect(() => {
    const fetchUserData = async () => {
      if (auth.currentUser) {
        const userDoc = await getDoc(doc(db, "users", auth.currentUser.uid));
        if (userDoc.exists()) setUserData(userDoc.data());
      }
    };
    fetchUserData();
  }, [auth.currentUser]);

  useEffect(() => {
    if (!currentUserId) {
      setRequests([]);
      return;
    }
    const q = query(
      collection(db, 'colleague_requests'), 
      orderBy('createdAt', 'desc')
    );
    
    const unsubscribe = onSnapshot(q, (snapshot) => {
      if (getAuth().currentUser) {
        setRequests(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
      }
    }, (error) => {
      if (!getAuth().currentUser) return;
      console.error("خطأ", error.message);
    });

    return () => unsubscribe();
  }, [currentUserId]);

  useEffect(() => {
    if (!currentUserId || !Array.isArray(requests) || requests.length === 0) return;

    // استخدام دالة داخلية async لتمكين استخدام await دون أخطاء
    const processRequests = async () => {
      for (const req of requests) {
        const isAssignedToMe = req.assignedLawyerId === currentUserId;
        const isRequester = req.requesterId === currentUserId;
        
        const storageKey = `notified_task_${req.id}`;
        const hasBeenNotified = sessionStorage.getItem(storageKey);
        
        if (req.status === 'assigned' && isAssignedToMe && !hasBeenNotified) {
            // إذا أردت حفظ إشعار في الفايرستور عند التعيين تلقائياً:
            try {
              await addDoc(collection(db, 'notifications'), {
                senderId: req.requesterId,
                targetUserId: req.assignedLawyerId,
                userId: req.assignedLawyerId,
                targetRole: 'lawyer',
                title: t("🎉 مبروك ! تم اختيارك للمهمة"),
                message: `${t('الطلب الخاص بـ')} (${req.clientName || t('العميل')}) ${t('مسند إليك')}`,
                type: 'colleague_task_assigned',
                requestId: req.id,
                read: false,
                pushed: false,
                createdAt: serverTimestamp()
              });
            } catch (e) {
              console.error("Error adding notification:", e);
            }

            setTimeout(() => {
                toast({
                    title: t("🎉 مبروك ! تم اختيارك للمهمة"),
                    description: `${t('الطلب الخاص بـ')} (${req.clientName || t('العميل')}) ${t('مسند إليك')}`,
                });
            }, 0);
            
            sessionStorage.setItem(storageKey, 'true');
            if (notifiedRequestsRef?.current) {
              notifiedRequestsRef.current.add(req.id);
            }
        }

        if (isRequester && req.lawyerComment) {
          const commentStorageKey = `notified_comment_${req.id}`;
          const savedComment = sessionStorage.getItem(commentStorageKey);

          if (isInitialMount.current) {
            if (!savedComment) {
              sessionStorage.setItem(commentStorageKey, req.lawyerComment);
            }
          } else {
            if (savedComment !== req.lawyerComment) {
              setTimeout(() => {
                toast({
                  title: t("📄 تعليق جديد"),
                  description: `${t('الزميل')} ${req.assignedLawyerName} ${t('أرسل تعليق جديد بخصوص طلبك')} ${req.clientName}.`, 
                });
              }, 0);
              sessionStorage.setItem(commentStorageKey, req.lawyerComment);
            }
          }
        }

        const bidders = req.bidders || [];
        
        if (notifiedBidsRef.current[req.id] === undefined) {
            notifiedBidsRef.current[req.id] = bidders.length;
            continue;
        }

        const previousBiddersCount = notifiedBidsRef.current[req.id];
        const latestBid = bidders[bidders.length - 1];

        if (isRequester && bidders.length > previousBiddersCount) {
          const lawyerName = latestBid?.lawyerName || t("زميل");
          const clientName = req.clientName || t("العميل");
          const bidOffer = latestBid?.offer || latestBid?.price || t("غير محدد");
          
          setTimeout(() => {
            toast({
              title: t("عرض جديد على مهمتك 💼"),
              description: `${t('الزميل')} ${lawyerName} ${t('قد قدم عرض')} ${bidOffer} $ ${t('على مهمة الموكل')} ${clientName}.`,
            });
          }, 0);
          
          notifiedBidsRef.current[req.id] = bidders.length;
        }
      }
    };

    processRequests();

    if (isInitialMount.current) {
      isInitialMount.current = false;
    }
  }, [requests, currentUserId, toast, t]);
  
  const searchParams = useSearchParams();
  const requestIdParam = searchParams.get('requestId');

  useEffect(() => {
      if (requestIdParam && requests && requests.length > 0 && !hasOpenedFromParamRef.current) {
          hasOpenedFromParamRef.current = true;
          const timer = setTimeout(() => {
              const cardElement = document.getElementById(`task-card-${requestIdParam}`);
              if (cardElement) {
                  cardElement.click();
              }
          }, 300);
          return () => clearTimeout(timer);
      }
  }, [requestIdParam, requests]);
  
  const markAsViewed = async (reqId: string, currentViewers: string[]) => {
    const userId = auth.currentUser?.uid;
    if (!userId || currentViewers?.includes(userId)) return;
    try {
      await updateDoc(doc(db, 'colleague_requests', reqId), {
        viewedBy: arrayUnion(userId)
      });
    } catch (e) {
      console.error("Error updating view status:", e);
    }
  };

  const handleSubmitComment = async (reqId: string, text: string) => {
    if (!text.trim() || submittingCommentId === reqId) return;
    const req = requests.find((item: any) => item.id === reqId);
    if (!req) return;
  
    try {
      setSubmittingCommentId(reqId);
      await updateDoc(doc(db, 'colleague_requests', reqId), {
        lawyerComment: text,
        commentTimestamp: serverTimestamp(),
        lawyerCommentsCount: increment(1)
      });
  
      await addDoc(collection(db, "notifications"), {
        userId: req.requesterId,
        targetRole: 'lawyer',
        type: "new_comment",
        title: t("📄 تعليق جديد"),
        imageUrl: "https://firebasestorage.googleapis.com/v0/b/studio-4874747706-60478.firebasestorage.app/o/Notification%20icons%2F1789238945154%20(2).png?alt=media&token=d2e545c4-5b64-453c-ac00-fb4ccf8e93f9",
        message: `${t('الزميل')} ${req.assignedLawyerName} ${t('أرسل تعليق جديد بخصوص طلبك')} ${req.clientName}.`,
        taskId: req.id,
        createdAt: serverTimestamp(),
      });
    } catch (e) {
      console.error("Error updating comment:", e);
    } finally {
      setSubmittingCommentId(null);
    }
  };

  const handleCompleteTask = async (req: any) => {
    if (req.status === 'completed' || completingId === req.id) return;

    try {
      setCompletingId(req.id);
      const fee = Number(req.assignedLawyerFee || 0);
      const lawyerPayout = fee * 0.90;

      await updateDoc(doc(db, 'colleague_requests', req.id), {
        status: 'completed',
        completedAt: serverTimestamp()
      });

      if (req.assignedLawyerId && lawyerPayout > 0) {
        const lawyerRef = doc(db, 'users', req.assignedLawyerId);
        await updateDoc(lawyerRef, {
          walletBalance: increment(lawyerPayout)
        });

        await addDoc(collection(db, 'wallet_transactions'), {
          userId: req.assignedLawyerId,
          amount: lawyerPayout,
          type: 'colleague_request_payout',
          description: `أتعاب إتمام مهمة زميل رقم ${req.id} (90%)`,
          createdAt: serverTimestamp()
        });
      }
  
      setRequests((prevRequests: any[]) =>
        prevRequests.map((item) =>
          item.id === req.id ? { ...item, status: 'completed' } : item
        )
      );
  
      toast({ 
        title: t("تم إتمام المهمة وتحويل الأتعاب"), 
        description: t("تم تحويل الأتعاب إلى محفظة الزميل بنجاح ويمكنك الآن تقييمه") 
      });
      
    } catch (e) { 
      console.error("Error completing task:", e); 
      toast({
        title: t("خطأ"),
        description: t("حدث خطأ أثناء إتمام المهمة وتحويل الأتعاب"),
        variant: "destructive"
      });
    } finally {
      setCompletingId(null);
    }
  };

  const handleColleagueBetrayed = async (req: any) => {
    if (req.status === 'completed' || req.betrayedTrust || betrayalId === req.id) return;

    try {
      setBetrayalId(req.id);
      const fee = Number(req.assignedLawyerFee || 0);
      const refundAmount = fee * 0.90; 

      await updateDoc(doc(db, 'colleague_requests', req.id), {
        status: 'completed',
        betrayedTrust: true,
        completedAt: serverTimestamp(),
        betrayalNote: 'The colleague betrayed the trust'
      });

      if (req.requesterId && refundAmount > 0) {
        const requesterRef = doc(db, 'users', req.requesterId);
        await updateDoc(requesterRef, {
          walletBalance: increment(refundAmount)
        });

        await addDoc(collection(db, 'wallet_transactions'), {
          userId: req.requesterId,
          amount: refundAmount,
          type: 'colleague_request_refund_betrayal',
          description: `استرداد قيمة مهمة زميل رقم ${req.id} (بسبب خيانة الأمانة - مخصوم عمولة المنصة)`,
          createdAt: serverTimestamp()
        });
      }

      setRequests((prevRequests: any[]) =>
        prevRequests.map((item) =>
          item.id === req.id ? { ...item, status: 'completed', betrayedTrust: true } : item
        )
      );

      toast({
        title: t("تم رد قيمة المهمة مخصوم منها عمولة المنصة"),
        description: t("The colleague betrayed the trust"),
        variant: "destructive"
      });

    } catch (e) {
      console.error("Error handling colleague betrayal:", e);
      toast({
        title: t("خطأ"),
        description: t("حدث خطأ أثناء معالجة الطلب"),
        variant: "destructive"
      });
    } finally {
      setBetrayalId(null);
      setBetrayalConfirmReq(null);
    }
  };

  const handleRatingSubmit = async (reqId: string, lawyerId: string, ratingValue: number, evaluatorName: string, colleagueName: string) => {
    const auth = getAuth();
    const user = auth.currentUser;
    if (!user || ratingValue === 0 || ratingReqId === reqId) return;
  
    try {
      setRatingReqId(reqId);
      const userDocRef = doc(db, 'users', user.uid);
      const userSnap = await getDoc(userDocRef);
      
      let userRole = 'lawyer';
      if (userSnap.exists()) {
        const userData = userSnap.data();
        userRole = userData.role || userData.userType || 'lawyer';
      }
  
      await addDoc(collection(db, 'ratings'), {
        taskId: reqId,
        colleagueId: lawyerId,
        colleagueName: colleagueName,
        evaluatorId: user.uid,
        evaluatorName: evaluatorName,
        evaluatorRole: userRole, 
        lawyerType: 'lawyer',
        rating: ratingValue,
        createdAt: serverTimestamp(),
      });
  
      const currentReq = requests.find((r: any) => r.id === reqId);
      const isUserRequester = currentReq?.requesterId === user.uid;
  
      await updateDoc(doc(db, 'colleague_requests', reqId), {
        [isUserRequester ? 'requesterRated' : 'lawyerRated']: true,
      });
  
      setRequests((prevRequests: any[]) => 
        prevRequests.map((r: any) => {
          if (r.id === reqId) {
            return { 
              ...r, 
              [isUserRequester ? 'requesterRated' : 'lawyerRated']: true 
            };
          }
          return r;
        })
      );
  
      toast({
        title: t("تم التقييم بنجاح"),
        description: t("شكراً لك"),
      });
    } catch (error) {
      console.error("Error saving rating:", error);
      toast({
        title: t("خطأ"),
        description: t("حدث خطأ أثناء حفظ التقييم."),
        variant: "destructive"
      });
    } finally {
      setRatingReqId(null);
    }
  };

  const filteredRequests = requests.filter((req: any) => {
    if (req.status === 'assigned' || req.status === 'completed') {      
      return req.requesterId === currentUserId || req.assignedLawyerId === currentUserId;
    }
    
    const searchLower = searchQuery.toLowerCase();
    const matchesSearch = !searchQuery || 
      req.clientName?.toLowerCase().includes(searchLower) ||
      req.location?.address?.toLowerCase().includes(searchLower) ||
      req.description?.toLowerCase().includes(searchLower);

    const isOwner = req.requesterId === auth.currentUser?.uid;
    const isAssignedToMe = req.selectedLawyerId === auth.currentUser?.uid;
    const isAcceptedByMe = req.status === 'accepted' && isAssignedToMe;
    
    if (isOwner || isAcceptedByMe) return matchesSearch;
    if (req.status === 'accepted') return false;
    
    if (req.status === 'pending') {
      const today = new Date().toISOString().split('T')[0];
      const isRequestForToday = req.date === today;
      const userTargetLoc = isRequestForToday ? userData?.currentLocation : userData?.tomorrowsLocation;
 
      if (!userTargetLoc || !req.location) return false;
      const distance = calculateDistance(userTargetLoc, req.location);
      return distance <= 5 && matchesSearch;
    }
    return false;
  });

  const handleAcceptBid = async (req: any, bid: any) => {
    const bidActionKey = `${req.id}_${bid?.lawyerId || ''}`;
    if (acceptingBidKey === bidActionKey || isSubmitting) return;
    try {
      setAcceptingBidKey(bidActionKey);
      setIsSubmitting(true);
      
      const res = await fetch('/api/create-kashier-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: bid.offer,
          currency: 'EGP',
          orderId: req.id,
          userId: auth.currentUser?.uid,
          lawyerId: bid.lawyerId,
          lawyerName: bid.lawyerName,
          collection: 'colleague_requests',
          isEmergencyDeposit: false,
          assignedLawyerFee: bid.offer
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Payment initiation failed');
      }

      if (data.paymentUrl || data.redirectUrl) {
        window.location.href = data.paymentUrl || data.redirectUrl;
      } else {
        throw new Error('No payment URL returned from server');
      }

    } catch (error: any) {
      console.error("Error accepting bid & initiating payment:", error);
      toast({
        title: t("خطأ"),
        description: error.message || t("حدث خطأ أثناء الاتصال ببوابة الدفع كاشير"),
        variant: "destructive"
      });
      setAcceptingBidKey(null);
      setIsSubmitting(false);
    }
  };

  const handleLocationChange = async (val: any, fieldName: string) => {
    try {
      const results = await geocodeByPlaceId(val.value.place_id);
      const { lat, lng } = await getLatLng(results[0]);
      setFormData({ ...formData, [fieldName]: val.label, location: { address: val.label, lat, lng } });
    } catch (error) { console.error("Error getting lat/lng", error); }
  };

  const handlePublish = async () => {
    if (isPublishing || isSuccess) return;
    setError(""); 
    if (!formData.location?.address || !formData.description || !formData.date) {
      setError(t("جميع الحقول مطلوبة"));
      return;
    }
    setIsPublishing(true);
    const activePublisherId = auth.currentUser?.uid || currentUserId || user?.uid || "";
    const nameToSave = auth.currentUser?.displayName || userData?.fullName || t("محامي");
    const typeLabel = serviceType === 'session' ? t('جلسة') : t('خدمة آخري');
    const addressLabel = formData.court || formData.location?.address || t("موقع المهمة");

    try {
      const docRef = await addDoc(collection(db, 'colleague_requests'), {
        ...formData, 
        requesterId: activePublisherId, 
        requesterName: nameToSave,
        requesterPhone: userData?.phoneNumber || "", 
        type: serviceType,
        createdAt: serverTimestamp(), 
        status: 'pending', 
        bidders: [],
        declinedLawyers: [],
      });

      const usersSnapshot = await getDocs(collection(db, 'users'));
      const today = new Date().toISOString().split('T')[0];
      const isRequestForToday = formData.date === today;

      const notificationPromises: Promise<any>[] = [];

      usersSnapshot.forEach((userDoc) => {
        if (userDoc.id === activePublisherId) return;

        const uData = userDoc.data();
        const targetLoc = isRequestForToday ? uData.currentLocation : uData.tomorrowsLocation;
        const targetUserRole = uData.userType || uData.role;
        
        if (targetLoc && formData.location && targetUserRole === 'lawyer') {
          const distance = calculateDistance(targetLoc, formData.location);
          if (distance <= 5) {
            const shortAddress = formData.location?.address ? formData.location.address.split('،')[0] : addressLabel;
            notificationPromises.push(
              addDoc(collection(db, 'notifications'), {
                senderId: activePublisherId, // 👤 معرف المحامي المرسل
                targetUserId: userDoc.id,   // 🎯 لتأكيد توجيه الإشعار للمحامي بدقة وتطابقه مع الـ Layout
                targetRole: 'lawyer',       // 🛡️ تحديد صريح أن الإشعار مخصص للمحامين فقط
                type: "colleague_request",
                title: t("خدمة من زميل"),
                imageUrl: "https://firebasestorage.googleapis.com/v0/b/studio-4874747706-60478.firebasestorage.app/o/Notification%20icons%2F1789238945154%20(2).png?alt=media&token=d2e545c4-5b64-453c-ac00-fb4ccf8e93f9",
                message: `${t('خدمة من زميل')} ${nameToSave} ${t('لـ')} ${typeLabel} ${t('في')} ${shortAddress} - ${formData.description}`,
                requestId: docRef.id,
                requestDate: formData.date,
                requestStatus: 'pending',
                location: {
                  address: formData.location.address,
                  lat: formData.location.lat,
                  lng: formData.location.lng
                },
                read: false,
                pushed: false ,
                createdAt: serverTimestamp()
              })
            );
          }
        }
      });

      await Promise.all(notificationPromises);

      setIsSuccess(true);
      setTimeout(() => {
        setOpen(false);      
        setIsSuccess(false);
        setIsPublishing(false);
      }, 1500);
    } catch (error) { 
      console.error("Error publishing request:", error);
      setError(t('خطأ'));
      setIsPublishing(false);
    }
  };

  const handleBid = async (reqId: string) => {
    if (!comment || !userData || biddingReqId === reqId) return;
    setBiddingReqId(reqId);
    setIsSubmitting(true);
    try {
      const nameToSave = auth.currentUser?.displayName || userData.fullName || t("زميل");
      const lawyerPhoto = userData.photoURL || userData.profileImage || "";
      
      const reqSnap = await getDoc(doc(db, 'colleague_requests', reqId));
      const reqData = reqSnap.data();

      await updateDoc(doc(db, 'colleague_requests', reqId), {
        bidders: arrayUnion({ 
          lawyerId: auth.currentUser?.uid, 
          lawyerName: nameToSave, 
          lawyerPhoto: lawyerPhoto, 
          offer: Number(comment), 
          timestamp: new Date().toISOString() 
        })
      });
      
      const lawyerName = nameToSave;
      const bidOffer = Number(comment);
      const clientName = reqData?.clientName || t("العميل");
      
      if (reqData && reqData.requesterId && reqData.requesterId !== auth.currentUser?.uid) {
        await addDoc(collection(db, 'notifications'), {
          userId: auth.currentUser?.uid,
          targetUserId : reqData.requesterId,
          targetRole: 'lawyer',
          type: 'new_offer_from_colleague',
          title: t("عرض جديد على مهمتك 💼"),
          imageUrl: "https://firebasestorage.googleapis.com/v0/b/studio-4874747706-60478.firebasestorage.app/o/Notification%20icons%2F1789238945154%20(2).png?alt=media&token=d2e545c4-5b64-453c-ac00-fb4ccf8e93f9",
          description: `${t('الزميل')} (${nameToSave}) ${t('قد قدم عرض')}`,
          message: `${t('الزميل')} ${lawyerName} ${t('قد قدم عرض')} ${bidOffer} $ ${t('على مهمة الموكل')} ${clientName}.`,
          requestId: reqId,
          read: false,
          createdAt: serverTimestamp()
        });
      }
      
      setComment(''); 
      
      toast({ 
          title: t("تم تقديم عرضك"), 
          description: t("في انتظار قبول الزميل") 
      });
    } finally {
      setBiddingReqId(null);
      setIsSubmitting(false);
    }
  };
  
  return (
    <div
      className={
        isIosDevice
          ? "w-full min-h-screen bg-slate-50 flex flex-col px-4 sm:px-6 lg:px-8 pb-4 z-10"
          : "h-screen w-screen fixed inset-0 bg-slate-50 flex flex-col overflow-hidden px-4 sm:px-6 lg:px-8 pt-16 pb-4 z-10"
      }
      style={
        isIosDevice
          ? { paddingTop: 'calc(env(safe-area-inset-top, 0px) + 72px)' }
          : undefined
      }
      dir={language === 'ar' ? 'rtl' : 'ltr'}
    >
      <div className="w-full max-w-7xl mx-auto flex flex-col h-full overflow-hidden">
        
        <div className="flex flex-col sm:flex-row justify-between items-center gap-4 mb-4 w-full bg-white p-4 sm:p-5 rounded-[2.2rem] shadow-sm border border-slate-100 flex-shrink-0 mt-0">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl overflow-hidden shadow-md bg-black border border-slate-900 p-0 flex items-center justify-center flex-shrink-0">
              <img 
                src="/logo.jpg" 
                alt="LawyerLiveAI Logo" 
                className="w-full h-full object-contain" 
              />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-black text-slate-800 text-start">{t('خدمة من زميل')}</h1>
              <p className="text-slate-400 text-xs font-bold text-start">{t('تابع الطلبات والخدمات من الزملاء بكل سلاسة')}</p>
            </div>
          </div>
          <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
            {isSearchOpen ? (
              <input
                autoFocus
                type="text"
                placeholder={t('بحث')}
                className="border border-slate-300 p-2 rounded-lg text-sm w-full sm:w-64 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onBlur={() => { if (searchQuery === "") setIsSearchOpen(false); }}
              />
            ) : (
              <Search className="h-6 w-6 cursor-pointer text-gray-600 hover:text-indigo-600 transition-colors" onClick={() => setIsSearchOpen(true)} />
            )}
            <Button 
              onClick={() => setOpen(true)} 
              className="w-11 h-11 rounded-full bg-black hover:bg-gray-800 text-white flex items-center justify-center p-0 shadow-lg"
              title={t('طلب خدمة جديدة')}
            >
              <Plus className="w-5 h-5 text-white" />
            </Button>
          </div>
        </div>

        <div className="space-y-3 w-full flex-1 overflow-y-auto pr-1 pl-1 custom-scrollbar pb-10">
          {filteredRequests.map((req: any) => {
            const hasApplied = req.bidders?.some((b: any) => b.lawyerId === auth.currentUser?.uid);
            const hasDeclined = req.declinedLawyers?.some((id) => id === auth.currentUser?.uid);
            const isOwner = req.requesterId === auth.currentUser?.uid;
            const isArabic = language === 'ar';
            return (
              <Dialog 
                key={req.id}
                onOpenChange={(isOpen) => {
                  if (isOpen) {
                    markAsViewed(req.id, req.viewedBy || []);
                  }
                }}
              >   
                <DialogTrigger className={`w-full ${isArabic ? 'text-right' : 'text-left'} p-0 border-0 bg-transparent cursor-pointer block`}>
                  <div 
                    className={`w-full ${isArabic ? 'text-right' : 'text-left'}`}
                    id={`task-card-${req.id}`}
                    onClick={() => markAsViewed(req.id, req.viewedBy || [])}
                  >
                    <Card className="p-4 hover:bg-gray-50 relative overflow-hidden rounded-[2rem] border-none shadow-sm bg-white transition-all" dir={isArabic ? 'rtl' : 'ltr'}>
                      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                        {!(req.viewedBy || []).includes(auth.currentUser?.uid) && (
                          <div className={`absolute ${isArabic ? 'right-0 rounded-r-lg' : 'left-0 rounded-l-lg'} top-0 bottom-0 w-2 bg-red-500`} />
                        )}

                        <div className={`truncate max-w-full sm:max-w-[50%] ${isArabic ? 'text-right' : 'text-left'}`}>
                          <p className={`text-xs font-bold text-gray-400 ${isArabic ? 'text-right' : 'text-left'}`}>
                            {req.type === 'session' ? t('جلسة') : t('خدمة آخري')}
                          </p>
                          <h3 className={`font-bold text-base truncate ${isArabic ? 'text-right' : 'text-left'}`}>
                            {req.type === 'session' ? req.clientName : t('خدمة آخري')}
                          </h3>
                          <p className={`text-[11px] text-gray-500 truncate ${isArabic ? 'text-right' : 'text-left'}`}>
                            {req.court || req.location?.address}
                          </p>
                        </div>

                        {req.status === 'assigned' && (
                          <div className={`${isArabic ? 'text-right' : 'text-left'} sm:text-center shrink-0 w-full sm:w-auto bg-gray-50 p-2 sm:p-0 rounded border sm:border-0`}>
                            <p className={`text-sm font-bold text-gray-700 ${isArabic ? 'text-right' : 'text-left'}`}>
                              {auth.currentUser?.uid === req.requesterId 
                                ? (req.assignedLawyerName || t('زميل')) 
                                : (req.requesterName || t('الزميل الراسل'))}
                            </p>
                            <a
                              href={`tel:${auth.currentUser?.uid === req.requesterId ? req.assignedLawyerPhone : req.requesterPhone}`}
                              className={`text-sm text-blue-600 underline hover:text-blue-800 block ${isArabic ? 'text-right' : 'text-left'}`}
                              onClick={(e) => e.stopPropagation()}
                            >
                              {auth.currentUser?.uid === req.requesterId 
                                ? (req.assignedLawyerPhone || t('غير متوفر')) 
                                : (req.requesterPhone || t('غير متوفر'))}
                            </a>
                          </div>
                        )}

                        <div className="flex items-center justify-between sm:justify-end gap-2 w-full sm:w-auto pt-2 sm:pt-0 border-t sm:border-t-0">
                          <span className="text-xs text-gray-800 font-bold whitespace-nowrap">
                            {formatDate(req.createdAt, language)}
                          </span>
                          {req.requesterId === auth.currentUser?.uid ? (
                            <ArrowUpCircle className="text-green-600 w-5 h-5 shrink-0" />
                          ) : (
                            <ArrowDownCircle className="text-red-600 w-5 h-5 shrink-0" />
                          )}
                        </div>
                      </div>
                    </Card>
                  </div>
                </DialogTrigger>
                <DialogContent className="w-[95vw] max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6">
                  <DialogHeader>
                    <DialogTitle className="text-center flex flex-col items-center">{t('تفاصيل المهمة')}</DialogTitle>
                  </DialogHeader>
                  
                  <div className="space-y-4 py-4 text-start" dir="auto">
                    <div className="space-y-2 border-b pb-4">
                      <p className="text-sm">
                        <strong>{t('المكان')}:</strong> {req.court || req.location?.address}
                      </p>
                      <p className="text-sm">
                        <strong>{t('تاريخ الجلسة')}:</strong> {req.date}
                      </p>
                      <p className="text-sm">
                        <strong>{t('الدائرة')}:</strong> {req.circuit}
                      </p>
                      <p className="text-sm">
                        <strong>{t('الموكل')}:</strong> {req.clientName}
                      </p>
                      <p className="text-sm">
                        <strong>{t('الخصم')}:</strong> {req.opponentName}
                      </p>
                      <p className="text-sm">
                        <strong>{t('المطلوب')}:</strong> {req.description}
                      </p>
                      {req.betrayedTrust && (
                        <p className="text-sm text-red-600 font-bold pt-2 border-t">
                          ⚠️ The colleague betrayed the trust
                        </p>
                      )}
                    </div>
                     
                     {req.status === 'completed' && auth.currentUser?.uid === req.assignedLawyerId && (
                       <div className="mt-4 p-4 border rounded-2xl bg-slate-50 text-right w-full flex flex-col items-center">
                         {req.lawyerRated ? (
                           <div className="flex flex-col items-center py-3 px-4 bg-emerald-50 rounded-xl w-full border border-emerald-200">
                             <p className="font-bold text-emerald-700 text-sm">{t('✅ انتهت المهمة وتم تقييم الزميل بنجاح')}</p>
                           </div>
                         ) : (
                           <div className="flex flex-col items-center w-full space-y-2">
                             <div className="w-full bg-white p-3 rounded-xl border border-gray-200 text-right space-y-1 mb-2 text-sm">
                               <p className="text-gray-800">
                                 <strong>{t('العرض')}</strong> <span className="text-emerald-600 font-bold">{req.assignedLawyerFee || '---'} $</span>
                               </p>
                               <p className="text-gray-800">
                                 <strong>{t('الزميل الراسل')}</strong> {req.requesterName}
                               </p>
                               <p className="text-gray-800">
                                 <strong>{t('الهاتف')}</strong> <a href={`tel:${req.requesterPhone}`} className="text-blue-600 hover:underline">{req.requesterPhone || t('غير متوفر')}</a>
                               </p>
                               {req.lawyerComment && (
                                 <p className="text-gray-800">
                                   <strong>{t('تعليقك')}</strong> <span className="italic text-gray-600">{req.lawyerComment}</span>
                                 </p>
                               )}
                             </div>

                             <p className="font-bold text-slate-700 mb-2 text-sm pt-2 border-t border-gray-200 w-full text-center">{t('انتهت المهمة، نرجو تقييم الزميل:')}</p>
                             <div className="flex gap-2 mb-3">
                               {[1, 2, 3, 4, 5].map((star) => (
                                 <button 
                                   key={star} 
                                   type="button"
                                   onClick={() => setRating(star)} 
                                   className={`text-3xl transition-colors ${rating >= star ? 'text-yellow-400' : 'text-slate-300'}`}
                                 >
                                   ★
                                 </button>
                               ))}
                             </div>
                             <Button 
                               type="button"
                               onClick={() => handleRatingSubmit(req.id, req.requesterId, rating, req.assignedLawyerName, req.requesterName)} 
                               disabled={rating === 0 || ratingReqId === req.id} 
                               className="px-6 py-2 bg-indigo-600 text-white rounded-xl font-bold hover:bg-indigo-700 transition-all text-sm disabled:opacity-50"
                             >
                               {t('إرسال التقييم')}
                             </Button>
                           </div>
                         )}
                       </div>
                     )}
                           
                     {(req.status === 'assigned' || req.status === 'completed') && auth.currentUser?.uid === req.requesterId && (
                      <div className="mt-4 p-4 border rounded-lg bg-gray-50 text-start space-y-2 w-full" dir="auto">
                         <p className="font-bold text-green-700 mb-2 text-sm">{t('✅ تم إسناد المهمة لهذا الزميل')}</p>
                         <p className="text-sm"><strong>{t('اسم الزميل')}</strong> {req.assignedLawyerName}</p>
                         <p className="text-sm"><strong>{t('الهاتف')}</strong> <a href={`tel:${req.assignedLawyerPhone}`} className="text-blue-600 hover:underline font-medium">{req.assignedLawyerPhone}</a></p>                   
                         
                         {req.lawyerComment && (
                           <div className="mt-3 pt-3 border-t border-green-200">
                             <p className="text-xs font-bold text-gray-500">{t('تعليق الزميل')}</p>
                             <p className="text-sm text-gray-800 bg-white p-2 rounded mt-1 border">{req.lawyerComment}</p>
                           </div>
                         )}

                         {req.status === 'completed' ? (
                           (() => {
                             const isRequester = auth.currentUser?.uid === req.requesterId;
                             const hasRated = isRequester ? req.requesterRated : req.lawyerRated;
                             const targetId = isRequester ? req.assignedLawyerId : req.requesterId;
                             const targetName = isRequester ? req.assignedLawyerName : req.requesterName;
                             const evaluatorName = isRequester ? req.requesterName : req.assignedLawyerName;

                             return hasRated ? (
                               <div className="flex flex-col items-center py-4 bg-emerald-50 rounded-2xl mt-4 w-full border border-emerald-200">
                                 <p className="font-bold text-emerald-700 text-sm">{req.betrayedTrust ? 'The colleague betrayed the trust' : t('✅ انتهت المهمة وتم تقييم الزميل')}</p>
                               </div>
                             ) : (
                               <div className="flex flex-col items-center py-4 bg-slate-50 rounded-2xl mt-4 w-full">
                                 <p className="font-bold text-slate-700 mb-2">{t('انتهت المهمة قيم الزميل')}</p>
                                 <div className="flex gap-2 mb-3">
                                   {[1, 2, 3, 4, 5].map((star) => (
                                     <button 
                                       key={star} 
                                       type="button"
                                       onClick={() => setRating(star)} 
                                       className={`text-3xl transition-colors ${rating >= star ? 'text-yellow-400' : 'text-slate-300'}`}
                                     >
                                       ★
                                     </button>
                                   ))}
                                 </div>
                                 <Button 
                                   type="button"
                                   onClick={() => handleRatingSubmit(req.id, targetId, rating, evaluatorName, targetName)} 
                                   disabled={rating === 0 || ratingReqId === req.id} 
                                   className="px-6 py-2 bg-indigo-600 text-white rounded-xl font-bold hover:bg-indigo-700 transition-all text-sm disabled:opacity-50"
                                 >
                                   {t('إرسال التقييم')}
                                 </Button>
                               </div>
                             );
                           })()
                         ) : (
                          <div className="space-y-2 mt-4">
                            <Button 
                              type="button"
                              disabled={completingId === req.id || betrayalId === req.id}
                              onClick={async () => {
                                await handleCompleteTask(req);
                              }}
                              className="w-full bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center gap-2 cursor-pointer"
                            >
                              {completingId === req.id ? (
                                <>
                                  <span className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full"></span>
                                  <span>{t('جاري التحويل')}</span>
                                </>
                              ) : (
                                t('إتمام المهمة وتحويل اتعاب الزميل ✅')
                              )}
                            </Button>

                            <Button 
                              type="button"
                              disabled={completingId === req.id || betrayalId === req.id}
                              onClick={() => setBetrayalConfirmReq(req)}
                              className="w-full bg-red-600 hover:bg-red-700 text-white font-bold flex items-center justify-center gap-2 cursor-pointer"
                            >
                              {t('الزميل خان الأمانة ❌')}
                            </Button>
                          </div>
                         )}                     
                       </div>
                     )}

                   {betrayalConfirmReq && betrayalConfirmReq.id === req.id && (
                     <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                       <div className="bg-white rounded-2xl p-6 max-w-sm w-full text-center space-y-4 shadow-2xl border border-gray-100" dir="auto">
                         <p className="text-red-600 font-bold text-base leading-relaxed">
                           {t('هل أنت متأكد أن الزميل خائن للأمانة؟')}
                         </p>
                         <div className="flex gap-3 pt-2">
                           <Button
                             type="button"
                             disabled={betrayalId === req.id}
                             onClick={async () => {
                               await handleColleagueBetrayed(req);
                             }}
                             className="flex-1 bg-red-600 hover:bg-red-700 text-white font-bold"
                           >
                             {betrayalId === req.id ? (
                               <span className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full mx-auto"></span>
                             ) : (
                               t('نعم')
                             )}
                           </Button>
                           <Button
                             type="button"
                             variant="outline"
                             disabled={betrayalId === req.id}
                             onClick={() => setBetrayalConfirmReq(null)}
                             className="flex-1 border-gray-300 text-gray-700 hover:bg-gray-100 font-semibold"
                           >
                             {t('لا')}
                           </Button>
                         </div>
                       </div>
                     </div>
                   )}

                   {req.status === 'assigned' && auth.currentUser?.uid === req.assignedLawyerId && (
                     <div className="mt-4 p-4 border rounded-lg bg-gray-50 text-right space-y-2 w-full">
                       <p className="font-bold text-blue-700 mb-2 text-sm">{t('❗ تم إسناد هذه المهمة إليك')}</p>
                       <p className="text-xs text-slate-500">{t('العرض المقدم')} <span className="font-bold text-emerald-600">{req.assignedLawyerFee} $</span></p>
                       <p className="text-sm"><strong>{t('الزميل الراسل')}</strong> {req.requesterName}</p>
                       <p className="text-sm"><strong>{t('الهاتف')}</strong> {req.requesterPhone ? <a href={`tel:${req.requesterPhone}`} className="text-blue-600 hover:underline font-medium">{req.requesterPhone}</a> : t('غير متوافر')}</p>                     
                       <div className="space-y-2 mt-4 text-right">
                       {req.lawyerComment && (
                         <div className="flex justify-between items-center text-sm text-gray-500 italic mt-1">
                           <span><strong>{t('تعليقك')}</strong> {req.lawyerComment}</span>
                           {req.commentTimestamp && (
                             <span className="text-xs text-gray-400 not-italic mr-2">
                               {(() => {
                                 const d = req.commentTimestamp?.toDate ? req.commentTimestamp.toDate() : new Date(req.commentTimestamp);
                                 return !isNaN(d.getTime()) 
                                   ? `${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} - ${d.toLocaleDateString()}`
                                   : req.commentTimestamp;
                               })()}
                             </span>
                           )}
                         </div>
                       )}

                       {(!req.lawyerCommentsCount || req.lawyerCommentsCount < 3) && (
                         <div className="mt-3 space-y-2">
                           <Input 
                             placeholder={t('اكتب تعليقك هنا')} 
                             value={comment} 
                             onChange={(e) => setComment(e.target.value)} 
                           />
                           <Button 
                             disabled={submittingCommentId === req.id || !comment.trim()}
                             onClick={async () => {
                               if (!comment.trim()) return;
                               await handleSubmitComment(req.id, comment);
                               setComment('');
                               toast({ 
                                 title: t("تم إرسال التعليق"), 
                                 description: t("تم إشعار صاحب الطلب بنجاح"),
                                 variant: "default"
                               });
                             }} 
                             className="w-full transition-all duration-300"
                           >
                             {t('إرسال')}
                           </Button>
                         </div>
                       )}
                       </div>
                     </div>
                   )}

                   {req.status === 'pending' && (
                     <div className="w-full">
                       {req.requesterId === auth.currentUser?.uid ? (
                         <div className="mt-4 space-y-3 w-full">
                           <p className="text-center text-xs text-gray-400 font-medium">{t('العروض')} ({req.bidders?.length || 0})</p>
                           {req.bidders && req.bidders.length > 0 ? (
                             req.bidders.map((b: any, index: number) => {
                               const bidKey = `${req.id}_${b.lawyerId}`;
                               return (
                               <div key={index} className="py-2 w-full">
                                 {confirmingBid?.lawyerId === b.lawyerId ? (
                                   <div className="bg-yellow-50 p-3 rounded-xl border border-yellow-200 my-1 text-center w-full">
                                     <p className="text-xs font-bold text-yellow-800 mb-2">{t('تأكيد اختيار عرض')} {b.lawyerName} {t('بمبلغ')} {b.offer} $</p>
                                     <div className="flex gap-2">
                                       <Button 
                                         disabled={Boolean(acceptingBidKey) || isSubmitting}
                                         onClick={async () => {
                                           await handleAcceptBid(req, b);
                                           setConfirmingBid(null);
                                         }} 
                                         className="bg-green-600 text-white text-xs flex-1"
                                       >
                                         {acceptingBidKey === bidKey ? <span className="animate-spin w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full" /> : t('نعم')}
                                       </Button>
                                       <Button 
                                         variant="outline" 
                                         disabled={Boolean(acceptingBidKey) || isSubmitting}
                                         onClick={() => setConfirmingBid(null)} 
                                         className="text-xs flex-1"
                                       >
                                         {t('لا')}
                                       </Button>
                                     </div>
                                   </div>
                                 ) : (
                                  <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl border w-full gap-3">
                                    <div className="flex items-center gap-3 min-w-0 flex-1">
                                        <img 
                                            src={b.photoURL || b.lawyerPhoto || "https://firebasestorage.googleapis.com/v0/b/studio-4874747706-60478.firebasestorage.app/o/Notification%20icons%2F1789238945154%20(2).png?alt=media&token=d2e545c4-5b64-453c-ac00-fb4ccf8e93f9"} 
                                            alt={b.lawyerName} 
                                            className="w-10 h-10 rounded-full object-cover border shrink-0"
                                        />
                                        <div className="text-start min-w-0 flex-1">
                                            <p className="font-bold text-sm truncate">{b.lawyerName}</p>
                                            <p className="text-xs text-emerald-600 font-semibold">{b.offer} $</p>
                                        </div>
                                    </div>
                                    <Button size="sm" disabled={Boolean(acceptingBidKey) || isSubmitting} onClick={() => setConfirmingBid(b)} className="shrink-0">
                                        {t('قبول العرض')}
                                    </Button>
                                  </div>
                                 )}
                               </div>
                               );
                             })
                           ) : (
                             <p className="text-xs text-gray-400 text-center py-2">{t('لا توجد عروض حتى الآن')}</p>
                           )}
                         </div>
                       ) : (
                        <div className="mt-4 w-full">
                          {hasApplied ? (
                            <div className="text-center p-3 bg-green-50 text-green-700 rounded-lg font-bold border border-green-200 text-sm w-full">
                              {t('تم تقديم عرضك')}
                            </div>
                          ) : hasDeclined ? (
                            <div className="text-center p-3 bg-orange-50 text-orange-700 rounded-lg font-bold border border-orange-200 text-sm w-full">
                              {t('تم الاعتذار عن الطلب')}
                            </div>
                          ) : (
                            <div className="space-y-3 pt-2 w-full text-start">
                              <label className="block text-sm font-bold text-blue-600">{t('تقديم عرض')}</label>
                              <Input 
                                type="number"
                                placeholder={t('ادخل المبلغ')} 
                                value={comment} 
                                onChange={(e) => setComment(e.target.value)} 
                                className="text-start w-full [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              />
                              <div className="flex items-center gap-2 mt-2 w-full">
                                <Button 
                                  className="flex-1" 
                                  onClick={async () => {
                                    await handleBid(req.id); 
                                  }} 
                                  disabled={isSubmitting || biddingReqId === req.id || decliningId === req.id}
                                >
                                  {t('إرسال')}
                                </Button>
                                <Button 
                                  variant="outline"
                                  className="flex-1 bg-orange-500 hover:bg-orange-600 font-bold text-blue-600"
                                  onClick={async () => {
                                    if (typeof handleCannotHelp === 'function') {
                                      await handleCannotHelp(req.id);
                                    }
                                  }} 
                                  disabled={isSubmitting || decliningId === req.id || biddingReqId === req.id}
                                >
                                  {t('آسف لا أستطيع')}
                                </Button>
                              </div>
                            </div>
                          )}
                        </div>
                       )}
                     </div>
                   )}
                  </div>
                </DialogContent>
              </Dialog>
            );
          })}
        </div>
      </div>

      <Dialog open={open} onOpenChange={(val) => { if (isPublishing) return; setOpen(val); if(!val) setServiceType(null); }}>
        <DialogContent className="max-w-md w-full">
          <DialogHeader>
            <DialogTitle className="text-center w-full text-blue-600 font-bold">
              {serviceType ? t("بيانات المهمة") : t("حدد نوع الخدمة")}
            </DialogTitle>
          </DialogHeader>
          {!serviceType ? (
            <div className="grid gap-4 py-4">
              <Button onClick={() => setServiceType('session')}>{t('حضور جلسة')}</Button>
              <Button onClick={() => setServiceType('other')}>{t('خدمة آخري')}</Button>
            </div>
          ) : (
            <div className="grid gap-4 py-4" dir="auto">
              {error && <p className="text-red-500 text-sm text-center">{error}</p>}
              {serviceType === 'session' ? (
                <>
                  <div className="w-full text-start" dir="auto">
                    <GooglePlacesAutocomplete 
                      apiKey={process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY} 
                      selectProps={{ 
                        placeholder: t("المحكمة"), 
                        onChange: (val: any) => handleLocationChange(val, 'court') 
                      }} 
                    />
                  </div>
                  <Input placeholder={t("الموكل")} onChange={(e) => setFormData({...formData, clientName: e.target.value})} />
                  <Input placeholder={t("الخصم")} onChange={(e) => setFormData({...formData, opponentName: e.target.value})} />
                  <Input placeholder={t("الدائرة")} onChange={(e) => setFormData({...formData, circuit: e.target.value})} />
                  <Input type="date" onChange={(e) => setFormData({...formData, date: e.target.value})} />
                  <Input placeholder={t("المطلوب")} onChange={(e) => setFormData({...formData, description: e.target.value})} />
                </>
              ) : (
                <>
                  <GooglePlacesAutocomplete apiKey="AIzaSyBCp_pC2Pl_Kr_VToN0f3RDzIndexPDXd05CJA" selectProps={{ placeholder: t("مكان المهمة"), onChange: (val: any) => handleLocationChange(val, 'location') }} />
                  <Input placeholder={t("اسم الموكل")} onChange={(e) => setFormData({...formData, clientName: e.target.value})} />
                  <Input type="date" onChange={(e) => setFormData({...formData, date: e.target.value})} />
                  <Input placeholder={t("المطلوب")} onChange={(e) => setFormData({...formData, description: e.target.value})} />
                </>
              )}
              <Button disabled={isPublishing || isSuccess} onClick={handlePublish} className="mt-2 w-full bg-blue-600 hover:bg-blue-700 text-white">
                {isSuccess ? t("تم النشر بنجاح 🎉") : t("نشر للزملاء")}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}