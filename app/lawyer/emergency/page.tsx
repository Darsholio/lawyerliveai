'use client';

import React, { useState, useEffect } from 'react';
import { collection, query, where, updateDoc, doc, getDoc, arrayUnion, Timestamp, onSnapshot, addDoc, serverTimestamp, orderBy } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { onAuthStateChanged, User } from 'firebase/auth';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/app/hooks/use-toast';
import { Loader2, Inbox, Send, Siren, ShieldAlert, Phone, User as UserIcon, X, Eye, ChevronDown, ChevronUp, Star, Search, XCircle, MapPin } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { ar, enUS } from 'date-fns/locale';
import { useSearchParams } from 'next/navigation';
import { useLanguage } from '@/components/language-switcher';

const superAdminId = "XHRJQedcrcVNpSHGCwUWiCwlQdq2";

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

function isIosEmergencyDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    Capacitor?: { getPlatform?: () => string };
  };
  if (win.Capacitor?.getPlatform?.() === 'ios') return true;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /iPhone|iPad|iPod/i.test(ua);
}

type UnifiedEmergencyRequest = {
  id: string;
  sourceCollection: 'emergency_lawyer';
  title: string;
  description: string;
  createdAt: Timestamp;
  status: string;
  bidders?: string[];
  declinedLawyers?: string[];
  assignedLawyerId?: string;
  clientName?: string;
  clientPhone?: string;
  clientEmail?: string;
  locationCoords?: { lat: number; lng: number } | null;
  distanceKm?: number | null;
};

