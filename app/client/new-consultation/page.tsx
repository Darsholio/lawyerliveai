'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useForm, SubmitHandler } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useRouter } from 'next/navigation';
import { Loader2, ShieldAlert, Scale, Send } from 'lucide-react';
import { addDoc, collection, serverTimestamp, doc, getDoc, getDocs } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { onAuthStateChanged, User } from 'firebase/auth';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Form, FormControl, FormField, FormItem, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/app/hooks/use-toast';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import { useLanguage } from '@/components/language-switcher';
import { useBackgroundLocation } from '@/app/background-location/location-disclosure';

const getConsultationRequestSchema = (t: (key: string) => string) => z.object({
    subject: z.string().min(2, { message: t('الموضوع (مثلاً: جنائي، أسرة، مدني)') }),
    summary: z.string().min(10, { message: t('وضح أكثر') }),
  });

  type ConsultationRequestFormInputs = z.infer<ReturnType<typeof getConsultationRequestSchema>>;

function isIosMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    Capacitor?: { getPlatform?: () => string };
  };
  if (win.Capacitor?.getPlatform?.() === 'ios') return true;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /iPhone|iPad|iPod/i.test(ua);
}

function isAndroidMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  };
  const platform = win.Capacitor?.getPlatform?.();
  if (platform === 'android') return true;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /Android/i.test(ua) || (Boolean(win.Capacitor?.isNativePlatform?.()) && platform !== 'ios');
}

