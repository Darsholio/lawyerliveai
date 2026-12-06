'use client';

import React, { useEffect, useState } from 'react';
import { db } from '@/lib/firebase';
import { collection, query, where, onSnapshot, doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { CheckCircle2, XCircle, Clock, Loader2, UserCheck, Mail, Phone, CreditCard } from 'lucide-react';
import { useLanguage } from '@/components/language-switcher';

interface AdminAccount {
  id: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  nationalId: string;
  countryCode?: string;
  createdAt: any;
  accountStatus?: string;
  status?: string;
}

export default function AdminAccountsReviewPage() {
  const { t, language } = useLanguage();
  const isRtl = language === 'ar';

  const [pendingAdmins, setPendingAdmins] = useState<AdminAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  useEffect(() => {
    // جلب جميع حسابات المديرين للتحقق من الحالة يدوياً لتفادي الاختلاف بين status و accountStatus
    const q = query(
      collection(db, 'users'),
      where('userType', '==', 'admin')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const docs: AdminAccount[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as AdminAccount;
        const currentStatus = data.accountStatus || data.status;
        
        // تصفية الحسابات التي حالتها pending فقط
        if (currentStatus === 'pending') {
          docs.push({ id: docSnap.id, ...data });
        }
      });

      // ترتيب الحسابات بحسب الأقدم أولاً (asc)
      docs.sort((a, b) => {
        const timeA = a.createdAt?.seconds || 0;
        const timeB = b.createdAt?.seconds || 0;
        return timeA - timeB;
      });

      setPendingAdmins(docs);
      setLoading(false);
    }, (error) => {
      console.error("Error fetching pending admins:", error);
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  // دالة تغيير حالة الحساب (تفعيل / حظر)
  const handleUpdateStatus = async (userId: string, newStatus: 'active' | 'blocked') => {
    setActionLoading(userId);
    try {
      const userRef = doc(db, 'users', userId);
      await updateDoc(userRef, {
        accountStatus: newStatus,
        status: newStatus, // تحديث الحقلين معاً لضمان الاتساق دائماً
        reviewedAt: serverTimestamp()
      });
    } catch (err) {
      console.error("Error updating account status:", err);
    } finally {
      setActionLoading(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50/50 p-4 md:p-8 space-y-8" dir={isRtl ? 'rtl' : 'ltr'}>
      
      {/* الهيدر العلوي والشعار */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-white p-6 rounded-[2rem] shadow-sm border border-slate-100">
  <div className="flex items-center gap-2.5 text-start">
    <div className="w-14 h-14 rounded-2xl overflow-hidden shadow-md bg-black border border-slate-900 p-0 flex items-center justify-center flex-shrink-0">
      <img 
        src="/logo.jpg" 
        alt="LawyerLiveAI Logo" 
        className="w-full h-full object-contain" 
      />
    </div>
    <div className="flex flex-col justify-center text-start">
      <h1 className="text-2xl font-black text-slate-900 tracking-tight leading-tight m-0 text-start">
        {t('مراجعة حسابات المديرين')}
      </h1>
      <p className="text-xs font-bold text-slate-400 mt-0.5 leading-tight text-start">
        {t('إدارة وتفعيل طلبات انضمام مديري النظام الجدد')}
      </p>
    </div>
  </div>
</div>

      {/* قائمة الطلبات */}
      {loading ? (
         <div className="h-screen flex items-center justify-center bg-slate-50">
         <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-black"></div>
       </div>
   
      ) : pendingAdmins.length === 0 ? (
        <Card className="p-12 text-center rounded-[2.5rem] border-dashed border-2 border-slate-200 bg-white space-y-3">
          <UserCheck size={48} className="mx-auto text-emerald-500" />
          <h3 className="text-lg font-medium text-slate-400">{t('لا توجد طلبات مراجعة حسابات مديرين حالياً')}</h3>
                  </Card>
      ) : (
        <div className="flex flex-col gap-4 max-w-5xl mx-auto w-full">
          {pendingAdmins.map((admin, index) => (
            <Card 
              key={admin.id} 
              className="p-6 rounded-[2.5rem] border border-slate-100 shadow-md hover:shadow-xl bg-white transition-all w-full flex flex-col md:flex-row md:items-center justify-between gap-6"
            >
              {/* القسم الأيمن: بيانات المدير كاملة */}
              <div className="space-y-3 flex-1 text-right">
                <div className="flex items-center gap-3 flex-wrap">
                  
                  <h3 className="text-xl font-black text-slate-900">{admin.fullName}</h3>
                  <span className="text-[11px] font-bold text-slate-400 flex items-center gap-1 mr-auto md:mr-0">
                    <Clock size={13} />
                    {admin.createdAt?.toDate ? admin.createdAt.toDate().toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-US') : t('جديد')}
                  </span>
                </div>
                
                {/* التفاصيل في صف أفقي مرن للشاشات الكبيرة */}
                <div className="flex flex-wrap items-center gap-4 md:gap-6 text-xs font-bold text-slate-600 pt-1">
                <a 
                    href={`mailto:${admin.email}`}
                    className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-100 hover:bg-indigo-50/50 hover:border-indigo-200 transition-colors group"
                  >
                    <Mail size={15} className="text-indigo-600 flex-shrink-0" />
                    <span className="truncate text-indigo-600 group-hover:underline" dir="ltr">{admin.email}</span>
                  </a>

                  <a 
                    href={`tel:${admin.countryCode || ''}${admin.phoneNumber}`}
                    className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-100 hover:bg-emerald-50/50 hover:border-emerald-200 transition-colors group"
                  >
                    <Phone size={15} className="text-emerald-600 flex-shrink-0" />
                    <span className="text-emerald-600 group-hover:underline" dir="ltr">{admin.countryCode || ''} {admin.phoneNumber}</span>
                  </a>

                  <div className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-100">
                    <CreditCard size={15} className="text-amber-600 flex-shrink-0" />
                    <span>{t('الرقم القومي / جواز السفر')} {admin.nationalId || t('غير محدد')}</span>
                  </div>
                </div>
              </div>

              {/* القسم الأيسر: أزرار التحكم جانبية */}
              <div className="flex items-center gap-3 w-full md:w-auto flex-shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-slate-100">
                <Button
                  onClick={() => handleUpdateStatus(admin.id, 'active')}
                  disabled={actionLoading === admin.id}
                  className="flex-1 md:flex-none px-6 py-6 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs transition-all shadow-md active:scale-95 flex items-center justify-center gap-1.5 min-w-[130px]"
                >
                  {actionLoading === admin.id ? (
                    <Loader2 className="animate-spin rounded-full h-8 w-8 border-b-2 border-black" />
                  ) : (
                    <>
                      <CheckCircle2 size={16} />
                      <span>{t('تفعيل الحساب')}</span>
                    </>
                  )}
                </Button>

                <Button
                  onClick={() => handleUpdateStatus(admin.id, 'blocked')}
                  disabled={actionLoading === admin.id}
                  className="flex-1 md:flex-none px-6 py-6 rounded-2xl bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 font-black text-xs transition-all active:scale-95 flex items-center justify-center gap-1.5 min-w-[120px]"
                >
                  {actionLoading === admin.id ? (
                    <Loader2 className="animate-spin rounded-full h-8 w-8 border-2-black" size={16} />
                  ) : (
                    <>
                      <XCircle size={16} />
                      <span>{t('رفض وحظر')}</span>
                    </>
                  )}
                </Button>
              </div>

            </Card>
          ))}
        </div>
      )}

    </div>
  );
}