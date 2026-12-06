'use client';

import { useState, useEffect, useRef } from 'react';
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

    const [user, setUser] = useState<FirebaseUser | null>(null);
    const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
    const [ratings, setRatings] = useState({ lawyerAvg: 0, clientAvg: 0 });
    const [isLoading, setIsLoading] = useState(true);
    const [dialogOpen, setDialogOpen] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        const unsubscribe = onAuthStateChanged(auth, (u) => {
            if (!u) router.push('/login');
            else setUser(u);
        });
        return () => unsubscribe();
    }, [router]);

    const fetchProfileData = async () => {
        if (!user) return;
        setIsLoading(true);
        try {
            const userDocSnap = await getDoc(doc(db, 'users', user.uid));
            if (userDocSnap.exists()) {
                const userData = { id: userDocSnap.id, ...userDocSnap.data() } as UserProfile;
                setUserProfile(userData);

                // جلب التقييمات من كولكشن ratings إذا كان المستخدم محامياً
                if (userData.userType === 'lawyer') {
                    // 1. تزكيات الزملاء (حسب colleagueId)
                    const colleagueQuery = query(collection(db, 'ratings'), where('colleagueId', '==', user.uid));
                    const colleagueSnap = await getDocs(colleagueQuery);
                    let lTotal = 0, lCount = 0;
                    colleagueSnap.forEach(d => {
                        lTotal += (d.data().rating || 0);
                        lCount++;
                    });

                    // 2. تقييم الموكلين (حسب lawyerId)
                    const clientQuery = query(collection(db, 'ratings'), where('lawyerId', '==', user.uid));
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
        }
    };

    useEffect(() => { fetchProfileData(); }, [user]);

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
        <div className="flex items-center gap-1">
            {[1, 2, 3, 4, 5].map((s) => (
                <Star key={s} className={`w-4 h-4 ${s <= Math.round(avg) ? 'text-yellow-400 fill-yellow-400' : 'text-gray-200'}`} />
            ))}
        </div>
    );

    if (isLoading) return (
        <div className="h-screen flex items-center justify-center bg-slate-50">
            <Loader2 className="animate-spin text-blue-600" size={32} />
        </div>
    );

    return (
        <div className="container mx-auto p-4 pt-24 max-w-2xl" dir={isRtl ? 'rtl' : 'ltr'}>
            <Card className="rounded-[2.5rem] border-none shadow-xl overflow-hidden bg-white">
                <CardHeader className="bg-slate-50 pb-10 pt-10 relative">
                    <div className="flex flex-col items-center">
                        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                            {userProfile?.userType === 'lawyer' ? (
                                <DialogTrigger asChild>
                                    <div className="relative w-28 h-28 cursor-pointer group">
                                        <Avatar className="w-28 h-28 border-4 border-white shadow-lg">
                                            <AvatarImage src={userProfile?.photoURL || undefined} />
                                            <AvatarFallback><UserIcon className="w-10 h-10 text-slate-300" /></AvatarFallback>
                                        </Avatar>
                                        <div className="absolute inset-0 bg-black/40 rounded-full opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-bold">
                                            {t('تغيير الصورة')}
                                        </div>
                                    </div>
                                </DialogTrigger>
                            ) : (
                                <Avatar className="w-28 h-28 border-4 border-white shadow-lg">
                                    <AvatarImage src={userProfile?.photoURL || undefined} />
                                    <AvatarFallback><UserIcon className="w-10 h-10 text-slate-300" /></AvatarFallback>
                                </Avatar>
                            )}

                            {userProfile?.userType === 'lawyer' && (
                               <DialogContent className="sm:max-w-sm rounded-[2rem] text-center p-6" dir={isRtl ? 'rtl' : 'ltr'}>
                               <div className="space-y-1.5 text-center">
                                 <h2 className="text-lg font-bold">
                                   {t('الصورة الشخصية')}
                                 </h2>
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
                                     if(f) { 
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

                        <CardTitle className="text-2xl font-black mt-4">{userProfile?.firstName} {userProfile?.lastName}</CardTitle>
                        
                        {/* تنبيه لو الصورة قيد المراجعة */}
                        {userProfile?.photoStatus === 'pending' && (
                            <div className="mt-2 px-3 py-1 bg-amber-50 border border-amber-200 text-amber-700 rounded-full text-xs font-bold flex items-center gap-1.5">
                                <Clock size={14} />
                                <span>{t('صورتك قيد المراجعة من الأدمن')}</span>
                            </div>
                        )}
                    </div>
                </CardHeader>

                <CardContent className="p-8 space-y-6">
                    <div className="space-y-3">
                        <div className="flex items-center text-sm py-1">
                            <Mail className={`w-4 h-4 text-slate-400 ${isRtl ? 'ml-3' : 'mr-3'}`} /> 
                            <span className={`font-bold text-blue-600 ${isRtl ? 'ml-2' : 'mr-2'}`}>{t('البريد')}</span> 
                            {userProfile?.email}
                        </div>
                        <div className="flex items-center text-sm py-1">
                            <Phone className={`w-4 h-4 text-slate-400 ${isRtl ? 'ml-3' : 'mr-3'}`} /> 
                            <span className={`font-bold text-blue-600 ${isRtl ? 'ml-2' : 'mr-2'}`}>{t('الهاتف')}</span> 
                            {userProfile?.phoneNumber}
                        </div>
                        
                        {userProfile?.userType === 'lawyer' && (
                            <>
                                <div className="flex items-center text-sm py-1">
                                    <ShieldCheck className={`w-4 h-4 text-slate-400 ${isRtl ? 'ml-3' : 'mr-3'}`} /> 
                                    <span className={`font-bold text-blue-600 ${isRtl ? 'ml-2' : 'mr-2'}`}>{t('التخصص')}</span> 
                                    {userProfile?.specialization || t('غير محدد')}
                                </div>
                                <div className="flex items-center text-sm py-1">
                                    <CheckCircle2 className={`w-4 h-4 text-slate-400 ${isRtl ? 'ml-3' : 'mr-3'}`} /> 
                                    <span className={`font-bold text-blue-600 ${isRtl ? 'ml-2' : 'mr-2'}`}>{t('رقم القيد')}</span> 
                                    {userProfile?.barId || t('غير محدد')}
                                </div>
                            </>
                        )}
                    </div>

                    {/* زرار تغيير كلمة السر في المنتصف تحت رقم القيد وفوق التقييم */}
                    <div className="flex justify-center pt-1">
                        <Button
                            type="button"
                            onClick={() => router.push('/change-password')}
                            className="px-6 py-3 rounded-2xl bg-[#0f172a] hover:bg-black text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.98]"
                        >
                            <KeyRound className="w-4 h-4" />
                            <span>{t('تغيير كلمة السر')}</span>
                        </Button>
                    </div>
                    
                    <Separator />
                    
                    {/* قسم التقييمات يظهر فقط للمحامين */}
                    {userProfile?.userType === 'lawyer' && (
                        <div className="space-y-4">
<h3 className="text-sm font-black text-slate-400 uppercase tracking-[0.2em] text-center">{t('التقييم')}</h3>                            
                            <div className="p-4 bg-indigo-50/50 rounded-[1.5rem] border border-indigo-100/50">
                                 <div className="flex items-center justify-between">
                                    <span className="font-bold text-slate-600">{t('الزملاء')}</span>
                                    <div className="flex items-center gap-2">
                                        <StarRating avg={ratings.lawyerAvg} />
                                        <span className="text-indigo-600 font-bold">{ratings.lawyerAvg.toFixed(1)}</span>
                                    </div>
                                 </div>
                            </div>

                            <div className="p-4 bg-emerald-50/50 rounded-[1.5rem] border border-emerald-100/50">
                                 <div className="flex items-center justify-between">
                                    <span className="font-bold text-slate-600">{t('الموكلين')}</span>
                                    <div className="flex items-center gap-2">
                                        <StarRating avg={ratings.clientAvg} />
                                        <span className="text-emerald-600 font-bold">{ratings.clientAvg.toFixed(1)}</span>
                                    </div>
                                 </div>
                            </div>
                        </div>
                    )}
                </CardContent>
            </Card>
        </div>
    );
};

export default ProfilePage;