const RequestCard = ({ 
  request, 
  onOfferSubmit, 
  onDeclineRequest,
  isSubmitting, 
  currentUserId 
}: { 
  request: UnifiedEmergencyRequest; 
  onOfferSubmit: (requestId: string, fee: number) => void; 
  onDeclineRequest: (requestId: string) => void;
  isSubmitting: string | boolean; 
  currentUserId?: string;
}) => {
  const { t, language } = useLanguage();
  const isArabic = language === 'ar';

  const timeAgo = request.createdAt 
    ? formatDistanceToNow(request.createdAt.toDate(), { addSuffix: true, locale: isArabic ? ar : enUS }) 
    : (isArabic ? 'منذ وقت قليل' : 'Just a moment ago');

  const [fee, setFee] = useState('');
  const [isOfferOpen, setIsOfferOpen] = useState(false);
  const [showContactModal, setShowContactModal] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [hoverRating, setHoverRating] = React.useState(0);
  const { toast } = useToast();
  const [localRated, setLocalRated] = useState((request as any).lawyerRated === true);
  const isAssignedToMe = request.assignedLawyerId === currentUserId;
  const isThisSubmitting = isSubmitting === request.id;

  const isPending = !request.status || request.status === 'pending';

  const handleOfferAction = () => {
    if (!isOfferOpen) {
      setIsOfferOpen(true);
      return;
    }
    if (!fee || isNaN(Number(fee)) || Number(fee) <= 0) {
      toast({ variant: 'destructive', title: t('خطأ في الأتعاب'), description: t('ادخل المبلغ') });
      return;
    }
    onOfferSubmit(request.id, Number(fee));
  };

  return (
    <>
      <Card 
        className={`border-red-200 shadow-md hover:shadow-lg transition-all relative overflow-hidden bg-white w-full ${isAssignedToMe ? 'border-2 border-amber-500 shadow-amber-100' : ''}`}
        dir={isArabic ? 'rtl' : 'ltr'}
      >
        <div className={`absolute top-0 right-0 left-0 h-1 ${isAssignedToMe ? 'bg-amber-500' : 'bg-red-600'}`} />
        
        <div 
          onClick={() => setIsExpanded(!isExpanded)}
          className={`p-3.5 sm:p-6 pb-3 cursor-pointer select-none flex items-center justify-between gap-2 transition-colors hover:bg-gray-50/50 ${isArabic ? 'text-right' : 'text-left'}`}
        >
          <div className="flex items-center gap-2.5 sm:gap-3 overflow-hidden min-w-0">
            <div className={`${isAssignedToMe ? 'bg-amber-100 text-amber-600' : 'bg-red-100 text-red-600'} p-2 sm:p-2.5 rounded-full shrink-0`}>
              <Siren className={`h-4 w-4 sm:h-5 sm:w-5 ${isAssignedToMe ? '' : 'animate-bounce'}`} />
            </div>
            <div className={`min-w-0 ${isArabic ? 'text-right' : 'text-left'}`}>
              <div className="flex items-center gap-2 flex-wrap">
                <CardTitle className={`text-sm sm:text-xl font-headline ${isAssignedToMe ? 'text-amber-700' : 'text-red-700'} truncate`}>
                  <span>{request.title}</span>
                </CardTitle>

                {typeof request.distanceKm === 'number' && (
                  <span className="text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full shrink-0 inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3 text-blue-600" />
                    {isArabic ? `يبعد ${request.distanceKm.toFixed(1)} كم` : `${request.distanceKm.toFixed(1)} km away`}
                  </span>
                )}

                {isAssignedToMe && (
                  <span className="text-xs font-bold text-emerald-600 bg-emerald-50 border border-emerald-200 shadow-sm shadow-emerald-100 px-2.5 py-0.5 rounded-full shrink-0 inline-flex items-center gap-1">            
                    {t('مسند إليك')} 🔒
                  </span>
                )}
              </div>
              <CardDescription className="font-medium text-gray-500 text-xs sm:text-sm pt-0.5">{timeAgo}</CardDescription>
            </div>
          </div>
          
          <div className="flex items-center gap-2 shrink-0">
            {request.status === 'completed' && (
              <span className="text-xs font-bold text-emerald-700 bg-emerald-100 px-3 py-1 rounded-full shrink-0">
                ✓ {t('مكتملة')}
              </span>
            )}
            <div className="flex items-center gap-1.5 text-gray-400">
              <span className="text-xs font-semibold hidden sm:inline">{isExpanded ? t('إخفاء') : t('المزيد')}</span>
              {isExpanded ? <ChevronUp className="h-5 w-5 text-gray-600" /> : <ChevronDown className="h-5 w-5 text-gray-600" />}
            </div>
          </div>
        </div>
        
        {isExpanded && (
          <div className="animate-in fade-in duration-200" dir={isArabic ? 'rtl' : 'ltr'}>
            <CardContent className={`p-3.5 sm:p-6 pt-0 pb-3.5 ${isArabic ? 'text-right' : 'text-left'}`}>
              <p className="text-xs sm:text-base text-gray-800 font-medium leading-relaxed bg-red-50/50 p-3.5 sm:p-4 rounded-xl border border-red-100 break-words">
                {request.description}
              </p>
            </CardContent>

            <CardFooter className="p-3.5 sm:p-6 pt-2.5 flex flex-col gap-3 border-t border-gray-100">
              {isAssignedToMe ? (
                <div className={`w-full flex flex-col sm:flex-row items-center justify-between gap-3 bg-amber-50/60 p-3.5 sm:p-4 rounded-xl border-amber-200 ${isArabic ? 'text-right' : 'text-left'}`}>
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs sm:text-sm font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 shadow-sm shadow-emerald-100">
                    <Phone className="h-4 w-4 text-emerald-600" />
                    {t('يمكنك التواصل مع العميل مباشرة')}
                  </div>
                  <Button 
                    onClick={() => setShowContactModal(true)}
                    className="bg-amber-600 hover:bg-amber-700 text-white font-bold h-10 sm:h-11 px-5 w-full sm:w-auto shrink-0 shadow-md rounded-xl text-xs sm:text-sm"
                  >
                    <Eye className={`h-4 w-4 ${isArabic ? 'ml-2' : 'mr-2'}`} />
                    <span>{t('عرض بيانات التواصل')}</span>
                  </Button>
                </div>
              ) : (
                <div className="w-full flex items-center justify-between gap-2 flex-wrap">
                  {isOfferOpen ? (
                    <div className="flex items-center gap-1.5 bg-red-50/50 border border-red-200 rounded-xl p-1 flex-1 min-w-[160px] max-w-xs">
                      <Label htmlFor={`fee-${request.id}`} className="sr-only">{t('الأتعاب')}</Label>
                      <Input 
                        id={`fee-${request.id}`} 
                        type="text"
                        inputMode="numeric"
                        placeholder={t('ادخل المبلغ')} 
                        value={fee} 
                        onChange={(e) => {
                          const val = e.target.value.replace(/\D/g, '');
                          setFee(val);
                        }} 
                        disabled={isThisSubmitting} 
                        className="h-9 text-xs sm:text-sm bg-white border-red-100 focus:border-red-500 text-center rounded-lg font-bold px-2" 
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setIsOfferOpen(false);
                          setFee('');
                        }}
                        disabled={isThisSubmitting}
                        aria-label={t('إلغاء')}
                        className="h-9 w-9 rounded-lg flex items-center justify-center text-gray-500 hover:bg-red-100/70 transition-colors shrink-0"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : isPending ? (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={isThisSubmitting}
                      onClick={() => onDeclineRequest(request.id)}
                      className="bg-orange-500 hover:bg-orange-600 text-white font-bold border-orange-500 text-xs h-9 px-3 sm:px-4 rounded-xl transition-all shrink-0"
                    >
                      <XCircle className={`h-4 w-4 ${isArabic ? 'ml-1.5' : 'mr-1.5'}`} />
                      <span>{t('آسف لا أستطيع')}</span>
                    </Button>
                  ) : (
                    <div />
                  )}

                  <Button 
                    type="button"
                    onClick={handleOfferAction}
                    disabled={isThisSubmitting} 
                    className={`${isOfferOpen ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'} text-white h-9 px-4 text-xs sm:text-sm font-bold shrink-0 transition-all rounded-xl gap-1.5`}
                  >
                    {isThisSubmitting ? (
                      <Loader2 className="h-4 w-4 animate-spin text-white" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    <span>{isOfferOpen ? t('إرسال') : t('قدم عرض')}</span>
                  </Button>
                </div>
              )}
            </CardFooter>
          </div>
        )}
      </Card>

      {showContactModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className={`bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl relative animate-in fade-in zoom-in duration-200 ${isArabic ? 'text-right' : 'text-left'}`} dir={isArabic ? 'rtl' : 'ltr'}>
            <button 
              onClick={() => setShowContactModal(false)}
              className={`absolute top-4 ${isArabic ? 'left-4' : 'right-4'} text-gray-400 hover:text-gray-600`}
            >
              <X className="h-6 w-6" />
            </button>
            
            <div className={`flex items-center gap-3 mb-4 border-b pb-3 ${isArabic ? 'flex-row' : 'flex-row'}`}>
              <div className="bg-amber-100 p-2 rounded-full text-amber-600">
                <UserIcon className="h-6 w-6" />
              </div>
              <h3 className="text-xl font-bold text-gray-800">{t('بيانات التواصل')}</h3>
            </div>

            <div className="space-y-4 py-2">
              <div className="bg-gray-50 p-3 rounded-xl border">
                <span className="text-xs text-gray-500 block">{t('العميل')}</span>
                <span className="text-base font-bold text-gray-800">{(request as any).clientName || t('غير متوفر')}</span>
              </div>

              <div className="bg-gray-50 p-3 rounded-xl border">
                <span className="text-xs text-gray-500 block">{t('الهاتف')}</span>
                {(request as any).clientPhone ? (
                  <a 
                    href={`tel:${(request as any).clientPhone}`} 
                    className="text-base font-bold text-blue-600 hover:text-blue-700 hover:underline dir-ltr block transition-colors"
                  >
                    {(request as any).clientPhone}
                  </a>
                ) : (
                  <span className="text-base font-bold text-gray-800 block">{t('غير متوفر')}</span>
                )}
              </div>

              <div className={`w-full border-t pt-4 mt-4 flex flex-col sm:flex-row items-center justify-between gap-3 bg-gray-50/80 p-4 rounded-xl border-gray-100`}>
                <span className="text-sm font-semibold text-gray-700">{t('تقييم العميل')}</span>
                
                {localRated || (request as any).lawyerRated ? (
                  <span className="text-xs font-bold text-emerald-600 bg-emerald-100/60 px-3 py-1.5 rounded-xl w-fit">
                    ✓ {t('تم تقييمك للعميل بنجاح')}
                  </span>
                ) : (
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((star) => {
                      const isFilled = star <= hoverRating;
                      return (
                        <button
                          key={star}
                          type="button"
                          onMouseEnter={() => setHoverRating(star)}
                          onMouseLeave={() => setHoverRating(0)}
                          onClick={async () => {
                            try {
                              const req = request as any;
                              const lawyerId = req.assignedLawyerId || req.lawyerId || '';
                            
                              let fetchedLawyerName = 'محامي';
                              if (lawyerId) {
                                const userDocRef = doc(db, 'users', lawyerId);
                                const userSnap = await getDoc(userDocRef);
                                if (userSnap.exists()) {
                                  const userData = userSnap.data();
                                  fetchedLawyerName = userData.fullName || userData.name || userData.firstName || 'محامي';
                                }
                              }

                              await addDoc(collection(db, 'ratings'), {
                                consultationId: req.id,
                                evaluatorId: lawyerId,
                                evaluatorRole: 'lawyer',
                                clientId: req.clientId || req.client_id || req.userId || req.requesterId || '',
                                clientName: req.clientName || '',
                                lawyerId: lawyerId,
                                lawyerName: fetchedLawyerName,
                                rating: star,
                                createdAt: serverTimestamp()
                              });

                              const docRef = doc(db, 'emergency_lawyer', req.id);
                              const snap = await getDoc(docRef);
                              if (snap.exists()) {
                                const data = snap.data();
                                const clientAlreadyRated = data.clientRated === true;
                                await updateDoc(docRef, {
                                  lawyerRated: true,
                                  status: clientAlreadyRated ? 'completed' : (data.status || 'pending') 
                                });
                              }

                              setLocalRated(true);
                              if (typeof toast === 'function') {
                                toast({ title: t("تم التقييم بنجاح"), variant: "default" });
                              }
                            } catch (err) {
                              console.error("Error submitting rating:", err);
                              if (typeof toast === 'function') {
                                toast({ title: t("خطأ"), variant: "destructive" });
                              }
                            }
                          }}
                        >
                          <Star className={`w-5 h-5 transition-colors ${isFilled ? 'text-yellow-400 fill-yellow-400' : 'text-gray-300'}`} />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <Button onClick={() => setShowContactModal(false)} className="w-full bg-gray-800 hover:bg-gray-900 text-white">
                {t('إغلاق')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default function EmergencyRequestsPage() {
  const [user, setUser] = useState<User | null>(null);
  const isSuperAdmin = user?.uid === superAdminId;
  const [requests, setRequests] = useState<UnifiedEmergencyRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState<string | boolean>(false);
  const [isIosDevice, setIsIosDevice] = useState(false);
  const [lawyerLocation, setLawyerLocation] = useState<{ lat: number; lng: number } | null>(null);
  const { toast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const { t, language } = useLanguage();
  const isArabic = language === 'ar';

  useEffect(() => {
    setIsIosDevice(isIosEmergencyDevice());
  }, []);
  
  const filteredRequests = requests.filter((req: any) => {
    const query = searchTerm.toLowerCase();
    const clientName = (req.clientName || '').toLowerCase();
    const description = (req.description || '').toLowerCase();
    return clientName.includes(query) || description.includes(query);
  });

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => setUser(currentUser));
    return () => unsubscribe();
  }, []);

  // جلب موقع المحامي الحالي من Firestore (مع fallback لـ GPS المتصفح)
  useEffect(() => {
    if (!user) return;
    let isMounted = true;

    const loadLawyerLocation = async () => {
      try {
        const userSnap = await getDoc(doc(db, 'users', user.uid));
        if (userSnap.exists()) {
          const loc = userSnap.data()?.currentLocation;
          if (loc && typeof loc.lat === 'number' && typeof loc.lng === 'number') {
            if (isMounted) setLawyerLocation({ lat: loc.lat, lng: loc.lng });
            return;
          }
        }
      } catch (err) {
        console.error("Error fetching lawyer location from Firestore:", err);
      }

      if (typeof window !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            if (isMounted) {
              setLawyerLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
            }
          },
          () => {},
          { enableHighAccuracy: false, timeout: 5000 }
        );
      }
    };

    void loadLawyerLocation();
    return () => {
      isMounted = false;
    };
  }, [user]);

  const searchParams = useSearchParams();
  const openId = searchParams.get('openId');
  const [selectedRequest, setSelectedRequest] = useState<UnifiedEmergencyRequest | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);

  useEffect(() => {
    if (openId && requests.length > 0) {
      const targetRequest = requests.find(req => req.id === openId);
      if (targetRequest) {
        setSelectedRequest(targetRequest);
        setIsExpanded(true);
      }
    }
  }, [openId, requests]);

  useEffect(() => {
    if (!user) return;

    const unsubscribe = onSnapshot(collection(db, 'emergency_lawyer'), (snap) => {
      const emergencyLawyerList: UnifiedEmergencyRequest[] = snap.docs.map(doc => {
        const data = doc.data();
        const coords = data.locationCoords || null;
        const distanceKm =
          lawyerLocation && coords && typeof coords.lat === 'number' && typeof coords.lng === 'number'
            ? calculateDistance(lawyerLocation, coords)
            : null;

        return {
          id: doc.id,
          sourceCollection: 'emergency_lawyer',
          title: data.clientName || 'نجدة قانونية عاجلة',
          description: data.situationDescription || '',
          createdAt: data.createdAt || Timestamp.now(),
          status: data.status,
          bidders: data.bidders || [],
          declinedLawyers: data.declinedLawyers || [],
          assignedLawyerId: data.assignedLawyerId,
          clientName: data.clientName,
          clientPhone: data.clientPhone || data.phone,
          locationCoords: coords,
          distanceKm,
        };
      });

      const combined = emergencyLawyerList.filter((r: any) => {
        const isAssignedToMe = r.assignedLawyerId === user.uid;
        const isAssignedToSomeoneElse = r.assignedLawyerId && r.assignedLawyerId !== user.uid;
        const isCompleted = r.status === 'completed';

        if (isAssignedToSomeoneElse || (isCompleted && !isAssignedToMe)) {
          return false;
        }

        const notBidded = !r.bidders?.includes(user.uid);
        const notDeclined = !r.declinedLawyers?.includes(user.uid);
        const notAssignedToAnyone = !r.assignedLawyerId;

        // للسوبر أدمن: يلتقط طلبات الطوارئ المتاحة (غير المكتملة أو المسندة إليه) دون تقييد بالمسافة أو الموقع
        if (isSuperAdmin) {
          return isAssignedToMe || (notAssignedToAnyone && notBidded && notDeclined);
        }

        if (isAssignedToMe) {
          return true;
        }

        if (!notAssignedToAnyone || !notBidded || !notDeclined) {
          return false;
        }

        // للمحامي العادي: يشوف فقط الطلبات اللي ضمن 10 كم ومحدد لها موقع جغرافي
        if (typeof r.distanceKm !== 'number' || r.distanceKm > 10) {
          return false;
        }

        return true;
      });
 
      const uniqueRequests = Array.from(new Map(combined.map(item => [item.id, item])).values());
      
      uniqueRequests.sort((a: any, b: any) => {
        const timeA = a.createdAt?.toMillis ? a.createdAt.toMillis() : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
        const timeB = b.createdAt?.toMillis ? b.createdAt.toMillis() : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
        return timeB - timeA;
      });
 
      setRequests(uniqueRequests);
      setIsLoading(false);
    });

    return () => unsubscribe();
  }, [user, isSuperAdmin, lawyerLocation]);

  const handleOfferSubmit = async (requestId: string, fee: number) => {
    if (!user) { toast({ variant: 'destructive', title: t('يجب تسجيل الدخول أولاً') }); return; }
    if (fee < 500 || fee > 10000) {
      toast({ variant: 'destructive', title: t('خطأ في الأتعاب'), description: t('يجب أن تكون الأتعاب بين 500 و 10,000') });
      return;
    }
    
    setIsSubmitting(requestId);
    try {
      const userSnap = await getDoc(doc(db, 'users', user.uid));
      const userData = userSnap.exists() ? userSnap.data() : { fullName: "محامي" };
      const lawyerName = userData.fullName || userData.firstName || "محامي";
      const targetDocRef = doc(db, 'emergency_lawyer', requestId);
      const targetDocSnap = await getDoc(targetDocRef);

      if (!targetDocSnap.exists()) {
        toast({ variant: 'destructive', title: t('الطلب غير موجود'), description: t('ربما تم إلغاء هذا الطلب.') });
        return;
      }
      const lawyerPhoto = userData.photoURL || userData.profileImage || "";
      const requestData = targetDocSnap.data();
      const clientWhoRequestedId = requestData.clientId;

      await updateDoc(targetDocRef, {
        bidders: arrayUnion(user.uid),
        offers: arrayUnion({ 
          lawyerId: user.uid, 
          lawyerName: lawyerName, 
          lawyerPhoto: lawyerPhoto,
          offer: fee, 
          offerTimestamp: new Date().toISOString() 
        }),
        clientViewed: false
      });

      if (clientWhoRequestedId) {
        await addDoc(collection(db, 'notifications'), {
          senderId: user.uid,
          targetUserId: clientWhoRequestedId,
          type: "emergency_offer_received",
          title: "🚨 عرض جديد على استغاثتك",
          message: `قام ${lawyerName} بتقديم عرض بقيمة ${fee} جنيه على استغاثتك`,      
          requestId: requestId,
          read: false,
          pushed: false,
          createdAt: serverTimestamp()
        });
      }

      toast({ title: t('تم تقديم عرضك'), description: t('سيتم إشعارك ان تم قبول عرضك') });
    } catch (error) {
      console.error("Error submitting offer:", error);
      toast({ variant: 'destructive', title: t('فشل إرسال العرض'), description: t('خطأ') });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeclineRequest = async (requestId: string) => {
    if (!user) { toast({ variant: 'destructive', title: t('يجب تسجيل الدخول أولاً') }); return; }
    setIsSubmitting(requestId);
    try {
      const targetDocRef = doc(db, 'emergency_lawyer', requestId);
      const targetDocSnap = await getDoc(targetDocRef);

      if (!targetDocSnap.exists()) {
        toast({ variant: 'destructive', title: t('الطلب غير موجود') });
        return;
      }

      await updateDoc(targetDocRef, {
        declinedLawyers: arrayUnion(user.uid)
      });

      toast({ title: t('تم الاعتذار عن الطلب'), description: t('لن يظهر لك هذا الطلب مرة أخرى') });
    } catch (error) {
      console.error("Error declining request:", error);
      toast({ variant: 'destructive', title: t('خطأ'), description: t('حدث خطأ أثناء تسجيل الاعتذار') });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) return (
    <div className="h-screen flex items-center justify-center bg-slate-50">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-red-600"></div>
    </div>
  );

  return (
    <div
      className={
        isIosDevice
          ? "h-dvh w-screen fixed inset-0 box-border flex flex-col bg-[#f8fafc] overflow-hidden px-3.5 pb-4 z-10"
          : "h-screen w-screen fixed inset-0 flex flex-col bg-[#f8fafc] overflow-hidden px-3 sm:px-6 lg:px-8 pt-16 pb-4 z-10"
      }
      style={
        isIosDevice
          ? { paddingTop: 'calc(env(safe-area-inset-top, 0px) + 84px)' }
          : undefined
      }
      dir={isArabic ? 'rtl' : 'ltr'}
    >
      
      <div className="w-full max-w-4xl mx-auto flex flex-col h-full min-h-0 overflow-hidden">
        
        {/* الهيدر ورأس الصفحة ملتصقان تماماً وبدون جاب علوي مع الشعار بجانب العنوان */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-4 sm:p-5 rounded-[2.2rem] shadow-sm border border-slate-100 flex-shrink-0 mb-3 mt-0">
          <div className="flex items-center gap-4 w-full">
            <div className="w-12 h-12 rounded-2xl overflow-hidden shadow-md bg-black border border-slate-900 p-0 flex items-center justify-center flex-shrink-0">
              <img 
                src="/logo.jpg" 
                alt="LawyerLive Logo" 
                className="w-full h-full object-contain" 
              />
            </div>
            <div className={isArabic ? 'text-right' : 'text-left'}>
              <h1 className="text-lg sm:text-xl font-black text-red-600">{t('طلبات الطوارئ')}</h1>
              <p className="text-xs text-slate-400 font-bold">{t('متابعة دقيقة لكل البلاغات والطلبات العاجلة')}</p>
            </div>
          </div>
        </div>

        {/* مربع البحث */}
        <div className="relative w-full flex-shrink-0 mb-3">
          <div className={`absolute inset-y-0 ${isArabic ? 'right-0 pr-4' : 'left-0 pl-4'} flex items-center pointer-events-none text-gray-400`}>
            <Search className="h-5 w-5" />
          </div>
          <Input
            type="text"
            placeholder={t('بحث')}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className={`w-full ${isArabic ? 'pr-12 pl-4 text-right' : 'pl-12 pr-4 text-left'} py-3 bg-white border border-gray-200 rounded-2xl shadow-sm focus:border-red-500 focus:ring-red-500 text-sm font-bold`}
          />
        </div>

        {/* التمرير حصرياً داخل الكروت والقائمة فقط */}
        <div className="flex-1 min-h-0 overflow-y-auto pr-1 pl-1 custom-scrollbar pb-10">
          <div className="grid gap-4 max-w-4xl mx-auto pt-1">
            {filteredRequests.length > 0 ? (
              filteredRequests.map((req) => (
                <RequestCard 
                  key={req.id} 
                  request={req} 
                  onOfferSubmit={handleOfferSubmit} 
                  onDeclineRequest={handleDeclineRequest}
                  isSubmitting={isSubmitting} 
                  currentUserId={user?.uid} 
                />
              ))
            ) : (
              <div className="text-center py-24 bg-muted/20 rounded-2xl border-2 border-dashed border-gray-200">
                <Inbox className="mx-auto h-16 w-16 text-muted-foreground opacity-40 mb-3" />
                <p className="text-gray-500 font-bold text-sm">
                  {searchTerm && searchTerm.trim() !== '' 
                    ? t('لا توجد نتائج لبحثك') 
                    : t('لا توجد طلبات')}
                </p>
              </div>
            )}
          </div>
        </div>

      </div>

    </div>
  );
}