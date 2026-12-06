'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { db, auth } from '@/lib/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { 
  collection, 
  query, 
  onSnapshot, 
  doc, 
  getDoc, 
  updateDoc, 
  addDoc, 
  serverTimestamp, 
  increment, 
  orderBy 
} from 'firebase/firestore';
import { Loader2, CheckCircle2, XCircle, User, ShieldAlert, Clock, ChevronDown, ChevronUp, ArrowRight, X, Search, FileText, CheckCircle, AlertTriangle } from 'lucide-react';
import { useToast } from '@/app/hooks/use-toast';
import { useLanguage } from '@/components/language-switcher';

export default function AdminPayoutsPage() {
  const router = useRouter();
  const { toast } = useToast();
  const { t, language } = useLanguage();
  const isRtl = language === 'ar';

  const [loading, setLoading] = useState(true);
  const [payouts, setPayouts] = useState<any[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeTab, setActiveTab] = useState<'all' | 'pending' | 'completed' | 'rejected'>('pending');
  const [currentAdmin, setCurrentAdmin] = useState<any>(null);

  // مودال تفاصيل المستخدم
  const [selectedUserDetails, setSelectedUserDetails] = useState<any>(null);
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [loadingUserDetails, setLoadingUserDetails] = useState(false);

  // مودال سبب الرفض
  const [rejectingRequest, setRejectingRequest] = useState<any>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [isRejectModalOpen, setIsRejectModalOpen] = useState(false);
  const [isRejectingLoading, setIsRejectingLoading] = useState(false);

  // تتبع الكاردات المفتوحة لعرض المزيد (Breakdown)
  const [expandedRequests, setExpandedRequests] = useState<Record<string, boolean>>({});

  // التحقق من صلاحيات الأدمن
  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
      if (user) {
        const userDocRef = doc(db, "users", user.uid);
        const userSnap = await getDoc(userDocRef);
        if (userSnap.exists()) {
          const data = userSnap.data();
          setCurrentAdmin({ uid: user.uid, ...data });
        }
      } else {
        router.push('/login');
      }
    });
    return () => unsubscribeAuth();
  }, [router]);

  // جلب طلبات السحب لحظياً مرتبة من الأحدث للأقدم
  useEffect(() => {
    const q = query(collection(db, "payout_requests"), orderBy("createdAt", "desc"));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
      setPayouts(list);
      setLoading(false);
    }, (error) => {
      console.error("Error fetching payout requests:", error);
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  // جلب بيانات الأدمن الطازجة والشاملة من Firestore وقت الإجراء
  const fetchFreshAdminData = async (adminUid: string) => {
    try {
      const adminDocRef = doc(db, "users", adminUid);
      const adminSnap = await getDoc(adminDocRef);
      if (adminSnap.exists()) {
        const d = adminSnap.data();
        
        // تجميع الاسم بأكثر من صيغة محتملة
        const fullName = 
          `${d.firstName || ''} ${d.lastName || ''}`.trim() || 
          d.fullName || 
          d.name || 
          d.displayName || 
          t('أدمن النظام');

        // التقاط الرقم القومي بأي مسمى مسجل في Firestore
        const nationalId = 
          d.nationalId || 
          d.nationalID || 
          d.NationalId || 
          d.idNumber || 
          d.national_id || 
          '';

        // التقاط رقم الهاتف بأي مسمى مسجل في Firestore
        const phone = 
          d.phoneNumber || 
          d.phone || 
          d.mobile || 
          d.mobileNumber || 
          d.phone_number || 
          '';

        return {
          adminId: adminUid,
          adminName: fullName,
          adminNationalId: nationalId,
          adminPhone: phone
        };
      }
    } catch (e) {
      console.error("Error fetching fresh admin details:", e);
    }

    // fallback للبيانات المخزنة في الـ state
    return {
      adminId: adminUid,
      adminName: `${currentAdmin?.firstName || ''} ${currentAdmin?.lastName || ''}`.trim() || currentAdmin?.fullName || currentAdmin?.name || t('أدمن النظام'),
      adminNationalId: currentAdmin?.nationalId || currentAdmin?.nationalID || currentAdmin?.NationalId || currentAdmin?.idNumber || '',
      adminPhone: currentAdmin?.phoneNumber || currentAdmin?.phone || currentAdmin?.mobile || ''
    };
  };

  // فتح مودال تفاصيل المستخدم
  const handleOpenUserModal = async (userId: string) => {
    if (!userId) return;
    setIsUserModalOpen(true);
    setLoadingUserDetails(true);
    try {
      const userRef = doc(db, "users", userId);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists()) {
        setSelectedUserDetails({ id: userId, ...userSnap.data() });
      } else {
        setSelectedUserDetails({ id: userId, name: t('مستخدم غير مسجل') });
      }
    } catch (err) {
      console.error("Error fetching user details:", err);
      setSelectedUserDetails(null);
    } finally {
      setLoadingUserDetails(false);
    }
  };

  // تبديل حالة عرض المزيد (Breakdown)
  const toggleExpand = (id: string) => {
    setExpandedRequests(prev => ({ ...prev, [id]: !prev[id] }));
  };

  // إجراء الموافقة على طلب السحب (إتمام التحويل)
  const handleApprove = async (request: any) => {
    if (!currentAdmin) return;

    // 🛑 حماية صارمة: منع الأدمن من مراجعة طلبه لنفسه
    if (request.userId === currentAdmin.uid) {
      toast({ variant: 'destructive', title: t('خطأ أمني'), description: t('عذراً، لا يمكنك مراجعة طلب السحب الخاص بك بنفسك!') });
      return;
    }

    try {
      toast({ title: t('جاري معالجة التحويل المالي عبر كاشير... ⏳') });

      // جلب أحدث وأدق بيانات للأدمن من Firestore
      const adminData = await fetchFreshAdminData(currentAdmin.uid);

      // استدعاء الـ Backend API الخاص ببوابة كاشير ومعالجة الطلب
      const res = await fetch('/api/kashier-payout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: request.id,
          userId: request.userId,
          amount: request.amount,
          adminId: currentAdmin.uid,
          adminData: adminData
        })
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        const errorMsg = 
          data.message || 
          data.error || 
          (typeof data.details === 'string' ? data.details : JSON.stringify(data.details)) || 
          t('فشل تنفيذ التحويل عبر بوابة كاشير');
          
        throw new Error(errorMsg);
      }

      // إرسال إشعار للمستخدم بأن طلبه تم اعتماده وتحويله
      await addDoc(collection(db, "notifications"), {
        userId: request.userId,
        title: t('✅ تم اعتماد طلب السحب'),
        message: `${t('تحويل مبلغ')} ${request.amount} $ ${t('إلى وسيلة دفعك خلال 24-72 ساعة')}`,
        type: 'payout_approved',
        isRead: false,
        link: '/payments',
        requestId: request.id,
        createdAt: serverTimestamp()
      });

      toast({ title: t('تم إتمام إجراءات التحويل بنجاح عبر كاشير 🚀💸') });
    } catch (error: any) {
      console.error("Error approving payout:", error);
      toast({ variant: 'destructive', title: t('خطأ'), description: error.message || t('حدث خطأ أثناء معالجة التحويل') });
    }
  };

  // فتح مودال الرفض عند الضغط على زر الرفض
  const handleOpenRejectModal = (request: any) => {
    if (!currentAdmin) return;

    if (request.userId === currentAdmin.uid) {
      toast({ variant: 'destructive', title: t('خطأ أمني'), description: t('عذراً، لا يمكنك مراجعة طلب ال سحب الخاص بك بنفسك') });
      return;
    }

    setRejectingRequest(request);
    setRejectionReason('');
    setIsRejectModalOpen(true);
  };
  
  // تأكيد رفض طلب السحب بعد كتابة السبب
  const handleConfirmReject = async () => {
    if (!currentAdmin || !rejectingRequest) return;
    if (!rejectionReason.trim()) {
      toast({ variant: 'destructive', title: t('تنبيه'), description: t('يرجى كتابة سبب الرفض قبل التأكيد!') });
      return;
    }

    setIsRejectingLoading(true);

    try {
      const requestRef = doc(db, "payout_requests", rejectingRequest.id);
      
      // جلب أحدث وأدق بيانات للأدمن من Firestore
      const adminData = await fetchFreshAdminData(currentAdmin.uid);

      // 1. تحديث حالة الطلب وإضافة rejectionReason وبيانات الأدمن الموثقة
      await updateDoc(requestRef, {
        status: 'rejected',
        rejectionReason: rejectionReason.trim(),
        reviewedBy: currentAdmin.uid,
        handledBy: adminData,
        reviewedAt: serverTimestamp()
      });

      // 2. رد المبلغ المجمد إلى محفظة المستخدم مرة أخرى
      const userRef = doc(db, "users", rejectingRequest.userId);
      await updateDoc(userRef, {
        walletBalance: increment(rejectingRequest.amount),
        updatedAt: serverTimestamp()
      });

      // 3. إرسال إشعار للمستخدم يتضمن سبب الرفض
      await addDoc(collection(db, "notifications"), {
        userId: rejectingRequest.userId,
        title: t('❌ تم رفض طلب السحب'),
        message: `${t('تم رفض سحبك لمبلغ')} ${rejectingRequest.amount} $. ${t('السبب:')} ${rejectionReason.trim()}`,
        type: 'payout_rejected',
        isRead: false,
        link: '/payments',
        requestId: rejectingRequest.id,
        createdAt: serverTimestamp()
      });

      toast({ title: t('تم رفض الطلب وتوثيق السبب ورد المبلغ للمحفظة ⚠️') });
      setIsRejectModalOpen(false);
      setRejectingRequest(null);
      setRejectionReason('');
    } catch (error: any) {
      console.error("Error rejecting payout:", error);
      toast({ variant: 'destructive', title: t('خطأ'), description: error.message || t('حدث خطأ أثناء الرفض') });
    } finally {
      setIsRejectingLoading(false);
    }
  };

  // تصفية الطلبات حسب الـ Tab المحدد وحسب كلمة البحث
  const filteredPayouts = payouts
    .filter(req => {
      if (activeTab === 'pending') return req.status === 'pending';
      if (activeTab === 'completed') return req.status === 'approved' || req.status === 'completed';
      if (activeTab === 'rejected') return req.status === 'rejected';
      return true; // tab 'all'
    })
    .filter(req => {
      if (!searchTerm.trim()) return true;
      const term = searchTerm.toLowerCase();
      return (
        req.userName?.toLowerCase().includes(term) ||
        req.userId?.toLowerCase().includes(term) ||
        req.id?.toLowerCase().includes(term) ||
        req.transferId?.toLowerCase().includes(term) ||
        req.rejectionReason?.toLowerCase().includes(term) ||
        req.paymentMethod?.displayNumber?.toLowerCase().includes(term) ||
        String(req.amount).includes(term)
      );
    });

  // حساب الأعداد للتصنيفات
  const pendingCount = payouts.filter(r => r.status === 'pending').length;
  const completedCount = payouts.filter(r => r.status === 'approved' || r.status === 'completed').length;
  const rejectedCount = payouts.filter(r => r.status === 'rejected').length;

  if (loading) {
    return (
      <div className="h-screen flex items-center justify-center bg-slate-50">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-black"></div>
    </div>

    );
  }

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-8 pt-24" dir={isRtl ? 'rtl' : 'ltr'}>
      <div className="max-w-4xl mx-auto space-y-6">
        
       {/* رأس الصفحة */}
