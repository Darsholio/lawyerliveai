'use client';

import { useState, useEffect } from 'react';
import { db } from '@/lib/firebase';
import { collection, query, where, getDocs, doc, updateDoc, deleteField } from 'firebase/firestore';
import { Card, CardContent } from '@/components/ui/card';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Loader2, Check, X, Clock, User as UserIcon } from 'lucide-react';
import { useToast } from '@/app/hooks/use-toast';
import { useLanguage } from '@/components/language-switcher';

type PendingLawyer = {
    id: string;
    firstName?: string;
    lastName?: string;
    email?: string;
    photoURL?: string;
    pendingPhotoURL?: string;
    barId?: string;
    phoneNumber?: string;
    nationalId?: string;
  };

export default function PendingPhotosPage() {
  const { toast } = useToast();
  const [lawyers, setLawyers] = useState<PendingLawyer[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const { t, language } = useLanguage();
  const isRtl = language === 'ar';

  // 1. جلب المحامين الذين لديهم صور قيد المراجعة
  const fetchPendingPhotos = async () => {
    setIsLoading(true);
    try {
      const q = query(
        collection(db, 'users'),
        where('userType', '==', 'lawyer'),
        where('photoStatus', '==', 'pending')
      );
      const snapshot = await getDocs(q);
      const list: PendingLawyer[] = [];
      snapshot.forEach((docSnap) => {
        list.push({ id: docSnap.id, ...docSnap.data() } as PendingLawyer);
      });
      setLawyers(list);
    } catch (error) {
      console.error('Error fetching pending photos:', error);
      toast({ variant: 'destructive', title: t('خطأ في جلب البيانات ⚠️') });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchPendingPhotos();
  }, []);

  // 2. زر اعتماد الصورة (Approve)
  const handleApprove = async (lawyer: PendingLawyer) => {
    if (!lawyer.pendingPhotoURL) return;
    setActionLoadingId(lawyer.id);
    try {
      await updateDoc(doc(db, 'users', lawyer.id), {
        photoURL: lawyer.pendingPhotoURL,   // نقل الصورة المعلقة لتصبح الصورة الرئيسية
        pendingPhotoURL: deleteField(),    // حذف حقل الصورة المعلقة
        photoStatus: 'approved',           // تحديث الحالة كمقبول
        updatedAt: new Date().toISOString()
      });

      // تحديث القائمة المحلية فوراً
      setLawyers((prev) => prev.filter((item) => item.id !== lawyer.id));
      toast({ title: t('تم اعتماد الصورة بنجاح ✅') });
    } catch (error) {
      console.error('Error approving photo:', error);
      toast({ variant: 'destructive', title: t('حدث خطأ أثناء اعتماد الصورة ⚠️') });
    } finally {
      setActionLoadingId(null);
    }
  };

  // 3. زر رفض الصورة (Reject)
  const handleReject = async (lawyerId: string) => {
    setActionLoadingId(lawyerId);
    try {
      await updateDoc(doc(db, 'users', lawyerId), {
        pendingPhotoURL: deleteField(),    // حذف حقل الصورة المعلقة
        photoStatus: 'rejected',           // تحديث الحالة كمرفوض
        updatedAt: new Date().toISOString()
      });

      // تحديث القائمة المحلية فوراً
      setLawyers((prev) => prev.filter((item) => item.id !== lawyerId));
      toast({ title: t('تم رفض الصورة ❌') });
    } catch (error) {
      console.error('Error rejecting photo:', error);
      toast({ variant: 'destructive', title: t('حدث خطأ أثناء رفض الصورة ⚠️') });
    } finally {
      setActionLoadingId(null);
    }
  };

  if (isLoading) {
    return (
        <div className="h-screen flex items-center justify-center bg-slate-50">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-black"></div>
      </div>
  
    );
  }

  return (
<div className="container mx-auto px-3.5 py-2 sm:p-6 max-w-4xl pt-3 sm:pt-6" dir={isRtl ? 'rtl' : 'ltr'}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5 sm:mb-8">
        <div className="flex items-center gap-3">
          {/* شعار المنصة */}
          <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-2xl overflow-hidden shadow-md bg-black border border-slate-900 p-0 flex items-center justify-center flex-shrink-0">
            <img 
              src="/logo.jpg" 
              alt="LawyerLiveAI Logo" 
              className="w-full h-full object-contain" 
            />
          </div>

          {/* العنوان والوصف */}
          <div className="min-w-0">
            <h1 className="text-lg sm:text-2xl font-black text-slate-800 text-start leading-snug">{t('مراجعة صور المحامين')}</h1>
            <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5 leading-relaxed">
              {t('طلبات تحديث الصور التي تنتظر موافقة الأدمن قبل نشرها')}
            </p>
          </div>
        </div>

        <div className="px-3 py-1.5 sm:px-4 sm:py-2 bg-amber-50 border border-amber-200 text-amber-800 rounded-2xl text-[11px] sm:text-xs font-bold flex items-center gap-1.5 self-start sm:self-auto shrink-0">
          <Clock size={14} className="sm:w-4 sm:h-4" />
          <span>{t('طلبات الصور المعلقة')}: {lawyers.length}</span>
        </div>
      </div>

      {lawyers.length === 0 ? (
        <Card className="rounded-2xl sm:rounded-[2rem] p-7 sm:p-12 text-center border-dashed">
          <p className="text-xs sm:text-sm text-slate-500 font-bold">{t('لا توجد صور معلقة للمراجعة حالياً')}</p>
        </Card>
      ) : (
        <div className="grid gap-4 sm:gap-6">
          {lawyers.map((lawyer) => {
            const isProcessing = actionLoadingId === lawyer.id;

            return (
              <Card key={lawyer.id} className="rounded-2xl sm:rounded-[2rem] border-none shadow-md overflow-hidden bg-white">
                <CardContent className="p-4 sm:p-6">
                  <div className="flex flex-col md:flex-row items-center justify-between gap-4 sm:gap-6">
                    {/* بيانات المحامي */}
                    <div className="flex items-center gap-3 w-full md:w-auto">
                      <div className="min-w-0">
                        <h2 className="text-sm sm:text-lg font-black text-slate-800 text-start truncate">
                          {lawyer.firstName} {lawyer.lastName}
                        </h2>
                        <p className="text-[11px] sm:text-xs text-slate-500 text-start mt-0.5 truncate">{lawyer.email}</p>
                        
                        <div className="flex flex-col gap-1 sm:gap-1.5 mt-2 sm:mt-3 items-start" dir={isRtl ? 'rtl' : 'ltr'}>
                          {/* رقم القيد */}
                          {lawyer.barId && (
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 sm:px-3 sm:py-1 bg-slate-100 text-slate-700 rounded-xl text-[11px] sm:text-xs font-bold w-fit">
                              <span className="text-slate-400">{t('رقم القيد')}:</span>
                              <span dir="ltr">{lawyer.barId}</span>
                            </div>
                          )}
                          
                          {/* الرقم القومي */}
                          {lawyer.nationalId && (
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 sm:px-3 sm:py-1 bg-purple-50 text-purple-700 rounded-xl text-[11px] sm:text-xs font-bold w-fit">
                              <span className="text-purple-400">{t('الرقم القومي')}:</span>
                              <span dir="ltr">{lawyer.nationalId}</span>
                            </div>
                          )}

                          {/* رقم الهاتف */}
                          {lawyer.phoneNumber && (
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 sm:px-3 sm:py-1 bg-blue-50 text-blue-700 rounded-xl text-[11px] sm:text-xs font-bold w-fit">
                              <span className="text-blue-400">{t('الهاتف')}:</span>
                              <span dir="ltr">{lawyer.phoneNumber}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* المقارنة بين الصورة القديمة والجديدة */}
                    <div className="flex items-center justify-center gap-4 sm:gap-6 bg-slate-50 p-3 sm:p-4 rounded-2xl border border-slate-100 w-full md:w-auto">
                      <div className="text-center">
                        <p className="text-[10px] font-bold text-slate-400 mb-1">{t('الحالية')}</p>
                        <Avatar className="w-14 h-14 sm:w-16 sm:h-16 border-2 border-slate-200">
                          <AvatarImage src={lawyer.photoURL || undefined} />
                          <AvatarFallback><UserIcon className="w-5 h-5 sm:w-6 sm:h-6 text-slate-300" /></AvatarFallback>
                        </Avatar>
                      </div>

                      <div className="text-lg sm:text-xl font-bold text-slate-300">
                        {isRtl ? '←' : '→'}
                      </div>

                      <div className="text-center">
                        <p className="text-[10px] font-bold text-amber-600 mb-1">{t('جديدة')}</p>
                        <Avatar className="w-14 h-14 sm:w-16 sm:h-16 border-2 border-amber-400 shadow-md">
                          <AvatarImage src={lawyer.pendingPhotoURL || undefined} />
                          <AvatarFallback><UserIcon className="w-5 h-5 sm:w-6 sm:h-6 text-slate-300" /></AvatarFallback>
                        </Avatar>
                      </div>
                    </div>

                    {/* أزرار الإجراءات (قبول / رفض) */}
                    <div className="flex items-center gap-2.5 sm:gap-3 w-full md:w-auto justify-end">
                      <Button
                        disabled={isProcessing}
                        onClick={() => handleApprove(lawyer)}
                        className="flex-1 md:flex-initial bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-2xl h-10 sm:h-12 px-4 sm:px-5 text-xs sm:text-sm flex items-center justify-center gap-1.5"
                      >
                        {isProcessing ? (
                          <Loader2 className="animate-spin w-4 h-4" />
                        ) : (
                          <>
                            <Check size={16} className="sm:w-[18px] sm:h-[18px]" />
                            <span>{t('اعتماد')}</span>
                          </>
                        )}
                      </Button>

                      <Button
                        disabled={isProcessing}
                        onClick={() => handleReject(lawyer.id)}
                        variant="outline"
                        className="flex-1 md:flex-initial border-red-200 text-red-600 hover:bg-red-50 font-bold rounded-2xl h-10 sm:h-12 px-4 sm:px-5 text-xs sm:text-sm flex items-center justify-center gap-1.5"
                      >
                        {isProcessing ? (
                          <Loader2 className="animate-spin w-4 h-4" />
                        ) : (
                          <>
                            <X size={16} className="sm:w-[18px] sm:h-[18px]" />
                            <span>{t('رفض')}</span>
                          </>
                        )}
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}