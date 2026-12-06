'use client';

import React, { useState, useEffect } from 'react';
import { db, auth } from '@/lib/firebase';
import { doc, getDoc } from 'firebase/firestore';
import { useParams, useRouter } from 'next/navigation';
import { 
  Loader2, User, MapPin, 
  FileText 
} from 'lucide-react';
import { useToast } from '@/app/hooks/use-toast';
import { useLanguage } from '@/components/language-switcher';


export default function LawyerTaskDetailsPage() {
  const params = useParams();
  const id = params?.id as string;
  const { t, language } = useLanguage();

  const [task, setTask] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  
  const router = useRouter();
  const { toast } = useToast();

  useEffect(() => {
    const fetchTask = async () => {
      if (!id) return;
      
      try {
        setLoading(true);
        const docRef = doc(db, 'consultation_requests', id);
        const docSnap = await getDoc(docRef);
        
        if (docSnap.exists()) {
          const data = docSnap.data();
          setTask({ 
            id: docSnap.id, 
            ...data,
            displayDescription: data.summary || data.description || "لا يوجد تفاصيل إضافية متوفرة"
          });
        } else {
          toast({
            variant: "destructive",
            title: t("تنبيه"),
            description: t("هذا الطلب لم يعد متاحاً"),
          });
          router.push('/lawyer/tasks');
        }
      } catch (error) {
        console.error("Firebase Error:", error);
        toast({
          variant: "destructive",
          title: t("خطأ"),
          description: t("تأكد من اتصالك وصلاحيات الوصول"),
        });
      } finally {
        setLoading(false);
      }
    };

    fetchTask();
  }, [id, router, toast]);

  if (loading) {
    return (
      <div className="h-screen flex flex-col items-center justify-center bg-slate-50 gap-4">
        <Loader2 className="animate-spin rounded-full h-8 w-8 border-b-2 border-black" />
           </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8fafc] pt-0 sm:pt-2 px-3 sm:px-6 pb-12" dir="rtl">
      <div className="max-w-2xl mx-auto space-y-4 sm:space-y-6">
    
        {/* Header */}
        <div className="flex items-center justify-between bg-white p-4 sm:p-6 rounded-[2rem] sm:rounded-[2.5rem] shadow-sm border border-slate-100">
          <div className="text-center px-2 truncate">
          <h1 className="text-base sm:text-lg font-black text-slate-800">{t("التفاصيل")}</h1>
                      <p className="text-[9px] sm:text-[10px] text-slate-400 font-black tracking-widest uppercase">ID: {id?.slice(0,8)}</p>
          </div>
          <div className="w-10 h-10 sm:w-12 sm:h-12 bg-slate-900 rounded-2xl flex items-center justify-center overflow-hidden p-1 shadow-sm border border-slate-100 shrink-0">
            <img src="/logo.png" alt="LawyerLive Logo" className="w-full h-full object-contain rounded-xl" />
          </div>
        </div>

        {/* معلومات سريعة */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
  <div className="bg-white p-4 sm:p-5 rounded-[1.8rem] sm:rounded-[2rem] border border-slate-100 shadow-sm flex items-center gap-3 sm:gap-4">
     <div className="w-9 h-9 sm:w-10 sm:h-10 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center shrink-0"><User size={18}/></div>
     <div className="truncate">
       <p className="text-[9px] sm:text-[10px] text-slate-400 font-black">{t("عميل")}</p>
       <p className="font-black text-slate-800 text-xs sm:text-sm truncate">{task?.clientName || t('عميل')}</p>
     </div>
  </div>
  <div className="bg-white p-4 sm:p-5 rounded-[1.8rem] sm:rounded-[2rem] border border-slate-100 shadow-sm flex items-center gap-3 sm:gap-4">
     <div className="w-9 h-9 sm:w-10 sm:h-10 bg-rose-50 text-rose-600 rounded-xl flex items-center justify-center shrink-0"><MapPin size={18}/></div>
     <div className="truncate">
       <p className="text-[9px] sm:text-[10px] text-slate-400 font-black">{t("الموقع")}</p>
       <p className="font-black text-slate-800 text-xs sm:text-sm truncate">{task?.city || t('القاهرة')}</p>
     </div>
  </div>
</div>

{/* تفاصيل الموضوع */}
<div className="bg-white p-5 sm:p-8 rounded-[2.2rem] sm:rounded-[3rem] border border-slate-100 shadow-sm space-y-4 sm:space-y-6 relative overflow-hidden">
  <div className="flex items-center gap-2 mb-1 relative z-10">
    <h3 className="font-black text-blue-600 uppercase text-[11px] sm:text-xs tracking-widest">{t("الموضوع")}</h3>
  </div>
  <h2 className="text-base sm:text-xl font-black text-slate-900 leading-relaxed relative z-10">{task?.subject}</h2>
  <div className="bg-slate-50 p-4 sm:p-6 rounded-[1.8rem] sm:rounded-[2rem] border-2 border-dashed border-slate-200 relative z-10">
    <p className="text-slate-600 leading-loose font-bold text-xs sm:text-sm italic">
      "{task?.displayDescription}"
    </p>
  </div>
  <div className="absolute -bottom-4 -left-4 opacity-5 text-slate-900 pointer-events-none">
    <FileText size={100} />
  </div>
</div>
      </div>
    </div>
  );
}