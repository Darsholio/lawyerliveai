'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useForm, SubmitHandler } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useRouter } from 'next/navigation';
import { Loader2, ShieldAlert, Siren, Zap, ArrowRight, AlertTriangle, Plus, User, Star, Phone, CheckCircle, Search, ChevronDown, ChevronUp, Trash2, Percent } from 'lucide-react';
import { addDoc, collection, serverTimestamp, doc, getDoc, getDocs, updateDoc, deleteDoc, query, where, onSnapshot } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { useLanguage } from '@/components/language-switcher';
import { useBackgroundLocation } from '@/app/background-location/location-disclosure';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { useToast } from '@/app/hooks/use-toast';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { useSearchParams } from 'next/navigation';

const superAdminId = "XHRJQedcrcVNpSHGCwUWiCwlQdq2";

const emergencyRequestSchema = z.object({
  situationDescription: z.string().min(10, { message: 'برجاء كتابة تفاصيل مختصرة للموقف (10 أحرف على الأقل).' }),
});

type EmergencyRequestFormInputs = z.infer<typeof emergencyRequestSchema>;

const calculateDistance = (loc1: { lat: number; lng: number }, loc2: { lat: number; lng: number }) => {
  const R = 6371;
  const dLat = (loc2.lat - loc1.lat) * (Math.PI / 180);
  const dLng = (loc2.lng - loc1.lng) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(loc1.lat * (Math.PI / 180)) * Math.cos(loc2.lat * (Math.PI / 180)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

export default function EmergencyLawyerPage() {
  const router = useRouter();
  const { toast } = useToast();
  const { t, language } = useLanguage();
  const { ensureForegroundLocation } = useBackgroundLocation();
  
  const [hoverRating, setHoverRating] = useState(0);
  const [isSubmittingRating, setIsSubmittingRating] = useState(false);
  const ratingLockRef = useRef(false);
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [clientData, setClientData] = useState<{ name: string; phone: string }>({ name: 'عميل', phone: '' });
  const [accountStatus, setAccountStatus] = useState<string>('active');
  const [isLoadingPage, setIsLoadingPage] = useState(true);

  const [emergencyTasks, setEmergencyTasks] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  const [selectedTask, setSelectedTask] = useState<any | null>(null);
  const [isOffersOpen, setIsOffersOpen] = useState(false);
  const [acceptingOfferId, setAcceptingOfferId] = useState<string | null>(null);
  const acceptLockRef = useRef(false);
  const [lawyerDataMap, setLawyerDataMap] = useState<{ [key: string]: any }>({});
  const [pendingAcceptOffer, setPendingAcceptOffer] = useState<any | null>(null);
  const [is10PercentModalOpen, setIs10PercentModalOpen] = useState(false);
  const [taskToDelete, setTaskToDelete] = useState<any | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const deleteLockRef = useRef(false);
  
  const searchParams = useSearchParams();
  const openId = searchParams.get('openId');

  useEffect(() => {
    if (openId && emergencyTasks.length > 0) {
      const targetTask = emergencyTasks.find(task => task.id === openId);
      if (targetTask) {
        setSelectedTask(targetTask); 
        setIsOffersOpen(true);

        if (targetTask.clientViewed === false || targetTask.clientViewed === undefined) {
          updateDoc(doc(db, 'emergency_lawyer', targetTask.id), { 
            clientViewed: true 
          }).catch(err => console.error("Error updating clientViewed:", err));
        }
      }
    }
  }, [openId, emergencyTasks]);

  useEffect(() => {
    const currentId = selectedTask?.id; 
    if (!currentId) return;
  
    const unsubscribe = onSnapshot(doc(db, "emergency_lawyer", currentId), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        setSelectedTask((prev: any) => ({
          ...(prev || {}),
          ...data,
          id: docSnap.id
        }));
      }
    });
  
    return () => unsubscribe();
  }, [selectedTask?.id]);

  useEffect(() => {
    const fetchLawyersInfo = async () => {
      if (!selectedTask || !selectedTask.offers || selectedTask.offers.length === 0) return;
      
      const newMap: { [key: string]: any } = {};
      for (const offer of selectedTask.offers) {
        const lId = offer.bidderId || offer.lawyerId || offer.uid;
        if (lId && !lawyerDataMap[lId]) {
          try {
            const userSnap = await getDoc(doc(db, 'users', lId));
            if (userSnap.exists()) {
              newMap[lId] = userSnap.data();
            }
          } catch (err) {
            console.error("Error fetching lawyer details:", err);
          }
        }
      }
      if (Object.keys(newMap).length > 0) {
        setLawyerDataMap(prev => ({ ...prev, ...newMap }));
      }
    };

    fetchLawyersInfo();
  }, [selectedTask]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (currentUser) {
        setUser(currentUser);
        try {
          const userDoc = await getDoc(doc(db, 'users', currentUser.uid));
          if (userDoc.exists()) {
            const data = userDoc.data();
            setAccountStatus(data.accountStatus || 'active');
            setClientData({
              name: data.fullName || data.name || currentUser.displayName || 'عميل',
              phone: data.phoneNumber || data.phone || '',
            });
          }
          fetchClientEmergencyTasks(currentUser.uid);
        } catch (e) {
          console.error("Error fetching user data:", e);
        }
      } else {
        router.push('/login');
      }
      setIsLoadingPage(false);
    });
    return () => unsubscribe();
  }, [router]);

  const fetchClientEmergencyTasks = async (uid: string) => {
    try {
      const q = query(collection(db, 'emergency_lawyer'), where('clientId', '==', uid));
      const querySnapshot = await getDocs(q);
      const tasks = querySnapshot.docs.map(docSnap => ({
        id: docSnap.id,
        ...docSnap.data()
      }));

      tasks.sort((a: any, b: any) => {
        const timeA = a.createdAt?.toMillis ? a.createdAt.toMillis() : new Date(a.createdAt || 0).getTime();
        const timeB = b.createdAt?.toMillis ? b.createdAt.toMillis() : new Date(b.createdAt || 0).getTime();
        return timeB - timeA;
      });

      setEmergencyTasks(tasks);
    } catch (err) {
      console.error("Error fetching emergency tasks:", err);
    }
  };

  const form = useForm<EmergencyRequestFormInputs>({
    resolver: zodResolver(emergencyRequestSchema),
    defaultValues: { situationDescription: '' },
  });

  const getCurrentLocation = (): Promise<{ lat: number; lng: number } | null> => {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !navigator.geolocation) {
        resolve(null);
        return;
      }
      const backupTimeout = setTimeout(() => resolve(null), 6000);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          clearTimeout(backupTimeout);
          resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        },
        () => {
          clearTimeout(backupTimeout);
          resolve(null);
        },
        { enableHighAccuracy: false, timeout: 5000 }
      );
    });
  };

  const executeEmergencySubmit = async (data: EmergencyRequestFormInputs) => {
    if (!user) {
      submitLockRef.current = false;
      setIsSubmitting(false);
      return;
    }

    try {
      const coords = await getCurrentLocation();

      // إجبار الموقع الجغرافي: لو الموقع متسحبش، الطلب ميتعملش أصلاً
      if (!coords) {
        toast({
          variant: 'destructive',
          title: t('الموقع الجغرافي مطلوب'),
          description: t('لا يمكن إرسال طلب الطوارئ بدون تحديد موقعك الجغرافي لربطك بأقرب محامٍ إليك. يرجى تفعيل GPS والسماح بالوصول للموقع.'),
        });
        return;
      }

      const payload = {
        clientId: user.uid,
        clientName: clientData.name,
        clientPhone: clientData.phone,
        situationDescription: data.situationDescription,
        isEmergency: true,
        locationCoords: { lat: coords.lat, lng: coords.lng },
        status: 'pending',
        offers: [],
        bidders: [],
        declinedLawyers: [],
        assignedLawyerId: null,
        assignedLawyerName: null,
        assignedLawyerPhone: null,
        createdAt: serverTimestamp(),
      };

      const docRef = await addDoc(collection(db, 'emergency_lawyer'), payload);

      try {
        const usersSnapshot = await getDocs(collection(db, 'users'));
        const notifPromises: Promise<any>[] = [];
        usersSnapshot.forEach((uDoc) => {
          if (uDoc.id === user.uid) return;
          const uData = uDoc.data();
          const targetLoc = uData.currentLocation;
          const isSuperAdminTarget = uDoc.id === superAdminId;

          if (isSuperAdminTarget) {
            notifPromises.push(
              addDoc(collection(db, 'notifications'), {
                senderId: user.uid,
                targetUserId: uDoc.id,
                type: "emergency_request",
                location: coords,
                title: t('🚨 نداء استغاثة عاجل!'),
                message: `استغاثة من ${clientData.name}: ${data.situationDescription.substring(0, 50)}...`,
                requestId: docRef.id,
                read: false,
                pushed: false,
                createdAt: serverTimestamp()
              })
            );
            return;
          }

          if (targetLoc && (uData.userType === 'lawyer' || uData.role === 'lawyer')) {
            const distance = calculateDistance(targetLoc, coords);
            if (distance <= 10) {
              notifPromises.push(
                addDoc(collection(db, 'notifications'), {
                  senderId: user.uid,       // 👤 معرف العميل المرسل
                  targetUserId: uDoc.id,    // 🎯 معرف المستهدف الأساسي
                  type: "emergency_request",
                  location: coords,
                  title: t('🚨 نداء استغاثة عاجل!'),
                  message: `استغاثة من ${clientData.name}: ${data.situationDescription.substring(0, 50)}...`,
                  requestId: docRef.id,
                  read: false,
                  pushed: false,            
                  createdAt: serverTimestamp()
                })
              );
            }
          }
        });
        await Promise.all(notifPromises);
      } catch (e) {
        console.error("Error sending notifications with live coords:", e);
      }

      toast({ 
        title: t('تم بث استغاثتك 🚨'), 
        description: t('تم إرسال الندب للمحامين القريبين.') 
      });
      
      form.reset();
      setIsFormOpen(false);
      fetchClientEmergencyTasks(user.uid);
    } catch (error: any) {
      console.error(error);
      toast({ 
        variant: 'destructive', 
        title: t('خطأ'), 
        description: t('حاول مجدداً') 
      });
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const onSubmit: SubmitHandler<EmergencyRequestFormInputs> = async (data) => {
    if (submitLockRef.current || isSubmitting) return;
    if (!user) return;
    if (accountStatus === 'pending') {
      toast({ variant: 'destructive', title: 'عذراً', description: 'حسابك معلق.' });
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);

    ensureForegroundLocation(
      () => {
        void executeEmergencySubmit(data);
      },
      () => {
        submitLockRef.current = false;
        setIsSubmitting(false);
        toast({
          variant: 'destructive',
          title: t('الموقع الجغرافي مطلوب'),
          description: t('لا يمكن إرسال طلب الطوارئ بدون تفعيل خدمة الموقع والسماح بالوصول لموقعك.'),
        });
      }
    );
  };

  const handleInitiateAcceptOffer = (offer: any) => {
    if (acceptLockRef.current || Boolean(acceptingOfferId)) return;
    setIsOffersOpen(false);
    setPendingAcceptOffer(offer);
    
    setTimeout(() => {
      setIs10PercentModalOpen(true);
    }, 100);
  };

  const handleConfirmAcceptOffer10Percent = async () => {
    if (acceptLockRef.current || Boolean(acceptingOfferId)) return;
    if (!selectedTask || !user || !pendingAcceptOffer) return;
    
    const offer = pendingAcceptOffer;
    const lId = offer.bidderId || offer.lawyerId || offer.uid;
    const lName = offer.bidderName || offer.lawyerName || t('محامي');
    const fullOfferPrice = Number(offer.offer || offer.price || offer.fee || 0);
    const requiredDeposit = fullOfferPrice * 0.10;

    acceptLockRef.current = true;
    setAcceptingOfferId(lId);
    setIs10PercentModalOpen(false);

    try {
      const lawyerSnap = await getDoc(doc(db, 'users', lId));
      const lData = lawyerSnap.exists() ? lawyerSnap.data() : {};
      const lawyerPhone = lData.phoneNumber || lData.phone || t('غير متوفر');

      const clientDocRef = doc(db, 'users', user.uid);
      const clientSnap = await getDoc(clientDocRef);
      const currentWalletBalance = clientSnap.exists() ? Number(clientSnap.data().walletBalance || 0) : 0;

      if (currentWalletBalance < requiredDeposit) {
        toast({ 
          title: t("الدفع عبر كاشير"), 
          description: t("رصيد المحفظة لا يكفي للدفع جاري توجيهك لبوابة كاشير للدفع") 
        });

        const res = await fetch('/api/create-kashier-payment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            amount: requiredDeposit,
            currency: 'EGP',
            orderId: selectedTask.id,
            userId: user.uid,
            lawyerId: lId,
            collection: 'emergency_lawyer',
            isEmergencyDeposit: true
          })
        });

        const resData = await res.json();
        
        if (resData.success && resData.paymentUrl) {
          window.location.href = resData.paymentUrl;
          return;
        } else {
          throw new Error(resData.error || t("فشل في إنشاء رابط الدفع"));
        }
      } else {
        const newBalance = currentWalletBalance - requiredDeposit;
        await updateDoc(clientDocRef, { walletBalance: newBalance });

        await addDoc(collection(db, 'wallet_transactions'), {
          userId: user.uid,
          amount: -requiredDeposit,
          type: 'emergency_deposit',
          description: `دفع مقدم 10% لاستغاثة طوارئ رقم ${selectedTask.id}`,
          createdAt: serverTimestamp()
        });
      }

      const taskRef = doc(db, 'emergency_lawyer', selectedTask.id);
      await updateDoc(taskRef, {
        status: 'assigned',
        assignedLawyerId: lId,
        assignedLawyerName: lName,
        assignedLawyerPhone: lawyerPhone,
        assignedLawyerFee: fullOfferPrice,
        depositPaid: requiredDeposit,
        remainingBalance: fullOfferPrice - requiredDeposit,
        assignedAt: serverTimestamp(),
      });

      await addDoc(collection(db, 'notifications'), {
        userId: lId,
        senderId: user.uid,       // 👤 معرف العميل
        targetUserId: lId,        // 🎯 معرف المستهدف الأساسي
        type: "emergency_offer_accepted",
        title: t('🎉 تم قبول عرضك على الاستغاثة'),
        message: `${t('تم دفع 10% عمولة المنصة يمكنك التواصل مع العميل ')} ${clientData.name}`,
        requestId: selectedTask.id,
        read: false,
        pushed: false,             
        createdAt: serverTimestamp()
      });

      toast({ 
        title: t('تم قبول العرض بنجاح! 🤝'), 
        description: t('تم دفع مقدم 10% بنجاح وتعيين المحامي وتوفير رقم التواصل.') 
      });      
      
      setIsOffersOpen(false);
      setPendingAcceptOffer(null);
      fetchClientEmergencyTasks(user.uid);
    } catch (e: any) {
      console.error(e);
      toast({ 
        variant: 'destructive', 
        title: t('خطأ'), 
        description: e.message || t('تعذر إتمام عملية الدفع أو قبول العرض') 
      });
    } finally {
      acceptLockRef.current = false;
      setAcceptingOfferId(null);
    }
  };

  const confirmAndDeleteTask = async () => {
    if (deleteLockRef.current || isDeleting) return;
    if (!taskToDelete || !user) return;
    deleteLockRef.current = true;
    setIsDeleting(true);
    try {
      await deleteDoc(doc(db, 'emergency_lawyer', taskToDelete.id));
      toast({ 
        title: t('تم إلغاء وحذف الطلب بنجاح') 
      });

      setTaskToDelete(null);
      fetchClientEmergencyTasks(user.uid);
    } catch (err) {
      console.error("Error deleting task:", err);
      toast({ 
        variant: 'destructive', 
        title: t('خطأ'), 
        description: t('تعذر حذف الطلب.') 
      });
    } finally {
      deleteLockRef.current = false;
      setIsDeleting(false);
    }
  };

  const filteredTasks = emergencyTasks.filter(task => 
    task.situationDescription?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    task.status?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  if (isLoadingPage) {
    return (
      <div className="h-screen flex items-center justify-center bg-slate-50">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-red"></div>
      </div>
    );
  }

  return (
    // قفل السكرول تماماً عبر fixed inset-0 وتثبيت الطول والعرض لمنع أي سكرول خارجي
    <div className="fixed inset-0 top-16 bg-red-50/20 px-4 sm:px-6 lg:px-8 py-4 overflow-hidden flex flex-col z-10" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <div className="max-w-4xl mx-auto space-y-3 w-full flex flex-col h-full">
        
        {/* هيدر الصفحة */}
        <div className="flex items-center justify-between bg-white p-4 sm:p-5 rounded-[2.2rem] shadow-sm border border-red-100 gap-4 flex-shrink-0 mt-0">
          <div className="flex items-center gap-4 text-start">
            <div className="w-12 h-12 rounded-2xl overflow-hidden shadow-md bg-black border border-slate-900 p-0 flex items-center justify-center flex-shrink-0">
              <img 
                src="/logo.jpg" 
                alt="LawyerLive Logo" 
                className="w-full h-full object-contain" 
              />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-black text-red-600">{t('سجل طلبات الطوارئ')}</h1>
              <p className="text-xs sm:text-sm text-slate-500 font-bold">{t('التواصل المباشر مع المحامين')}</p>
            </div>
          </div>

          <Button 
            type="button"
            disabled={isSubmitting}
            onClick={() => setIsFormOpen(true)}
            title={t('طلب طوارئ جديد')}
            aria-label={t('طلب طوارئ جديد')}
            className="w-11 h-11 rounded-full bg-red-600 hover:bg-red-700 text-white shadow-lg shadow-red-200 flex items-center justify-center p-0 shrink-0 transition-transform active:scale-95"
          >
            <Plus size={22} className="text-white" />
          </Button>
        </div>

        {/* خانة البحث */}
        <div className="relative w-full flex-shrink-0">
          <div className="absolute inset-y-0 start-0 flex items-center ps-4 pointer-events-none text-slate-400">
            <Search size={18} />
          </div>
          <Input 
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('بحث')}
            className="w-full h-11 ps-11 pe-4 bg-white rounded-2xl border border-slate-200 shadow-sm focus:border-red-500 text-sm font-medium"
          />
        </div>

        {/* قائمة الطلبات مع التمرير الداخلي فقط overflow-y-auto */}
        <div className="space-y-3 w-full flex-1 overflow-y-auto pr-1 pl-1 custom-scrollbar pb-12">
          {filteredTasks.length === 0 ? (
            <div className="bg-white p-8 sm:p-12 rounded-[2.5rem] text-center border border-slate-100 shadow-sm my-auto">
              <Siren className="mx-auto h-12 w-12 text-slate-300 mb-3" />
              <p className="text-slate-500 font-bold text-base sm:text-lg">
                {emergencyTasks.length === 0 ? t('لا توجد طلبات طوارئ مسجلة حالياً') : t('لا توجد نتائج مطابقة لبحثك')}
              </p>
              <p className="text-slate-400 text-xs sm:text-sm mt-1">
                {emergencyTasks.length === 0 ? t('اضغط على زر (طلب طوارئ جديد) لإرسال استغاثة فورية') : t('جرب البحث بكلمات أخرى.')}
              </p>
            </div>
          ) : (
            filteredTasks.map((task) => (
              <TaskCardItem 
                key={task.id} 
                task={task} 
                onSelect={(t: any) => {
                  setSelectedTask(t);
                  setIsOffersOpen(true);
                }} 
                onDeleteClick={(t: any) => {
                  if (isDeleting || deleteLockRef.current) return;
                  setTaskToDelete(t);
                }}
              />
            ))
          )}
        </div>
      </div>

      {/* نافذة طلب الطوارئ الجديد */}
      <Dialog open={isFormOpen} onOpenChange={(val) => { if (isSubmitting || submitLockRef.current) return; setIsFormOpen(val); }}>
        <DialogContent className="sm:max-w-xl w-[95vw] rounded-[2.5rem] p-6 bg-white" dir={language === 'ar' ? 'rtl' : 'ltr'}>
          <DialogHeader className="text-center space-y-2">
            <div className="mx-auto bg-red-600 p-3 rounded-full w-fit text-white shadow-lg">
              <Siren className="h-8 w-8 animate-bounce" />
            </div>
            <DialogTitle className="text-xl sm:text-2xl font-black text-red-700">{t('نجدة قانونية فورية')}</DialogTitle>
          </DialogHeader>

          {accountStatus === 'pending' && (
            <Alert variant="destructive" className="border-2 border-red-600 bg-red-50 my-4">
              <ShieldAlert className="h-5 w-5" />
              <AlertTitle className="font-bold">{t('تنبيه')}</AlertTitle>
              <AlertDescription>{t('حسابك معلق حالياً.')}</AlertDescription>
            </Alert>
          )}

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <FormField
                control={form.control}
                name="situationDescription"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="font-bold text-slate-800 block text-center">{t('وصف الموقف الحالي')}</FormLabel>
                    <FormControl>
                      <Textarea
                        disabled={isSubmitting}
                        placeholder={t('مثال: أنا في قسم شرطة و محتاج محامي حالاً')}
                        className="min-h-[140px] bg-slate-50 rounded-2xl border-slate-200 focus:border-red-500 resize-none text-sm sm:text-base"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <Button 
                type="submit" 
                disabled={isSubmitting || accountStatus === 'pending'} 
                className="w-full h-14 text-base sm:text-lg font-black bg-red-600 hover:bg-red-700 text-white rounded-2xl shadow-lg flex items-center justify-center gap-2"
              >
                {isSubmitting ? <Loader2 className="animate-spin" /> : <Zap className="ms-2" />}
                {t('إرسال نداء الاستغاثة ')}
              </Button>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* نافذة تفاصيل العروض والمحامين */}
      <Dialog open={isOffersOpen} onOpenChange={(val) => { if (Boolean(acceptingOfferId) || acceptLockRef.current) return; setIsOffersOpen(val); }}>
        <DialogContent className="sm:max-w-xl w-[95vw] rounded-[2.5rem] p-4 sm:p-6 bg-slate-50 max-h-[85vh] overflow-y-auto" dir={language === 'ar' ? 'rtl' : 'ltr'}>
          <DialogHeader>
            <DialogTitle className="text-center text-slate-800 font-black text-lg sm:text-xl mb-2">
              {t('عروض المحامين')}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 mt-2">
            {selectedTask?.assignedLawyerId ? (
              <div className="bg-emerald-50 border border-emerald-200 p-5 sm:p-6 rounded-[2rem] space-y-3">
                <div className="flex items-center gap-2 text-emerald-700 font-black text-base sm:text-lg">
                  <CheckCircle size={24} />
                  <span>{t('تم تعيين المحامي بنجاح')}</span>
                </div>
                <p className="text-slate-800 font-bold text-sm sm:text-base">{selectedTask.assignedLawyerName}</p>
                <p className="text-emerald-700 font-bold text-sm sm:text-base">
                  {t('الأتعاب المتفق عليها')} : {selectedTask.assignedLawyerFee}{t('جنيه')}
                </p>
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 bg-white p-4 rounded-2xl border border-emerald-100">
                  <div className="flex items-center gap-2">
                    <Phone size={20} className="text-emerald-600 shrink-0" />
                    <span className="font-bold text-slate-700 text-xs sm:text-sm">{t('الهاتف')}</span>
                  </div>
                  <a href={`tel:${selectedTask.assignedLawyerPhone}`} className="font-black text-emerald-600 underline text-sm sm:text-base">
                    {selectedTask.assignedLawyerPhone || t('غير متوفر')}
                  </a>
                </div>

                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 w-full pt-2">
                  <span className="text-xs font-black text-emerald-800">{t('تقييم')}</span>
                  {selectedTask.clientRated ? (
                    <span className="text-xs font-bold text-emerald-600 bg-emerald-100/60 px-3 py-1.5 rounded-xl">
                      {t('✓ تم إرسال تقييمك بنجاح')}
                    </span>
                  ) : (
                    <div className="flex items-center gap-1.5 justify-end">
                      {[1, 2, 3, 4, 5].map((star) => {
                        const isFilled = star <= hoverRating;
                        return (
                          <button
                            key={star}
                            type="button"
                            disabled={isSubmittingRating}
                            onMouseEnter={() => setHoverRating(star)}
                            onMouseLeave={() => setHoverRating(0)}
                            onClick={async () => {
                              if (ratingLockRef.current || isSubmittingRating) return;
                              ratingLockRef.current = true;
                              setIsSubmittingRating(true);
                              try {
                                await addDoc(collection(db, 'ratings'), {
                                  consultationId: selectedTask.id,
                                  evaluatorId: selectedTask.clientId,
                                  evaluatorRole: 'client',
                                  clientId: selectedTask.clientId,
                                  clientName: selectedTask.clientName || '',
                                  lawyerId: selectedTask.assignedLawyerId,
                                  lawyerName: selectedTask.assignedLawyerName,
                                  rating: star,
                                  createdAt: serverTimestamp()
                                });

                                const docRef = doc(db, 'emergency_lawyer', selectedTask.id);
                                const snap = await getDoc(docRef);
                                if (snap.exists()) {
                                  const data = snap.data();
                                  const lawyerAlreadyRated = data.lawyerRated === true;
                                  
                                  await updateDoc(docRef, {
                                    clientRated: true,
                                    ...(lawyerAlreadyRated ? { status: 'completed' } : {})
                                  });
                                }

                                setSelectedTask((prev: any) => prev ? { ...prev, clientRated: true } : null);

                                toast({ title: t('تم تسجيل تقييم المحامي بنجاح') });
                              } catch (err) {
                                console.error("Error submitting rating:", err);
                                toast({ title: t('حدث خطأ أثناء حفظ التقييم'), variant: "destructive" });
                              } finally {
                                ratingLockRef.current = false;
                                setIsSubmittingRating(false);
                              }
                            }}
                            className="p-1 transition-transform hover:scale-110 focus:outline-none disabled:opacity-50"
                          >
                            <Star
                              size={22}
                              className={`transition-colors duration-200 ${
                                isFilled 
                                  ? "fill-amber-400 text-amber-400 drop-shadow-sm" 
                                  : "fill-transparent text-amber-300"
                              }`}
                            />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ) : selectedTask?.offers && selectedTask.offers.length > 0 ? (
              <div className="space-y-3">
                {[...selectedTask.offers]
                  .sort((a: any, b: any) => {
                    const timeA = new Date(a.offerTimestamp || 0).getTime();
                    const timeB = new Date(b.offerTimestamp || 0).getTime();
                    return timeB - timeA;
                  })
                  .map((offer: any, idx: number) => (
                    <OfferCardItem 
                      key={idx}
                      offer={offer}
                      selectedTask={selectedTask}
                      acceptingOfferId={acceptingOfferId}
                      handleAcceptOffer={handleInitiateAcceptOffer}
                      db={db}
                    />
                  ))}
              </div>
            ) : (
              <div className="bg-white p-8 sm:p-12 rounded-[2rem] text-center shadow-sm">
                <p className="text-slate-400 font-bold text-sm sm:text-base">{t('جاري انتظار عروض المحامين القريبين')}</p>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* دايالوج تأكيد حذف/إلغاء الطلب */}
      <Dialog open={!!taskToDelete} onOpenChange={(open) => { if (isDeleting || deleteLockRef.current) return; if (!open) setTaskToDelete(null); }}>
        <DialogContent className="sm:max-w-md w-[95vw] rounded-[2rem] p-6 bg-white" dir={language === 'ar' ? 'rtl' : 'ltr'}>
          <DialogHeader className="text-center space-y-2">
            <div className="mx-auto bg-red-100 p-3 rounded-full w-fit text-red-600 shadow-sm">
              <AlertTriangle size={28} />
            </div>
            <DialogTitle className="text-xl font-black text-slate-800">{t('تأكيد إلغاء الطلب')}</DialogTitle>
            <DialogDescription className="text-slate-500 text-sm">
              {t('هل أنت متأكد من رغبتك في إلغاء وحذف هذا الطلب نهائياً ؟ لا يمكن التراجع عن هذا الإجراء')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex gap-2 sm:justify-start pt-4">
            <Button
              variant="destructive"
              disabled={isDeleting}
              onClick={confirmAndDeleteTask}
              className="rounded-xl font-bold bg-red-600 hover:bg-red-700 flex-1"
            >
              {isDeleting ? <Loader2 className="animate-spin" size={16} /> : t('نعم، إلغاء الطلب')}
            </Button>
            <Button
              variant="outline"
              disabled={isDeleting}
              onClick={() => setTaskToDelete(null)}
              className="rounded-xl font-bold border-slate-200 text-slate-700 flex-1"
            >
              {t('تراجع')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      <Dialog open={is10PercentModalOpen} onOpenChange={(val) => { if (Boolean(acceptingOfferId) || acceptLockRef.current) return; setIs10PercentModalOpen(val); }}>
        <DialogContent aria-describedby={undefined} className="sm:max-w-md w-[95vw] rounded-[2.5rem] p-6 bg-white" dir={language === 'ar' ? 'rtl' : 'ltr'}>
          <DialogHeader className="text-center space-y-2">
            <div className="mx-auto bg-amber-100 p-3 rounded-full w-fit text-amber-600 shadow-sm">
              <Percent size={28} />
            </div>
            <DialogTitle className="text-xl font-black text-slate-800 text-center">{t('تأكيد قبول العرض وتفاصيل الأتعاب')}</DialogTitle>
          </DialogHeader>

          <DialogDescription className="text-slate-600 text-sm leading-relaxed pt-2 text-start">
            {pendingAcceptOffer && (() => {
              const fullPrice = Number(pendingAcceptOffer.offer || pendingAcceptOffer.price || pendingAcceptOffer.fee || 0);
              const depositAmount = fullPrice * 0.10;
              const remainingAmount = fullPrice - depositAmount;

              return (
                <div className="space-y-3 bg-slate-50 p-4 rounded-2xl border border-slate-100 mt-2">
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-slate-500 font-bold">{t('إجمالي أتعاب المحامي')}</span>
                    <span className="font-black text-slate-700 text-base" dir="ltr">{t('جنيه')} {fullPrice}</span>
                  </div>

                  <div className="flex justify-between items-center text-sm border-t border-slate-200 pt-2">
                    <span className="text-emerald-700 font-bold">
                      {t('المقدم المطلوب الآن')} 10%
                    </span>
                    <span className="font-black text-emerald-600 text-base" dir="ltr">$ {depositAmount}</span>
                  </div>

                  <div className="flex justify-between items-center text-sm border-t border-slate-200 pt-2">
                    <span className="text-slate-500 font-bold">{t('المتبقي للمحامي يدفع عند اللقاء')}</span>
                    <span className="font-black text-slate-700" dir="ltr">{t('جنيه')} {remainingAmount}</span>
                  </div>

                  <p className="text-xs text-slate-400 pt-1 leading-normal border-t border-slate-200/60 text-start">
                    * {t('سيتم دفع قيمة المقدم فقط لتعيين المحامي فوراً وإظهار بيانات التواصل المباشرة')}
                  </p>
                </div>
              );
            })()}
          </DialogDescription>

          <DialogFooter className="flex gap-2 sm:justify-start pt-4">
            <Button
              disabled={Boolean(acceptingOfferId)}
              onClick={handleConfirmAcceptOffer10Percent}
              className="rounded-xl font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex-1 h-12 cursor-pointer"
            >
              {acceptingOfferId ? <Loader2 className="animate-spin" size={18} /> : t('موافق')}
            </Button>
            <Button
              variant="outline"
              disabled={Boolean(acceptingOfferId)}
              onClick={() => {
                setIs10PercentModalOpen(false);
                setPendingAcceptOffer(null);
              }}
              className="rounded-xl font-bold border-slate-200 text-slate-700 flex-1 h-12 cursor-pointer"
            >
              {t('إلغاء')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function TaskCardItem({ task, onSelect, onDeleteClick }: { task: any, onSelect: (t: any) => void, onDeleteClick: (t: any) => void }) {
  const [isExpanded, setIsExpanded] = useState(false);
  const { t } = useLanguage();

  return (
    <Card 
      className="p-4 sm:p-5 rounded-[2rem] border-none shadow-sm bg-white hover:shadow-md transition-all flex flex-col gap-3 w-full text-start"
    >
      <div 
        onClick={() => onSelect(task)}
        className="cursor-pointer flex flex-col md:flex-row items-start md:items-center justify-between gap-3 w-full"
      >
        <div className="flex items-center gap-3 sm:gap-4 w-full md:w-auto">
          <div className="bg-red-50 p-3 rounded-2xl shrink-0">
            <Zap className="text-red-600" size={22} />
          </div>
          <div className="space-y-1 overflow-hidden">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-black text-slate-800 text-sm sm:text-base">{t('طوارئ')}</span>
              <span className={`text-xs px-2.5 py-0.5 rounded-full font-bold ${
                task.status === 'assigned' ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600'
              }`}>
                {task.status === 'assigned' 
                  ? t('تم تعيين محامي') 
                  : (task.offers && task.offers.length > 0 ? `$ (${task.offers.length}) ${t('العروض')}` : t('جاري استقبال العروض'))}
              </span>
            </div>
            
            <p className={`text-xs sm:text-sm text-slate-600 ${isExpanded ? '' : 'line-clamp-1'} break-words`}>
              {task.situationDescription}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between md:justify-end gap-3 w-full md:w-auto pt-2 md:pt-0 border-t md:border-t-0 border-slate-100 shrink-0">
          {task.status === 'completed' && (
            <span className="text-xs font-bold text-emerald-700 bg-emerald-100 px-3 py-1 rounded-full shrink-0">
              {t('✓ مكتملة')}
            </span>
          )}
          <div className="text-start flex items-center gap-2">
            <span className="text-xs text-slate-400 font-bold flex items-center gap-2 flex-wrap">
              {t('عرض التفاصيل والعروض')}
              {task.offers && task.offers.length > 0 && task.clientViewed === false && (
                <span className="flex items-center gap-1">
                  <span className="text-xs text-red-500 font-bold">{t('عرض جديد')}</span>
                  <span className="relative flex h-3 w-3">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500"></span>
                  </span>
                </span>
              )}
            </span>
          </div>
        </div>
      </div>

      <div className="flex justify-between items-center border-t border-slate-100 pt-2 text-xs text-slate-400">
        <div className="flex items-center gap-2">
          {task.status === 'pending' && (
            <button 
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteClick(task);
              }}
              className="flex items-center gap-1 font-bold text-blue-600 hover:text-blue-700 bg-blue-50 hover:bg-blue-100 px-3 py-1 rounded-xl transition-colors"
            >
              <Trash2 size={14} />
              <span>{t('إلغاء الطلب')}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button 
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsExpanded(!isExpanded);
            }}
            className="flex items-center gap-1 font-bold text-slate-600 hover:text-slate-800 bg-slate-100 px-3 py-1 rounded-xl transition-colors"
          >
            <span>{isExpanded ? t('إخفاء') : t('قراءة المزيد')}</span>
            {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        </div>
      </div>
    </Card>
  );
}

function OfferCardItem({ offer, selectedTask, acceptingOfferId, handleAcceptOffer, db }: { offer: any, selectedTask: any, acceptingOfferId: string | null, handleAcceptOffer: (o: any) => void, db: any }) {
  const { t } = useLanguage();
  const lId = offer.bidderId || offer.lawyerId || offer.uid;
  const lName = offer.lawyerName || offer.bidderName || 'محامي';
  const isAccepting = acceptingOfferId === lId;
  const anyOfferAccepting = Boolean(acceptingOfferId);

  const [lawyerRatingInfo, setLawyerRatingInfo] = useState({ avg: 0, count: 0 });

  useEffect(() => {
    if (!lId) return;
    
    const fetchLawyerRatings = async () => {
      try {
        const ratingsRef = collection(db, "ratings");
        const q1 = query(ratingsRef, where("colleagueId", "==", lId), where("evaluatorRole", "==", "client"));
        const q2 = query(ratingsRef, where("lawyerId", "==", lId), where("evaluatorRole", "==", "client"));
        
        const [snap1, snap2] = await Promise.all([getDocs(q1), getDocs(q2)]);
        
        const docsMap = new Map();
        [...snap1.docs, ...snap2.docs].forEach(docSnap => {
          docsMap.set(docSnap.id, docSnap.data());
        });

        const allRatings = Array.from(docsMap.values());
        
        if (allRatings.length > 0) {
          const totalSum = allRatings.reduce((acc: number, curr: any) => acc + (Number(curr.rating) || 0), 0);
          const avgRating = (totalSum / allRatings.length).toFixed(1);
          setLawyerRatingInfo({
            avg: Number(avgRating),
            count: allRatings.length
          });
        }
      } catch (err) {
        console.error("Error fetching lawyer ratings:", err);
      }
    };

    fetchLawyerRatings();
  }, [lId, db]);

  return (
    <Card className="p-3 sm:p-4 rounded-2xl flex flex-row items-center justify-between bg-white border border-slate-100 shadow-sm hover:shadow-md transition-all gap-3 w-full">
      <div className="flex items-center gap-3 overflow-hidden text-start">
        <div className="shrink-0">
          {offer.lawyerPhoto ? (
            <img 
              src={offer.lawyerPhoto} 
              alt={lName} 
              className="w-12 h-12 sm:w-14 sm:h-14 rounded-full object-cover border-2 border-indigo-100 shadow-sm" 
            />
          ) : (
            <div className="bg-indigo-50 p-2 rounded-full flex items-center justify-center w-12 h-12 sm:w-14 sm:h-14">
              <User className="text-indigo-600" size={24} />
            </div>
          )}
        </div>

        <div className="space-y-0.5 overflow-hidden text-start">
          <p className="font-black text-slate-800 text-sm sm:text-base truncate">{lName}</p>
          
          <div className="flex items-center gap-1 text-xs text-amber-500 font-bold">
            <Star size={14} className="fill-amber-400 text-amber-400 shrink-0" />
            <span>{lawyerRatingInfo.avg > 0 ? lawyerRatingInfo.avg : t('جديد')}</span>
            <span className="text-slate-400 text-[11px]">({lawyerRatingInfo.count} {t('تقييم')})</span>
          </div>

          <p className="text-xs sm:text-sm font-black text-indigo-600">
            {t('السعر')}: {Number(offer.price || offer.offer || 0).toLocaleString()} {t('جنيه')}
          </p>
        </div>
      </div>

      <div className="shrink-0">
        <Button 
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (handleAcceptOffer) {
              handleAcceptOffer(offer);
            }
          }}
          disabled={anyOfferAccepting}
          className="rounded-xl font-bold bg-red-600 hover:bg-red-700 text-white h-9 px-4 transition-all shadow-sm text-xs flex items-center justify-center gap-1.5 cursor-pointer relative z-10"
        >
          {isAccepting ? <Loader2 className="animate-spin" size={16} /> : t('قبول العرض')}
        </Button>
      </div>
    </Card>
  );
}