<div className="bg-white p-6 rounded-[2.5rem] shadow-sm border border-slate-100 flex justify-between items-center gap-4">
  
  {/* الجزء الأيمن: اللوجو + العنوان والوصف */}
  <div className="flex items-center gap-4">
    <div className="w-14 h-14 rounded-2xl overflow-hidden shadow-md bg-black border border-slate-900 p-0 flex items-center justify-center shrink-0">
      <img 
        src="/logo.jpg" 
        alt="LawyerLiveAI Logo" 
        className="w-full h-full object-contain" 
      />
    </div>

    <div>
      <h1 className="text-xl font-black text-slate-900 text-start">{t('إدارة طلبات سحب الأرباح')}</h1>
      <p className="text-xs text-slate-500 font-bold mt-1 text-start">{t('مراجعة وتتبع إثباتات عمليات السحب والتحويلات المالية')}</p>
    </div>
  </div>
          <button 
            onClick={() => router.push('/admin/dashboard')}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl text-xs font-black transition-all flex items-center gap-1.5"
          >
            <ArrowRight size={14} className={isRtl ? 'rotate-180' : ''} />
            <span>{t('Dashboard')}</span>
          </button>
        </div>

        {/* شريط الـ Tabs للتصنيف */}
        <div className="bg-white p-2 rounded-2xl shadow-sm border border-slate-100 flex items-center justify-between gap-1 overflow-x-auto">
          <button
            onClick={() => setActiveTab('pending')}
            className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 whitespace-nowrap ${
              activeTab === 'pending'
                ? 'bg-amber-500 text-white shadow-md shadow-amber-500/20'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Clock size={15} />
            <span>{t('قيد الانتظار')}</span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] ${activeTab === 'pending' ? 'bg-amber-600 text-white' : 'bg-slate-100 text-slate-600'}`}>
              {pendingCount}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('completed')}
            className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 whitespace-nowrap ${
              activeTab === 'completed'
                ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/20'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <CheckCircle size={15} />
            <span>{t('ناجحة')}</span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] ${activeTab === 'completed' ? 'bg-emerald-700 text-white' : 'bg-slate-100 text-slate-600'}`}>
              {completedCount}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('rejected')}
            className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 whitespace-nowrap ${
              activeTab === 'rejected'
                ? 'bg-rose-600 text-white shadow-md shadow-rose-600/20'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <XCircle size={15} />
            <span>{t('مرفوضة')}</span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] ${activeTab === 'rejected' ? 'bg-rose-700 text-white' : 'bg-slate-100 text-slate-600'}`}>
              {rejectedCount}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('all')}
            className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 whitespace-nowrap ${
              activeTab === 'all'
                ? 'bg-slate-900 text-white shadow-md shadow-slate-900/20'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <FileText size={15} />
            <span>{t('الكل')}</span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] ${activeTab === 'all' ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600'}`}>
              {payouts.length}
            </span>
          </button>
        </div>

        {/* مكبرة ومربع البحث الشامل أسفل التابز */}
        <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-100 flex items-center gap-3 px-6">
          <Search size={18} className="text-slate-400 shrink-0" />
          <input 
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={t('بحث')}
            className="w-full bg-transparent border-none outline-none text-sm font-bold text-slate-800 placeholder:text-slate-400"
          />
          {searchTerm && (
            <button onClick={() => setSearchTerm('')} className="text-slate-400 hover:text-slate-600">
              <X size={16} />
            </button>
          )}
        </div>

        {/* قائمة الطلبات المصفاة */}
        <div className="space-y-4">
          {filteredPayouts.length === 0 ? (
            <div className="bg-white p-12 rounded-[2.5rem] text-center shadow-sm border border-slate-100">
              <p className="text-slate-400 font-bold text-sm">{t('لا توجد طلبات سحب أرباح مسجلة')}</p>
            </div>
          ) : (
            filteredPayouts.map((req) => {
              const isExpanded = !!expandedRequests[req.id];
              const isSelf = currentAdmin?.uid === req.userId;
              const isPending = req.status === 'pending';
              const isCompleted = req.status === 'approved' || req.status === 'completed';
              const isRejected = req.status === 'rejected';

              const formattedDate = req.createdAt?.toDate 
                ? new Date(req.createdAt.toDate()).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' })
                : t('وقت غير متوفر');

              return (
                <div key={req.id} className="bg-white p-6 rounded-[2rem] shadow-sm border border-slate-100 space-y-4 transition-all hover:shadow-md">
                  
                  {/* معلومات رأس الكارد */}
                  <div className="flex flex-wrap justify-between items-center gap-3">
                    <div className="flex items-center gap-3">
                      <div className={`w-12 h-12 rounded-2xl flex items-center justify-center font-black ${
                        isCompleted ? 'bg-emerald-50 text-emerald-600' :
                        isRejected ? 'bg-rose-50 text-rose-600' : 'bg-indigo-50 text-indigo-600'
                      }`}>
                        💸
                      </div>
                      <div>
                        {/* زر اسم المستخدم لفتح مودال التفاصيل */}
                        <button 
                          onClick={() => handleOpenUserModal(req.userId)}
                          className="font-black text-slate-900 text-base hover:text-blue-600 underline decoration-dotted underline-offset-4 text-right"
                        >
                          {req.userName || t('مستخدم')}
                        </button>
                        <p className="text-xs text-slate-400 font-bold mt-0.5">
                          {req.userRole === 'admin' ? `🛡️ ${t('أدمن')}` : `⚖️ ${t('محامي ')}`} • {formattedDate}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-left" dir="ltr">
                        <span className="text-lg font-black text-emerald-600">
                          {Number(req.amount || 0).toFixed(2)} $
                        </span>
                      </div>
                      
                      {/* شارة الحالة */}
                      {isPending && (
                        <span className="text-xs font-bold px-3 py-1 rounded-full bg-amber-50 text-amber-600 flex items-center gap-1">
                          <Clock size={12} />
                          {t('قيد المراجعة')}
                        </span>
                      )}
                      {isCompleted && (
                        <span className="text-xs font-bold px-3 py-1 rounded-full bg-emerald-50 text-emerald-600 flex items-center gap-1">
                          <CheckCircle size={12} />
                          {t('تم التحويل بنجاح')}
                        </span>
                      )}
                      {isRejected && (
                        <span className="text-xs font-bold px-3 py-1 rounded-full bg-rose-50 text-rose-600 flex items-center gap-1">
                          <XCircle size={12} />
                          {t('مرفوض')}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* وسيلة السحب والطريقة */}
                  <div className="bg-slate-50 p-3.5 rounded-2xl flex items-center justify-between text-xs font-bold text-slate-700">
                    <span>{t('وسيلة السحب:')} <span className="text-indigo-600">{req.paymentMethod?.type === 'wallet' ? t('محفظة إلكترونية') : t('حساب/بطاقة بنكية')}</span></span>
                    <span className="font-mono" dir="ltr">{req.paymentMethod?.displayNumber || '****'}</span>
                  </div>

                  {/* إثبات كاشير المباشر (Transfer ID) إن وجد */}
                  {req.transferId && (
                    <div className="bg-emerald-50/60 border border-emerald-200/60 p-3 rounded-2xl flex items-center justify-between text-xs">
                      <span className="font-black text-emerald-800">{t('رقم إثبات التحويل (Kashier Transfer ID):')}</span>
                      <span className="font-mono font-black text-emerald-700 bg-white px-2.5 py-1 rounded-lg shadow-sm" dir="ltr">
                        {req.transferId}
                      </span>
                    </div>
                  )}

                  {/* إظهار سبب الرفض الموثق إن وجد */}
                  {isRejected && req.rejectionReason && (
                    <div className="bg-rose-50/70 border border-rose-200/80 p-3.5 rounded-2xl space-y-1 text-xs"  
>
                      <div className="flex items-center gap-1.5 text-rose-700 font-black">
                        <AlertTriangle size={14} />
                        <span>{t('سبب الرفض')}</span>
                      </div>
                      <p className="text-slate-800 font-bold text-xs pr-5 leading-relaxed text-start">
                        {req.rejectionReason}
                      </p>
                    </div>
                  )}

                  {/* زر عرض المزيد (Breakdown) */}
                  <div>
                    <button 
                      onClick={() => toggleExpand(req.id)}
                      className="text-xs font-black text-blue-600 hover:text-blue-800 flex items-center gap-1 mt-1 outline-none"
                    >
                      <span>{isExpanded ? t('إخفاء') : t('المزيد')}</span>
                      {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>

                    {isExpanded && (
                      <div className="mt-3 p-4 bg-slate-50/80 rounded-2xl border border-slate-100 space-y-2 text-xs text-slate-600 animate-in fade-in duration-200">
                        <p className="font-black text-slate-800 mb-1">{t('تفاصيل مصدر الأرباح')}</p>
                        {req.details?.source === 'admin_salary' ? (
                          <>
                            <p>{t('نوع الدخل:')} <span className="font-bold text-slate-900">{t('مرتب جلسة عمل أدمن (ساعات)')}</span></p>
                            <p>{t('إجمالي الساعات المفعلة والـ Hourly Rate المسجل بملفه الشخصي')}</p>
                          </>
                        ) : (
                          <>
                            <p>{t('نوع الدخل:')} <span className="font-bold text-slate-900">{t('أتعاب استشارة أو خدمة قانونية (90% للمحامي)')}</span></p>
                            <p>{t('تم تحويل النسبة تلقائياً لمحفظة المحامي فور انتهاء الدورة بنجاح عبر النظام الآمن.')}</p>
                          </>
                        )}

                        {req.handledBy && (
                          <div className="pt-2 border-t border-slate-200/60 mt-2 space-y-1">
                            <p className="font-black text-slate-800">{t('بيانات الأدمن المعالج للطلب:')}</p>
                            <p>{t('الاسم:')} <span className="font-bold text-slate-900">{req.handledBy.adminName || t('غير متوفر')}</span></p>
                            <p>{t('الرقم القومي:')} <span className="font-mono text-slate-900" dir="ltr">{req.handledBy.adminNationalId || t('غير مسجل')}</span></p>
                            <p>{t('الهاتف:')} <span className="font-mono text-slate-900" dir="ltr">{req.handledBy.adminPhone || t('غير مسجل')}</span></p>
                          </div>
                        )}

                        <p className="font-mono text-[10px] text-slate-400 pt-1">Request ID: {req.id}</p>
                      </div>
                    )}
                  </div>

                  {/* أزرار الإجراء (تظهر فقط للطلبات المعلقة pending) */}
                  {isPending && (
                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3">
                      {isSelf ? (
                        <p className="text-xs text-amber-600 font-bold bg-amber-50 px-3 py-2 rounded-xl w-full text-center">
                           {t('⚠️ لا يمكنك مراجعة طلبك بنفسك')}
                        </p>
                      ) : (
                        <>
                          <button 
                            onClick={() => handleApprove(req)}
                            className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 rounded-2xl text-xs font-black transition-all shadow-md shadow-emerald-600/10 flex items-center justify-center gap-1.5"
                          >
                            <CheckCircle2 size={16} />
                            <span>{t('إتمام التحويل والموافقة')}</span>
                          </button>

                          <button 
                            onClick={() => handleOpenRejectModal(req)}
                            className="flex-1 bg-rose-50 hover:bg-rose-100 text-rose-600 py-2.5 rounded-2xl text-xs font-black transition-all flex items-center justify-center gap-1.5"
                          >
                            <XCircle size={16} />
                            <span>{t('رفض الطلب')}</span>
                          </button>
                        </>
                      )}
                    </div>
                  )}

                </div>
              );
            })
          )}
        </div>

      </div>

      {/* مودال كتابة سبب الرفض قبل التنفيذ */}
      {isRejectModalOpen && rejectingRequest && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white rounded-[2.5rem] w-full max-w-md p-6 shadow-2xl relative space-y-5 animate-in fade-in zoom-in duration-200" dir={isRtl ? 'rtl' : 'ltr'}>
            <button 
              onClick={() => setIsRejectModalOpen(false)} 
              className={`absolute top-6 p-2 bg-slate-100 hover:bg-rose-50 hover:text-rose-600 rounded-full text-slate-500 transition-colors ${isRtl ? 'left-6' : 'right-6'}`}
            >
              <X size={20} />
            </button>

            <div className="text-center space-y-2 pt-2">
              <div className="w-14 h-14 bg-rose-50 rounded-full flex items-center justify-center mx-auto text-rose-600 border border-rose-100 shadow-sm">
                <AlertTriangle size={26} />
              </div>
              <h3 className="text-lg font-black text-slate-900">{t('تأكيد رفض طلب السحب')}</h3>
              <p className="text-xs text-slate-500 font-bold">
                {t('يرجى توضيح سبب الرفض بوضوح ليتم حفظه في الوثيقة وإرساله للمستخدم')}
              </p>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-black text-slate-700 block pr-1">
                {t('سبب الرفض (rejectionReason)')} <span className="text-rose-500">*</span>
              </label>
              <textarea
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder={t('اكتب سبب الرفض هنا بالتفصيل (مثل: بيانات المحفظة غير صحيحة، رصيد مشكوك فيه...)...')}
                rows={4}
                className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-4 text-xs font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 transition-all resize-none"
              />
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button 
                onClick={handleConfirmReject}
                disabled={isRejectingLoading || !rejectionReason.trim()}
                className="flex-1 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-200 disabled:text-slate-400 text-white rounded-2xl h-12 font-black shadow-md text-xs transition-all flex items-center justify-center gap-2"
              >
                {isRejectingLoading ? (
                  <Loader2 className="animate-spin" size={16} />
                ) : (
                  <>
                    <XCircle size={16} />
                    <span>{t('تأكيد الرفض وتوثيق السبب')}</span>
                  </>
                )}
              </button>

              <button 
                onClick={() => setIsRejectModalOpen(false)}
                disabled={isRejectingLoading}
                className="px-5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl h-12 font-black text-xs transition-all"
              >
                {t('إلغاء')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* مودال بيانات المستخدم المصغر عند الضغط على اسمه */}
      {isUserModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white rounded-[2.5rem] w-full max-w-md p-6 shadow-2xl relative space-y-6 animate-in fade-in zoom-in duration-200" dir={isRtl ? 'rtl' : 'ltr'}>
            <button 
              onClick={() => setIsUserModalOpen(false)} 
              className={`absolute top-6 p-2 bg-slate-100 hover:bg-rose-50 hover:text-rose-600 rounded-full text-slate-500 transition-colors ${isRtl ? 'left-6' : 'right-6'}`}
            >
              <X size={20} />
            </button>

            <div className="text-center space-y-2 pt-2">
              <div className="w-14 h-14 bg-blue-50 rounded-full flex items-center justify-center mx-auto text-blue-600 border border-blue-100 shadow-sm">
                <User size={26} />
              </div>
              <h3 className="text-lg font-black text-slate-900">{t('تفاصيل المستخدم')}</h3>
            </div>

            {loadingUserDetails ? (
              <div className="flex justify-center items-center py-10">
                <Loader2 className="animate-spin text-blue-600" size={32} />
              </div>
            ) : selectedUserDetails ? (
              <div className="bg-slate-50 p-4 rounded-2xl space-y-3 border border-slate-100 text-sm">
                <div className="flex justify-between items-center pb-2 border-b border-slate-200/60">
                  <span className="text-slate-400 font-bold text-xs">{t('الاسم')}</span>
                  <span className="font-black text-slate-900">
                    {`${selectedUserDetails.firstName || ''} ${selectedUserDetails.lastName || ''}`.trim() || selectedUserDetails.fullName || selectedUserDetails.name || t('غير متوفر')}
                  </span>
                </div>

                <div className="flex justify-between items-center pb-2 border-b border-slate-200/60">
                  <span className="text-slate-400 font-bold text-xs">ID</span>
                  <span className="font-mono text-xs font-bold text-indigo-600 bg-indigo-50 px-2 py-1 rounded-lg" dir="ltr">
                    {selectedUserDetails.id}
                  </span>
                </div>

                <div className="flex justify-between items-center pb-2 border-b border-slate-200/60">
                  <span className="text-slate-400 font-bold text-xs">{t('الرقم القومي')}</span>
                  <span className="font-mono text-xs font-black text-slate-800" dir="ltr">
                    {selectedUserDetails.nationalId || selectedUserDetails.nationalID || selectedUserDetails.NationalId || selectedUserDetails.idNumber || t('غير مسجل')}
                  </span>
                </div>

                <div className="flex justify-between items-center">
                  <span className="text-slate-400 font-bold text-xs">{t('الهاتف')}</span>
                  <span className="font-mono text-xs font-black text-emerald-600" dir="ltr">
                    {selectedUserDetails.phoneNumber || selectedUserDetails.phone || selectedUserDetails.mobile || t('غير مسجل')}
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-center text-slate-400 text-xs py-6">{t('تعذر جلب بيانات المستخدم')}</p>
            )}

            <button 
              onClick={() => setIsUserModalOpen(false)}
              className="w-full bg-slate-900 hover:bg-slate-800 text-white rounded-2xl h-12 font-black shadow-md text-sm"
            >
              {t('إغلاق')}
            </button>
          </div>
        </div>
      )}

    </div>
  );
}