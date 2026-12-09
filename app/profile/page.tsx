'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { auth, db } from '@/lib/firebase';
import { doc, getDoc, collection, query, where, getDocs, updateDoc } from 'firebase/firestore';
import { getStorage, ref, uploadString, getDownloadURL } from 'firebase/storage';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Loader2, Star, Mail, Phone, ImageIcon, CheckCircle2, ShieldCheck, User as UserIcon, Clock, KeyRound } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useRouter } from 'next/navigation';
import { useToast } from '@/app/hooks/use-toast';
import { Separator } from '@/components/ui/separator';
import { useLanguage } from '@/components/language-switcher';

type UserProfile = {
    id: string;
    firstName?: string;
    lastName?: string;
    email?: string;
    userType?: 'lawyer' | 'client' | 'super_admin';
    phoneNumber?: string;
    photoURL?: string;
    pendingPhotoURL?: string;
    photoStatus?: 'pending' | 'approved' | 'rejected';
    barId?: string;
    specialization?: string;
};

const ProfilePage = () => {
    const router = useRouter();
    const { toast } = useToast();
    const { t, language } = useLanguage();
    const isRtl = language === 'ar';

    const [user, setUser] = useState<FirebaseUser | null>(() => auth.currentUser);
    const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
    const [ratings, setRatings] = useState({ lawyerAvg: 0, clientAvg: 0 });
    const [isLoading, setIsLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [dialogOpen, setDialogOpen] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        const prevHtmlOverflow = document.documentElement.style.overflow;
        const prevBodyOverflow = document.body.style.overflow;
        const prevHtmlHeight = document.documentElement.style.height;
        const prevBodyHeight = document.body.style.height;

        document.documentElement.style.overflow = 'hidden';
        document.body.style.overflow = 'hidden';
        document.documentElement.style.height = '100dvh';
        document.body.style.height = '100dvh';

        return () => {
            document.documentElement.style.overflow = prevHtmlOverflow;
            document.body.style.overflow = prevBodyOverflow;
            document.documentElement.style.height = prevHtmlHeight;
            document.body.style.height = prevBodyHeight;
        };
    }, []);

    useEffect(() => {
        const unsubscribe = onAuthStateChanged(auth, (u) => {
            if (!u) {
                setUser(null);
                router.replace('/login');
            } else {
                setUser((prev) => (prev?.uid === u.uid ? prev : u));
            }
        });
        return () => unsubscribe();
    }, [router]);

    const fetchProfileData = useCallback(async (currentUser: FirebaseUser, hasExistingData: boolean) => {
        if (!hasExistingData) {
            setIsLoading(true);
        } else {
            setIsRefreshing(true);
        }

        try {
            const userDocSnap = await getDoc(doc(db, 'users', currentUser.uid));
            if (userDocSnap.exists()) {
                const userData = { id: userDocSnap.id, ...userDocSnap.data() } as UserProfile;
                setUserProfile(userData);

                // جلب التقييمات من كولكشن ratings إذا كان المستخدم محامياً
                if (userData.userType === 'lawyer') {
                    // 1. تزكيات الزملاء (حسب colleagueId)
                    const colleagueQuery = query(collection(db, 'ratings'), where('colleagueId', '==', currentUser.uid));
                    const colleagueSnap = await getDocs(colleagueQuery);
                    let lTotal = 0, lCount = 0;
                    colleagueSnap.forEach(d => {
                        lTotal += (d.data().rating || 0);
                        lCount++;
                    });

                    // 2. تقييم الموكلين (حسب lawyerId)
                    const clientQuery = query(collection(db, 'ratings'), where('lawyerId', '==', currentUser.uid));
                    const clientSnap = await getDocs(clientQuery);
                    let cTotal = 0, cCount = 0;
                    clientSnap.forEach(d => {
                        cTotal += (d.data().rating || 0);
                        cCount++;
                    });

                    setRatings({
                        lawyerAvg: lCount ? lTotal / lCount : 0,
                        clientAvg: cCount ? cTotal / cCount : 0
                    });
                }
            }
        } catch (e) {
            console.error("Error fetching data:", e);
        } finally {
            setIsLoading(false);
            setIsRefreshing(false);
        }
    }, []);

    useEffect(() => {
        if (!user) return;
        fetchProfileData(user, Boolean(userProfile));
    }, [user?.uid, fetchProfileData]);

    // رفع الصورة الجديدة مع المراجعة
    const handleSaveImage = async (dataUrl: string) => {
        if (!user || userProfile?.userType !== 'lawyer') {
            toast({ variant: "destructive", title: t("غير مسموح ⚠️"), description: t("تحديث الصورة مخصص للمحامين فقط.") });
            return;
        }
        try {
            const storageRef = ref(getStorage(), `pending-profile-pictures/${user.uid}`);
            await uploadString(storageRef, dataUrl, 'data_url');
            const url = await getDownloadURL(storageRef);

            await updateDoc(doc(db, 'users', user.uid), {
                pendingPhotoURL: url,
                photoStatus: 'pending',
                updatedAt: new Date().toISOString()
            });

            setUserProfile(prev => prev ? { ...prev, pendingPhotoURL: url, photoStatus: 'pending' } : null);
            setDialogOpen(false);
            toast({ title: t("تم إرسال الصورة للمراجعة! ✅"), description: t("سيتم تحديث صورتك الشخصية بعد اعتمادها من إدارة المنصة.") });
        } catch (e) {
            toast({ variant: "destructive", title: t("خطأ في الرفع ⚠️") });
        }
    };

    const StarRating = ({ avg }: { avg: number }) => (
        <div className="flex items-center gap-0.5 sm:gap-1">
            {[1, 2, 3, 4, 5].map((s) => (
                <Star key={s} className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${s <= Math.round(avg) ? 'text-yellow-400 fill-yellow-400' : 'text-gray-200'}`} />
            ))}
        </div>
    );

    if (isLoading && !userProfile) return (
        <div className="fixed inset-0 sm:static sm:h-dvh w-full overflow-hidden flex items-center justify-center bg-white">
            <Loader2 className="animate-spin text-blue-600" size={32} />
        </div>
    );

    return (
        <div
            className="fixed inset-0 sm:static sm:h-dvh w-full overflow-hidden flex flex-col bg-white sm:bg-slate-50 px-0 sm:px-6 pt-[calc(env(safe-area-inset-top,0px)+56px)] sm:pt-20 pb-[env(safe-area-inset-bottom,0px)] sm:pb-6 box-border"
            dir={isRtl ? 'rtl' : 'ltr'}
        >
            <div className="w-full h-full sm:h-auto sm:container sm:mx-auto sm:max-w-2xl flex flex-col overflow-hidden">
                <Card className="w-full h-full sm:h-auto rounded-none sm:rounded-[2.5rem] border-0 shadow-none sm:shadow-xl overflow-hidden bg-white flex flex-col justify-between sm:justify-start">
                    <CardHeader className="bg-white sm:bg-slate-50 px-4 pt-3 pb-2 sm:pb-6 sm:pt-6 relative shrink-0">
                        {isRefreshing && (
                            <div className={`absolute top-2 ${isRtl ? 'left-4' : 'right-4'} text-blue-600`}>
                                <Loader2 className="animate-spin w-4 h-4" />
                            </div>
                        )}
                        <div className="flex flex-col items-center">
                            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                                {userProfile?.userType === 'lawyer' ? (
                                    <DialogTrigger asChild>
                                        <div className="relative w-20 h-20 sm:w-24 sm:h-24 cursor-pointer group">
                                            <Avatar className="w-20 h-20 sm:w-24 sm:h-24 border-2 sm:border-4 border-slate-100 sm:border-white shadow-sm sm:shadow-md">
                                                <AvatarImage src={userProfile?.photoURL || undefined} />
                                                <AvatarFallback><UserIcon className="w-8 h-8 text-slate-300" /></AvatarFallback>
                                            </Avatar>
                                            <div className="absolute inset-0 bg-black/40 rounded-full opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[11px] font-bold">
                                                {t('تغيير الصورة')}
                                            </div>
                                        </div>
                                    </DialogTrigger>
                                ) : (
                                    <Avatar className="w-20 h-20 sm:w-24 sm:h-24 border-2 sm:border-4 border-slate-100 sm:border-white shadow-sm sm:shadow-md">
                                        <AvatarImage src={userProfile?.photoURL || undefined} />
                                        <AvatarFallback><UserIcon className="w-8 h-8 text-slate-300" /></AvatarFallback>
                                    </Avatar>
                                )}

                                {userProfile?.userType === 'lawyer' && (
                                    <DialogContent className="sm:max-w-sm rounded-[2rem] text-center p-6" dir={isRtl ? 'rtl' : 'ltr'}>
                                        <div className="space-y-1.5 text-center">
                                            <DialogTitle className="text-lg font-bold">
                                                {t('الصورة الشخصية')}
                                            </DialogTitle>
                                            <p className="text-xs text-slate-500">
                                                {t('سيتم مراجعة الصورة قبل نشرها')}
                                            </p>
                                        </div>

                                        <div className="flex flex-col items-center justify-center pt-4">
                                            <Button
                                                variant="outline"
                                                className="w-full h-14 font-bold flex items-center justify-center gap-2 rounded-xl bg-blue-50 text-blue-600 hover:bg-blue-100 hover:text-blue-700 border-blue-200 text-base"
                                                onClick={() => fileInputRef.current?.click()}
                                            >
                                                <ImageIcon className="w-5 h-5 text-blue-600" />
                                                <span>{t('اختيار من الجهاز')}</span>
                                            </Button>

                                            <input
                                                type="file"
                                                ref={fileInputRef}
                                                accept="image/*"
                                                className="hidden"
                                                onChange={(e) => {
                                                    const f = e.target.files?.[0];
                                                    if (f) {
                                                        const r = new FileReader();
                                                        r.onload = (ev) => handleSaveImage(ev.target?.result as string);
                                                        r.readAsDataURL(f);
                                                    }
                                                }}
                                            />
                                        </div>
                                    </DialogContent>
                                )}
                            </Dialog>

                            <CardTitle className="text-lg sm:text-2xl font-black mt-2">{userProfile?.firstName} {userProfile?.lastName}</CardTitle>

                            {/* تنبيه لو الصورة قيد المراجعة */}
                            {userProfile?.photoStatus === 'pending' && (
                                <div className="mt-1 px-2.5 py-0.5 bg-amber-50 border border-amber-200 text-amber-700 rounded-full text-[10px] sm:text-xs font-bold flex items-center gap-1">
                                    <Clock size={12} />
                                    <span>{t('صورتك قيد المراجعة من الأدمن')}</span>
                                </div>
                            )}
                        </div>
                    </CardHeader>

                    <CardContent className="px-5 py-3 sm:p-6 space-y-3 sm:space-y-4 flex-1 sm:flex-initial flex flex-col justify-evenly sm:block overflow-hidden">
                        <div className="space-y-2 sm:space-y-2.5">
                            <div className="flex items-center text-xs sm:text-sm py-0.5 truncate">
                                <Mail className={`w-4 h-4 text-slate-400 shrink-0 ${isRtl ? 'ml-2.5' : 'mr-2.5'}`} />
                                <span className={`font-bold text-blue-600 shrink-0 ${isRtl ? 'ml-2' : 'mr-2'}`}>{t('البريد')}</span>
                                <span className="truncate">{userProfile?.email}</span>
                            </div>
                            <div className="flex items-center text-xs sm:text-sm py-0.5 truncate">
                                <Phone className={`w-4 h-4 text-slate-400 shrink-0 ${isRtl ? 'ml-2.5' : 'mr-2.5'}`} />
                                <span className={`font-bold text-blue-600 shrink-0 ${isRtl ? 'ml-2' : 'mr-2'}`}>{t('الهاتف')}</span>
                                <span dir="ltr" className="truncate">{userProfile?.phoneNumber}</span>
                            </div>

                            {userProfile?.userType === 'lawyer' && (
                                <>
                                    <div className="flex items-center text-xs sm:text-sm py-0.5 truncate">
                                        <ShieldCheck className={`w-4 h-4 text-slate-400 shrink-0 ${isRtl ? 'ml-2.5' : 'mr-2.5'}`} />
                                        <span className={`font-bold text-blue-600 shrink-0 ${isRtl ? 'ml-2' : 'mr-2'}`}>{t('التخصص')}</span>
                                        <span className="truncate">{userProfile?.specialization || t('غير محدد')}</span>
                                    </div>
                                    <div className="flex items-center text-xs sm:text-sm py-0.5 truncate">
                                        <CheckCircle2 className={`w-4 h-4 text-slate-400 shrink-0 ${isRtl ? 'ml-2.5' : 'mr-2.5'}`} />
                                        <span className={`font-bold text-blue-600 shrink-0 ${isRtl ? 'ml-2' : 'mr-2'}`}>{t('رقم القيد')}</span>
                                        <span className="truncate">{userProfile?.barId || t('غير محدد')}</span>
                                    </div>
                                </>
                            )}
                        </div>

                        {/* زرار تغيير كلمة السر في المنتصف تحت رقم القيد وفوق التقييم */}
                        <div className="flex justify-center">
                            <Button
                                type="button"
                                onClick={() => router.push('/change-password')}
                                className="px-6 py-2.5 h-auto rounded-2xl bg-[#0f172a] hover:bg-black text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.98]"
                            >
                                <KeyRound className="w-3.5 h-3.5" />
                                <span>{t('تغيير كلمة السر')}</span>
                            </Button>
                        </div>

                        <Separator />

                        {/* قسم التقييمات يظهر فقط للمحامين */}
                        {userProfile?.userType === 'lawyer' && (
                            <div className="space-y-2">
                                <h3 className="text-[11px] sm:text-xs font-black text-slate-400 uppercase tracking-[0.2em] text-center">{t('التقييم')}</h3>

                                <div className="p-2.5 sm:p-3.5 bg-indigo-50/50 rounded-[1.25rem] border border-indigo-100/50">
                                    <div className="flex items-center justify-between">
                                        <span className="font-bold text-xs sm:text-sm text-slate-600">{t('الزملاء')}</span>
                                        <div className="flex items-center gap-1.5">
                                            <StarRating avg={ratings.lawyerAvg} />
                                            <span className="text-indigo-600 font-bold text-xs sm:text-sm">{ratings.lawyerAvg.toFixed(1)}</span>
                                        </div>
                                    </div>
                                </div>

                                <div className="p-2.5 sm:p-3.5 bg-emerald-50/50 rounded-[1.25rem] border border-emerald-100/50">
                                    <div className="flex items-center justify-between">
                                        <span className="font-bold text-xs sm:text-sm text-slate-600">{t('الموكلين')}</span>
                                        <div className="flex items-center gap-1.5">
                                            <StarRating avg={ratings.clientAvg} />
                                            <span className="text-emerald-600 font-bold text-xs sm:text-sm">{ratings.clientAvg.toFixed(1)}</span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}
                    </CardContent>
                </Card>
            </div>
        </div>
    );
};

export default ProfilePage;