export default function NewConsultationPage() {
    const router = useRouter();
    const { toast } = useToast();
    const { t, language } = useLanguage();
    const { ensureForegroundLocation } = useBackgroundLocation();
    const [user, setUser] = useState<User | null>(null);
    const [userData, setUserData] = useState<any>(null); 
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isCanceling, setIsCanceling] = useState(false);
    const submitLockRef = useRef(false);
    const [accountStatus, setAccountStatus] = useState<string>('active');
    const [isLoadingPage, setIsLoadingPage] = useState(true);
    const [isIosDevice, setIsIosDevice] = useState(false);
    const [isAndroidDevice, setIsAndroidDevice] = useState(false);
    const consultationRequestSchema = getConsultationRequestSchema(t);

    useEffect(() => {
        setIsIosDevice(isIosMobileDevice());
        setIsAndroidDevice(isAndroidMobileDevice());
    }, []);

    useEffect(() => {
        const prevHtmlOverflow = document.documentElement.style.overflow;
        const prevBodyOverflow = document.body.style.overflow;

        document.documentElement.style.overflow = 'hidden';
        document.body.style.overflow = 'hidden';

        return () => {
            document.documentElement.style.overflow = prevHtmlOverflow;
            document.body.style.overflow = prevBodyOverflow;
        };
    }, []);

    useEffect(() => {
        const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
            if (currentUser) {
                setUser(currentUser);
                const userDoc = await getDoc(doc(db, 'users', currentUser.uid));
                if (userDoc.exists()) {
                    const data = userDoc.data();
                    setUserData(data);
                    setAccountStatus(data.accountStatus || 'active');
                }
            } else {
                router.push('/login');
            }
            setIsLoadingPage(false);
        });
        return () => unsubscribe();
    }, [router]);

    const form = useForm<ConsultationRequestFormInputs>({
        resolver: zodResolver(consultationRequestSchema),
        defaultValues: { subject: '', summary: '' },
    });

    const getCurrentLocation = (): Promise<{ lat: number; lng: number } | null> => {
        return new Promise((resolve) => {
            if (typeof window !== 'undefined' && navigator.geolocation) {
                navigator.geolocation.getCurrentPosition(
                    (position) => {
                        resolve({
                            lat: position.coords.latitude,
                            lng: position.coords.longitude,
                        });
                    },
                    (error) => {
                        console.error("خطأ في جلب الموقع الجغرافي للعميل:", error);
                        resolve(null);
                    },
                    { enableHighAccuracy: true, timeout: 8000 }
                );
            } else {
                resolve(null);
            }
        });
    };

    const executeConsultationSubmit = async (data: ConsultationRequestFormInputs) => {
        if (!user) {
            submitLockRef.current = false;
            setIsSubmitting(false);
            return;
        }

        try {
            const liveCoords = await getCurrentLocation();

            if (!liveCoords) {
                toast({ 
                    variant: 'destructive', 
                    title: t('مطلوب تفعيل الموقع الجغرافي 📍'), 
                    description: t('يرجى السماح بالوصول لموقعك لنتمكن من توصيلك بالمحامين الأقرب إليك')
                });
                submitLockRef.current = false;
                setIsSubmitting(false);
                return;
            }

            // 1. حفظ طلب الاستشارة الأساسي في قاعدة البيانات
            const docRef = await addDoc(collection(db, 'consultation_requests'), {
                clientId: user.uid,
                clientName: userData?.firstName || userData?.fullName || user.displayName || t('عميل'),
                subject: data.subject, 
                summary: data.summary, 
                offeredPrice: 0,          
                lawyerId: null, 
                status: 'pending', 
                isEmergency: false,
                createdAt: serverTimestamp(),
                hasUnreadByLawyer: true,
                clientHasUnread: false,
                locationCoords: {
                    lat: liveCoords.lat,
                    lng: liveCoords.lng
                }, 
            });

            // 2. جلب المحامين وتوزيع الإشعارات الجغرافية مع تنظيم الحقول بالكامل (userId, targetUserId, pushed: true)
            const usersSnapshot = await getDocs(collection(db, 'users'));
            const notificationPromises: Promise<any>[] = [];

            usersSnapshot.forEach((userDoc) => {
                const uData = userDoc.data();
                const userRole = uData.userType || uData.role;
                const lawyerLocation = uData.currentLocation;

                if (userRole === 'lawyer' && lawyerLocation && typeof lawyerLocation.lat === 'number' && typeof lawyerLocation.lng === 'number') {
                    const R = 6371; 
                    const dLat = (lawyerLocation.lat - liveCoords.lat) * Math.PI / 180;
                    const dLon = (lawyerLocation.lng - liveCoords.lng) * Math.PI / 180;
                    const a = 
                        Math.sin(dLat/2) * Math.sin(dLat/2) +
                        Math.cos(liveCoords.lat * Math.PI / 180) * Math.cos(lawyerLocation.lat * Math.PI / 180) * 
                        Math.sin(dLon/2) * Math.sin(dLon/2);
                    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
                    const distance = R * c;

                    if (distance <= 10) {
                        notificationPromises.push(
                            addDoc(collection(db, 'notifications'), {
                                type: "new_consultation",
                                targetUserId: userDoc.id,   // 🎯 لتأكيد توجيه الإشعار للمحامي بدقة وتطابقه مع الـ Layout
                                senderId: user.uid,         // 👤 معرف العميل المرسل
                                location: {
                                    lat: liveCoords.lat,
                                    lng: liveCoords.lng
                                },
                                title: t('⚖️ طلب استشارة جديد'),
                                message: `${t('استشارة')} ${data.subject} ${t('من')} ${userData?.location || t('منطقتك')}`,                
                                requestId: docRef.id,
                                read: false,
                                pushed: false,          
                                createdAt: serverTimestamp()
                            })
                        );
                    }
                }
            });

            await Promise.all(notificationPromises);
            
            toast({
                title: t('تم نشر طلبك ✅'),
                description: t('سيظهر الآن للمحامين الأقرب إليك لتقديم عروضهم'),
              });

            router.replace('/client/dashboard'); 
        } catch (error) {
            console.error("Submission Error:", error);
            toast({ variant: 'destructive', title: 'خطأ في الإرسال', description: 'حاول مرة أخرى.' });
            submitLockRef.current = false;
            setIsSubmitting(false); 
        }
    };

    const onSubmit: SubmitHandler<ConsultationRequestFormInputs> = async (data) => {
        if (submitLockRef.current || isSubmitting || isCanceling) return;
        if (!user) return;

        if (accountStatus === 'pending') {
            toast({ variant: 'destructive', title: t('عذراً'), description: t('حسابك تحت المراجعة') });
           return;
        }

        submitLockRef.current = true;
        setIsSubmitting(true);

        ensureForegroundLocation(
            () => {
                void executeConsultationSubmit(data);
            },
            () => {
                submitLockRef.current = false;
                setIsSubmitting(false);
                toast({
                    variant: 'destructive',
                    title: t('مطلوب تفعيل الموقع الجغرافي 📍'),
                    description: t('يرجى السماح بالوصول لموقعك لنتمكن من توصيلك بالمحامين الأقرب إليك')
                });
            }
        );
    };

    const handleCancel = () => {
        if (submitLockRef.current || isSubmitting || isCanceling) return;
        setIsCanceling(true);
        router.push('/client/dashboard');
    };

    if (isLoadingPage) return (
        <div className="h-screen flex items-center justify-center bg-slate-50">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-black"></div>
        </div>
    );
    
    const isSuspended = accountStatus === 'pending';
    const isRtl = language === 'ar';
    const isMobileScreen = isIosDevice || isAndroidDevice;

    return (
        <div
            className={
                isMobileScreen
                    ? 'h-dvh w-full overflow-hidden flex items-start justify-start bg-white'
                    : 'h-screen w-screen fixed inset-0 bg-slate-50 flex items-center justify-center p-4 pt-16 overflow-hidden z-10'
            }
            style={
                isIosDevice
                    ? { paddingTop: 'calc(env(safe-area-inset-top, 0px) + 40px)' }
                    : isAndroidDevice
                        ? { paddingTop: '48px' }
                        : undefined
            }
            dir={isRtl ? 'rtl' : 'ltr'}
        >
            <Card
                className={
                    isMobileScreen
                        ? 'w-full h-full overflow-y-auto custom-scrollbar rounded-none border-none shadow-none px-4 py-2 bg-white flex flex-col'
                        : 'w-full max-w-2xl shadow-2xl border-none rounded-[3rem] overflow-hidden animate-in fade-in zoom-in duration-300 max-h-[90vh] flex flex-col'
                }
            >
                <CardHeader className={isMobileScreen ? 'bg-white pb-3 pt-1 px-0 flex-shrink-0' : 'bg-white pb-5 pt-6 flex-shrink-0'}>
                    {/* الشعار بجانب العنوان متجاوب تماماً مع الاتجاهين */}
                    <div className={`flex items-center gap-3.5 ${isRtl ? 'flex-row text-right' : 'flex-row text-left'}`}>
                        <div className="w-11 h-11 rounded-2xl overflow-hidden shadow-md bg-black border border-slate-900 p-0 flex items-center justify-center flex-shrink-0">
                            <img 
                                src="/logo.jpg" 
                                alt="LawyerLive Logo" 
                                className="w-full h-full object-contain" 
                            />
                        </div>
                        <div className="flex flex-col">
                            <CardTitle className="text-xl sm:text-2xl font-black text-slate-900 font-sans">{t('طلب استشارة ')}</CardTitle>
                            <CardDescription className="text-slate-500 font-bold font-sans text-xs mt-0.5">
                                {t('سيتم توصيلك بالمحامين في')} {userData?.location || t('منطقتك')}.
                            </CardDescription>
                        </div>
                    </div>
                </CardHeader>
    
                <CardContent className={isMobileScreen ? 'px-0 pt-1 pb-3 bg-white overflow-y-auto custom-scrollbar flex-1 flex flex-col' : 'p-6 bg-white overflow-y-auto custom-scrollbar flex-1 flex flex-col'}>
                    {isSuspended && (
                        <Alert variant="destructive" className="mb-4 border-none bg-rose-50 rounded-2xl">
                            <ShieldAlert className={`h-5 w-5 text-rose-600 ${isRtl ? 'ml-2' : 'mr-2'}`} />
                            <AlertTitle className={`font-black text-rose-800 ${isRtl ? 'text-right' : 'text-left'}`}>{t('الحساب قيد المراجعة')}</AlertTitle>
                            <AlertDescription className={`text-rose-600 font-bold ${isRtl ? 'text-right' : 'text-left'}`}>{t('يرجى الانتظار حتى تفعيل حسابك لتتمكن من إرسال الطلبات.')}</AlertDescription>
                        </Alert>
                    )}

                    <Form {...form}>
                        <form onSubmit={form.handleSubmit(onSubmit)} className="flex-1 flex flex-col justify-between gap-4">
                            <fieldset disabled={isSuspended || isSubmitting} className="space-y-4">
                                <FormField
                                    control={form.control}
                                    name="subject"
                                    render={({ field }) => (
                                        <FormItem className={isRtl ? 'text-right' : 'text-left'}>
                                            <FormControl>
                                                <Input 
                                                    placeholder={t('(الموضوع (مثلاً: جنائي، أسرة، مدني')} 
                                                    {...field} 
                                                    className={`h-12 sm:h-14 rounded-2xl border-none bg-slate-50 focus:bg-white focus:ring-2 focus:ring-indigo-500 font-bold px-5 text-slate-800 ${isRtl ? 'text-right' : 'text-left'}`} 
                                                />
                                            </FormControl>
                                            <FormMessage className={`font-bold text-xs text-rose-500 ${isRtl ? 'text-right' : 'text-left'}`} />
                                        </FormItem>
                                    )}
                                />

                                <FormField
                                    control={form.control}
                                    name="summary"
                                    render={({ field }) => (
                                        <FormItem className={isRtl ? 'text-right' : 'text-left'}>
                                            <FormControl>
                                                <Textarea
                                                    placeholder={t('اشرح الموقف')}
                                                    className={`min-h-[210px] sm:min-h-[230px] max-h-[320px] rounded-[2rem] border-none bg-slate-50 focus:bg-white focus:ring-2 focus:ring-indigo-500 font-medium p-5 placeholder:text-slate-400 placeholder:font-normal text-slate-800 overflow-y-auto custom-scrollbar ${isRtl ? 'text-right' : 'text-left'}`}
                                                    {...field}
                                                />
                                            </FormControl>
                                            <FormMessage className={`font-bold text-xs text-rose-500 ${isRtl ? 'text-right' : 'text-left'}`} />
                                        </FormItem>
                                    )}
                                />
                            </fieldset>

                            {/* ضبط اتجاه الأزرار تلقائياً بناءً على لغة النظام (عربي أو إنجليزي) */}
                            <div className={`flex items-center gap-3 pt-4 mt-auto ${isRtl ? 'flex-row-reverse' : 'flex-row'}`}>
                                <Button 
                                    type="submit" 
                                    disabled={isSubmitting || isSuspended || isCanceling} 
                                    className={`flex-1 h-12 text-sm font-black bg-slate-900 hover:bg-black text-white rounded-2xl transition-all shadow-lg shadow-slate-200 flex items-center justify-center gap-2`}
                                >
                                    {isSubmitting ? (
                                        <Loader2 className="h-5 w-5 animate-spin" />
                                    ) : (
                                        <Send className={`h-5 w-5 ${isRtl ? 'rotate-180' : ''}`} />
                                    )}
                                    <span>{t('إرسال الطلب للمحامين')}</span>
                                </Button>
                                
                                <Button 
                                    type="button" 
                                    variant="ghost" 
                                    disabled={isSubmitting || isCanceling}
                                    onClick={handleCancel} 
                                    className="h-12 px-6 text-slate-500 font-bold hover:bg-slate-100 rounded-2xl text-sm"
                                >
                                    {t('إلغاء')}
                                </Button>
                            </div>
                        </form>
                    </Form>
                </CardContent>
            </Card>
        </div>
    );
}