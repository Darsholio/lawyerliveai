'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { db, auth } from '@/lib/firebase';
import { 
  collection, onSnapshot, query, getDocs, updateDoc, doc, addDoc, serverTimestamp, orderBy 
} from 'firebase/firestore';
import { 
  Users, Search, Ban, CheckCircle2, 
  Scale, Briefcase, User as UserIcon, Shield,
  MoreVertical, PauseCircle, Loader2, MessageSquare, Send, X, Award, Star, Play, PowerOff
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { useLanguage } from '@/components/language-switcher';
import { useToast } from '@/app/hooks/use-toast';

export default function UsersManagementPage() {
  const { t, language } = useLanguage();
  const { toast } = useToast();
  const [users, setUsers] = useState<any[]>([]);
  const [lawyerProfiles, setLawyerProfiles] = useState<Map<string, string>>(new Map());
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);

  // حالات مودال تفاصيل المستخدم
  const [isUserDetailsModalOpen, setIsUserDetailsModalOpen] = useState(false);
  const [selectedUserForDetails, setSelectedUserForDetails] = useState<any>(null);

  // حالات نافذة الرسالة المباشرة
  const [isMessageModalOpen, setIsMessageModalOpen] = useState(false);
  const [selectedUserForMessage, setSelectedUserForMessage] = useState<any>(null);
  const [messageText, setMessageText] = useState('');
  const [isSendingMessage, setIsSendingMessage] = useState(false);
  const [sendSuccess, setSendSuccess] = useState(false);

  // حالات نافذة سمعة المستخدم
  const [isReputationModalOpen, setIsReputationModalOpen] = useState(false);
  const [selectedUserForReputation, setSelectedUserForReputation] = useState<any>(null);
  const [reputationNote, setReputationNote] = useState('');
  const [reputationList, setReputationList] = useState<any[]>([]);
  const [isSubmittingReputation, setIsSubmittingReputation] = useState(false);
  const [loadingReputation, setLoadingReputation] = useState(false);

  useEffect(() => {
    const fetchLawyers = async () => {
      try {
        const profilesSnapshot = await getDocs(collection(db, 'lawyer_profiles'));
        const pMap = new Map();
        profilesSnapshot.forEach(pDoc => {
          pMap.set(pDoc.data().userId, pDoc.data().licenseNumber);
        });
        setLawyerProfiles(pMap);
      } catch (e) {
        console.error("Error fetching lawyer profiles:", e);
      }
    };
    fetchLawyers();
  }, []);

  // جلب سجل سمعة المستخدم عند فتح المودال
  useEffect(() => {
    if (!isReputationModalOpen || !selectedUserForReputation) return;

    const fetchReputationLogs = async () => {
      setLoadingReputation(true);
      try {
        const q = query(
          collection(db, 'users', selectedUserForReputation.id, 'user_reputation'),
          orderBy('createdAt', 'desc')
        );
        const snapshot = await getDocs(q);
        const logs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setReputationList(logs);
      } catch (error) {
        console.error("Error fetching reputation logs:", error);
      } finally {
        setLoadingReputation(false);
      }
    };

    fetchReputationLogs();
  }, [isReputationModalOpen, selectedUserForReputation]);

  const handleAddReputationNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reputationNote.trim() || !selectedUserForReputation) return;

    setIsSubmittingReputation(true);
    try {
      const currentUser = auth.currentUser;
      const newNote = {
        note: reputationNote.trim(),
        adminId: currentUser ? currentUser.uid : 'admin',
        adminName: currentUser?.displayName || t('المسؤول'),
        createdAt: serverTimestamp()
      };

      const docRef = await addDoc(
        collection(db, 'users', selectedUserForReputation.id, 'user_reputation'), 
        newNote
      );

      setReputationList(prev => [{ id: docRef.id, ...newNote, createdAt: new Date() }, ...prev]);
      setReputationNote('');
      toast({ title: t('تم إضافة ملاحظة السمعة بنجاح') });
    } catch (error) {
      console.error("Error adding reputation note:", error);
      toast({ title: t('حدث خطأ أثناء حفظ ملاحظة السمعة'), variant: "destructive" });
    } finally {
      setIsSubmittingReputation(false);
    }
  };

  const updateUserStatus = async (userId: string, accountStatus: string, userType: string = 'client') => {
    try {
      await updateDoc(doc(db, 'users', userId), { 
        accountStatus: accountStatus 
      });

      let targetPath = '/client/dashboard';
      if (userType === 'lawyer') targetPath = '/lawyer/dashboard';
      else if (userType === 'admin' || userType === 'owner') targetPath = '/admin/dashboard';

      let notifTitle = t('تنبيه بخصوص حالة الحساب');
      let notifMessage = t('تم تحديث حالة حسابك');
      let notifType = 'account_status';

      if (accountStatus === 'active') {
        notifTitle = t('تفعيل الحساب');
        notifMessage = t('مبروك! تم تفعيل حسابك بنجاح، يمكنك استخدام المنصة الآن.');
        notifType = 'account_activated';
      } else if (accountStatus === 'suspended' || accountStatus === 'blocked') {
        notifTitle = t('إيقاف الحساب');
        notifMessage = t('تم إيقاف حسابك، برجاء التواصل مع الإدارة.');
        notifType = 'account_suspended';
      }

      const notificationRef = collection(db, 'notifications');
      await addDoc(notificationRef, {
        userId: userId,
        title: notifTitle,
        imageUrl: "https://firebasestorage.googleapis.com/v0/b/studio-4874747706-60478.firebasestorage.app/o/Notification%20icons%2F1789238945154%20(2).png?alt=media&token=d2e545c4-5b64-453c-ac00-fb4ccf8e93f9",
        message: notifMessage,
        status: accountStatus,
        type: notifType,
        link: targetPath,
        isRead: false,
        createdAt: new Date().toISOString()
      });

    } catch (e) {
      console.error("Error updating status:", e);
      toast({ title: t('حدث خطأ أثناء التحديث'), variant: "destructive" });
    }
  };

  // دالة التحكم في حالة راتب/عداد الأدمن (إيقاف أوتفعيل)
  const toggleAdminSalaryStatus = async (adminId: string, disableSalary: boolean) => {
    try {
      await updateDoc(doc(db, 'users', adminId), {
        isSalaryDisabled: disableSalary,
        salaryStatus: disableSalary ? 'disabled' : 'active'
      });

      toast({ 
        title: disableSalary 
          ? t('تم إيقاف مرتب الأدمن 🛑') 
          : t('تم تفعيل مرتب الأدمن ✅') 
      });
      
    } catch (error) {
      console.error("Error toggling admin salary status:", error);
      toast({ title: t('حدث خطأ أثناء تعديل حالة المرتب'), variant: "destructive" });
    }
  };

  // دالة إرسال الرسالة المباشرة إلى جدول messages
  const handleSendDirectMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!messageText.trim() || !selectedUserForMessage) return;

    setIsSendingMessage(true);
    try {
      const currentUser = auth.currentUser;
      
      await addDoc(collection(db, 'messages'), {
        senderId: currentUser ? currentUser.uid : 'admin',
        senderName: t('الإدارة'),
        receiverId: selectedUserForMessage.id,
        subject: t('رسالة مباشرة من الإدارة'),
        text: messageText.trim(),
        message: messageText.trim(),
        createdAt: new Date().toISOString(),
        isRead: false,
        type: 'direct_admin_message'
      });

      setIsSendingMessage(false);
      setSendSuccess(true);
      
      setTimeout(() => {
        setIsMessageModalOpen(false);
        setMessageText('');
        setSelectedUserForMessage(null);
        setSendSuccess(false);
      }, 1500);

    } catch (error) {
      console.error("Error sending message:", error);
      setIsSendingMessage(false);
      toast({ title: t('حدث خطأ أثناء إرسال الرسالة.'), variant: "destructive" });
    }
  };

  useEffect(() => {
    const q = query(collection(db, 'users'));
    
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const usersList = snapshot.docs.map((docSnap, index) => {
        const data = docSnap.data() as any;
        return { 
          id: docSnap.id, 
          serial: index + 1001,
          ...data,
          accountStatus: data.accountStatus || 'active',
          licenseNumber: lawyerProfiles.get(docSnap.id) || data.licenseNumber || t('غير متوفر')
        };
      });

      setUsers(usersList);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [lawyerProfiles, t]);

  const filteredUsers = useMemo(() => {
    return users.filter(user => {
      const search = searchTerm.toLowerCase();
      const fullName = (user.fullName || `${user.firstName || ''} ${user.lastName || ''}`).toLowerCase();
      return (
          fullName.includes(search) || 
          (user.phoneNumber || '').includes(search) ||
          (user.licenseNumber || '').toString().includes(search)
      );
    });
  }, [users, searchTerm]);

  const getRoleDetails = (user: any) => {
    const type = user.userType || user.role || 'client';
    if (user.email === 'mostafanagi1987@gmail.com' || type === 'owner') {
      return { label: t("المستشار (المالك)"), color: "text-rose-700", bg: "bg-rose-100", icon: <Scale size={20} /> };
    }
    if (type === 'admin') return { label: t("مدير إداري"), color: "text-indigo-600", bg: "bg-indigo-50", icon: <Shield size={20} /> };
    if (type === 'lawyer') return { label: t("محامي"), color: "text-blue-600", bg: "bg-blue-50", icon: <Briefcase size={20} /> };
    return { label: t("عميل"), color: "text-emerald-600", bg: "bg-emerald-50", icon: <UserIcon size={20} /> };
  };

  if (loading) return (
    <div className="h-screen flex flex-col items-center justify-center gap-4 bg-slate-50">
      <Loader2 className="animate-spin text-rose-600 w-12 h-12" />
      <p className="font-bold text-slate-500">{t('جاري استدعاء سجلات السيادة')}</p>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f8fafc] p-3 sm:p-4 md:p-6 pt-20 sm:pt-24 md:pt-28 text-right font-sans overflow-x-hidden" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <div className="max-w-6xl mx-auto space-y-6 md:space-y-8">
        
       {/* Header Section */}
       <div className="bg-white p-4 sm:p-6 md:p-8 rounded-[1.5rem] sm:rounded-[2rem] md:rounded-[3rem] shadow-sm border border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 relative overflow-hidden">
          
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl overflow-hidden shadow-md bg-black border border-slate-900 p-0 flex items-center justify-center flex-shrink-0">
              <img 
                src="/logo.jpg" 
                alt="LawyerLiveAI Logo" 
                className="w-full h-full object-contain" 
              />
            </div>

            <div>
              <h1 className="text-2xl md:text-3xl font-black text-slate-900">
                {t('إدارة حسابات المستخدمين')}
              </h1>
              <p className="text-slate-400 font-bold mt-0.5 text-xs md:text-sm self-start text-start">
                {t('إجمالي الحسابات المسجلة')} {users.length}
              </p>
            </div>
          </div>

        </div>

        {/* Search Section */}
        <div className="bg-white p-2 md:p-3 rounded-[2rem] md:rounded-[2.5rem] shadow-sm border border-slate-100 flex items-center">
           <input 
             type="text" 
             placeholder={t('بحث')}
             className="w-full h-12 md:h-14 bg-transparent px-4 md:px-6 rounded-full outline-none font-bold text-slate-700 text-sm md:text-base"
             value={searchTerm}
             onChange={(e) => setSearchTerm(e.target.value)}
           />
        </div>

        {/* Users List Grid */}
        <div className="grid gap-4">
          {filteredUsers.map((userItem) => {
            const role = getRoleDetails(userItem);
            const isSuperAdmin = userItem.id === 'XHRJQedcrcVNpSHGCwUWiCwlQdq2' || userItem.email === 'mostafanagi1987@gmail.com';
            const isAdminRole = userItem.userType === 'admin' || userItem.role === 'admin';

            return (
              <Card key={userItem.id} className="p-4 md:p-5 rounded-[2rem] md:rounded-[2.5rem] border-none shadow-sm hover:shadow-md transition-all bg-white group">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  
                  {/* Right Side: Role Icon, User Info */}
                  <div className="flex items-center gap-4 w-full sm:w-auto">
                    <div className={`${role.bg} ${role.color} p-3 md:p-4 rounded-[1.5rem] md:rounded-[1.8rem] shrink-0`}>
                      {role.icon}
                    </div>
                    <div className={`text-${language === 'ar' ? 'right' : 'left'} flex-1 min-w-0`}>
                      <h3 
                        onClick={() => {
                          setSelectedUserForDetails(userItem);
                          setIsUserDetailsModalOpen(true);
                        }}
                        className="font-black text-slate-800 text-base md:text-lg truncate cursor-pointer hover:text-rose-600 transition-colors"
                        title={t('اضغط لعرض التفاصيل الشخصية')}
                      >
                        {userItem.fullName || `${userItem.firstName || ''} ${userItem.lastName || ''}`}
                      </h3>
                      <div className="flex flex-wrap items-center gap-2 mt-1">
                        <span className="text-slate-400 text-xs md:text-sm font-bold">{userItem.phoneNumber}</span>
                        <Badge className={`${role.bg} ${role.color} rounded-lg border-none px-2.5 py-0.5 text-xs`}>
                          {role.label}
                        </Badge>
                        <Badge className={`rounded-lg border-none px-2.5 py-0.5 text-xs ${userItem.accountStatus === 'blocked' ? 'bg-red-100 text-red-600' : userItem.accountStatus === 'suspended' ? 'bg-orange-100 text-orange-600' : 'bg-green-100 text-green-600'}`}>
                          {userItem.accountStatus === 'blocked' ? t('محظور') : userItem.accountStatus === 'suspended' ? t('معطل') : t('نشط')}
                        </Badge>
                        {isAdminRole && userItem.isSalaryDisabled && (
                          <Badge className="bg-rose-100 text-rose-700 rounded-lg border-none px-2.5 py-0.5 text-xs font-bold">
                            {t('المرتب موقوف')} 🛑
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Left Side: Actions, Serial & Checkbox */}
                  <div className="flex items-center justify-between sm:justify-end w-full sm:w-auto gap-4 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                    <div className="flex items-center gap-3">
                      <span className="font-black text-slate-300 md:text-slate-200 text-lg md:text-xl">#{userItem.serial}</span>
                      <Checkbox className="h-5 w-5 md:h-6 md:w-6 rounded-lg border-slate-200" />
                    </div>

                    {!isSuperAdmin ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" className="h-10 w-10 md:h-12 md:w-12 rounded-2xl bg-slate-50 text-slate-400 group-hover:bg-rose-50 group-hover:text-rose-600">
                            <MoreVertical size={20} />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align={language === 'ar' ? 'start' : 'end'} className="rounded-2xl p-2 font-bold text-right">
                          <DropdownMenuItem 
                            onClick={() => {
                              setSelectedUserForMessage(userItem);
                              setIsMessageModalOpen(true);
                            }}
                            className="rounded-xl flex justify-between cursor-pointer"
                          >
                            {t('رسالة مباشرة')} <MessageSquare size={16}/>
                          </DropdownMenuItem>

                          <DropdownMenuItem 
                            onClick={() => {
                              setSelectedUserForReputation(userItem);
                              setIsReputationModalOpen(true);
                            }}
                            className="rounded-xl flex justify-between cursor-pointer text-indigo-600"
                          >
                            {t('سمعة المستخدم')} <Award size={16}/>
                          </DropdownMenuItem>

                          {/* خيارات خاصة بحسابات الأدمن لإيقاف أو تفعيل العداد والراتب */}
                          {isAdminRole && (
                            <>
                              <DropdownMenuSeparator />
                              {userItem.isSalaryDisabled ? (
                                <DropdownMenuItem 
                                  onClick={() => toggleAdminSalaryStatus(userItem.id, false)}
                                  className="rounded-xl flex justify-between cursor-pointer text-emerald-600"
                                >
                                  {t('تفعيل المرتب')} <Play size={16}/>
                                </DropdownMenuItem>
                              ) : (
                                <DropdownMenuItem 
                                  onClick={() => toggleAdminSalaryStatus(userItem.id, true)}
                                  className="rounded-xl flex justify-between cursor-pointer text-rose-600"
                                >
                                  {t('إيقاف المرتب')} <PowerOff size={16}/>
                                </DropdownMenuItem>
                              )}
                            </>
                          )}

                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={() => updateUserStatus(userItem.id, 'active')} className="rounded-xl text-green-600 cursor-pointer">{t('تفعيل')} <CheckCircle2 size={16}/></DropdownMenuItem>
                          <DropdownMenuItem onClick={() => updateUserStatus(userItem.id, 'suspended')} className="rounded-xl text-orange-600 cursor-pointer">{t('تعطيل مؤقت')} <PauseCircle size={16}/></DropdownMenuItem>
                          <DropdownMenuItem onClick={() => updateUserStatus(userItem.id, 'blocked')} className="rounded-xl text-red-600 cursor-pointer">{t('حظر نهائي')} <Ban size={16}/></DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                      
                    ) : (
                      <Badge className="bg-slate-100 text-slate-500 rounded-xl px-3 py-2 text-xs font-bold">
                        {t('عرض فقط')}
                      </Badge>
                    )}
                    
                  </div>

                </div>
              </Card>
            );
          })}
        </div>
      </div>

      {/* مودال إرسال الرسالة المباشرة */}
      {isMessageModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-[2rem] p-6 md:p-8 w-full max-w-lg shadow-2xl space-y-6 relative animate-in fade-in zoom-in duration-200" dir={language === 'ar' ? 'rtl' : 'ltr'}>
            <button 
              onClick={() => setIsMessageModalOpen(false)}
              className={`absolute top-6 ${language === 'ar' ? 'left-6' : 'right-6'} text-slate-400 hover:text-slate-600 bg-slate-50 p-2 rounded-full`}
            >
              <X size={20} />
            </button>

            <div>
              <h3 className="text-xl font-black text-slate-900 flex items-center gap-2">
                <MessageSquare className="text-rose-600" size={24} />
                {t('إرسال رسالة مباشرة')}
              </h3>
              <p className="text-slate-500 font-bold text-sm mt-1">
                {t('إلى المستخدم:')} <span className="text-rose-600">{selectedUserForMessage?.fullName || `${selectedUserForMessage?.firstName || ''} ${selectedUserForMessage?.lastName || ''}`}</span>
              </p>
            </div>

            <form onSubmit={handleSendDirectMessage} className="space-y-4">
              <textarea
                rows={4}
                placeholder={t('اكتب نص الرسالة هنا...')}
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-4 text-slate-800 font-bold outline-none focus:border-rose-600 transition-all resize-none text-sm md:text-base"
                required
              />

              <div className={`flex justify-${language === 'ar' ? 'end' : 'start'} gap-3 pt-2`}>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setIsMessageModalOpen(false)}
                  className="rounded-xl font-bold text-slate-500 hover:bg-slate-100"
                >
                  {t('إلغاء')}
                </Button>
                <Button
                  type="submit"
                  disabled={isSendingMessage || sendSuccess}
                  className={`rounded-xl font-bold px-6 flex items-center gap-2 transition-all ${
                    sendSuccess 
                      ? 'bg-green-600 hover:bg-green-600 text-white' 
                      : 'bg-rose-600 hover:bg-rose-700 text-white'
                  }`}
                >
                  {isSendingMessage ? (
                    <>
                      <Loader2 className="animate-spin" size={18} />
                      {t('جاري الإرسال')}
                    </>
                  ) : sendSuccess ? (
                    <>
                      <CheckCircle2 size={18} />
                      {t('تم الإرسال بنجاح')}
                    </>
                  ) : (
                    <>
                      <Send size={18} />
                      {t('إرسال الرسالة')}
                    </>
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* مودال سمعة المستخدم */}
      {isReputationModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-[2rem] p-6 md:p-8 w-full max-w-xl shadow-2xl space-y-6 relative animate-in fade-in zoom-in duration-200 max-h-[90vh] flex flex-col" dir={language === 'ar' ? 'rtl' : 'ltr'}>
            <button 
              onClick={() => setIsReputationModalOpen(false)}
              className={`absolute top-6 ${language === 'ar' ? 'left-6' : 'right-6'} text-slate-400 hover:text-slate-600 bg-slate-50 p-2 rounded-full`}
            >
              <X size={20} />
            </button>

            <div>
              <h3 className="text-xl font-black text-slate-900 flex items-center gap-2">
                <Award className="text-indigo-600" size={24} />
                {t('سجل سمعة وملاحظات المستخدم')}
              </h3>
              <p className="text-slate-500 font-bold text-sm mt-1">
                {t('المستخدم:')} <span className="text-indigo-600">{selectedUserForReputation?.fullName || `${selectedUserForReputation?.firstName || ''} ${selectedUserForReputation?.lastName || ''}`}</span>
              </p>
            </div>

            {/* منطقة عرض السجل */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex-1 overflow-y-auto max-h-60 space-y-3">
              {loadingReputation ? (
                <div className="flex justify-center items-center py-8">
                  <Loader2 className="animate-spin text-indigo-600 w-6 h-6" />
                </div>
              ) : reputationList.length === 0 ? (
                <p className="text-center text-slate-400 font-bold py-6 text-sm">{t('لا توجد ملاحظات سمعة مسجلة لهذا المستخدم حتى الآن')}</p>
              ) : (
                reputationList.map((item) => (
                  <div key={item.id} className="bg-white p-3 rounded-xl border border-slate-100 shadow-xs space-y-1">
                    <div className="flex justify-between items-center text-xs text-slate-400 font-bold">
                      <span>{item.adminName || t('المسؤول')}</span>
                      <span>{item.createdAt?.toDate ? item.createdAt.toDate().toLocaleString(language === 'ar' ? 'ar-EG' : 'en-US') : ''}</span>
                    </div>
                    <p className="text-slate-800 text-sm font-semibold">{item.note}</p>
                  </div>
                ))
              )}
            </div>

            {/* مربع الكتابة وإضافة ملاحظة جديدة */}
            <form onSubmit={handleAddReputationNote} className="space-y-3 pt-2">
              <textarea
                rows={3}
                placeholder={t('أكتب ملاحظة جديدة عن سمعة أو سلوك المستخدم...')}
                value={reputationNote}
                onChange={(e) => setReputationNote(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-4 text-slate-800 font-bold outline-none focus:border-indigo-600 transition-all resize-none text-sm"
                required
              />

              <div className={`flex justify-${language === 'ar' ? 'end' : 'start'} gap-3`}>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setIsReputationModalOpen(false)}
                  className="rounded-xl font-bold text-slate-500 hover:bg-slate-100"
                >
                  {t('إغلاق')}
                </Button>
                <Button
                  type="submit"
                  disabled={isSubmittingReputation || !reputationNote.trim()}
                  className="rounded-xl font-bold px-6 bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-2 transition-all"
                >
                  {isSubmittingReputation ? (
                    <>
                      <Loader2 className="animate-spin" size={18} />
                      {t('جاري الحفظ...')}
                    </>
                  ) : (
                    <>
                      <Star size={18} />
                      {t('إضافة ملاحظة السمعة')}
                    </>
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* مودال تفاصيل المستخدم */}
      {isUserDetailsModalOpen && selectedUserForDetails && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-3 sm:p-4">
          <div className="bg-white rounded-[2rem] p-6 md:p-8 w-full max-w-md shadow-2xl space-y-5 relative animate-in fade-in zoom-in duration-200" dir={language === 'ar' ? 'rtl' : 'ltr'}>
            <button 
              onClick={() => setIsUserDetailsModalOpen(false)}
              className={`absolute top-6 ${language === 'ar' ? 'left-6' : 'right-6'} text-slate-400 hover:text-slate-600 bg-slate-50 p-2 rounded-full`}
            >
              <X size={20} />
            </button>

            <div className="flex flex-col items-center justify-center text-center">
              <div className="flex items-center justify-center gap-2">
                <UserIcon className="text-rose-600" size={24} />
                <h3 className="text-xl font-black text-slate-900">
                  {t('تفاصيل المستخدم')}
                </h3>
              </div>
              <p className="text-slate-500 font-bold text-sm mt-1">
                {selectedUserForDetails.fullName || `${selectedUserForDetails.firstName || ''} ${selectedUserForDetails.lastName || ''}`}
              </p>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3 text-sm font-bold text-slate-700">
              <div className="flex justify-between items-center border-b border-slate-200 pb-2">
                <span className="text-slate-400">ID</span>
                <span className="font-mono text-xs bg-white px-3 py-1.5 rounded-xl border border-slate-200 select-all truncate max-w-[220px] text-slate-800" dir="ltr" title={selectedUserForDetails.id}>
                  {selectedUserForDetails.id}
                </span>
              </div>

              <div className="flex justify-between items-center border-b border-slate-200 pb-2">
                <span className="text-slate-400">{t('الرقم القومي')}</span>
                <span className="text-slate-900">{selectedUserForDetails.nationalId || t('غير متوفر')}</span>
              </div>

              <div className="flex justify-between items-center border-b border-slate-200 pb-2">
                <span className="text-slate-400">{t('رقم الهاتف')}</span>
                <a 
                  href={`tel:${selectedUserForDetails.phoneNumber}`} 
                  className="text-rose-600 hover:text-rose-700 font-bold hover:underline transition-all" 
                  dir="ltr"
                >
                  {selectedUserForDetails.phoneNumber || t('غير متوفر')}
                </a>
              </div>

              <div className="flex justify-between items-center">
                <span className="text-slate-400">{t('البريد الإلكتروني')}</span>
                <a 
                  href={`mailto:${selectedUserForDetails.email}`} 
                  className="text-rose-600 hover:text-rose-700 font-bold break-all text-left max-w-[300px] hover:underline transition-all" 
                  dir="ltr" 
                  title={selectedUserForDetails.email}
                >
                  {selectedUserForDetails.email || t('غير متوفر')}
                </a>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <Button
                type="button"
                onClick={() => setIsUserDetailsModalOpen(false)}
                className="w-full rounded-xl font-bold bg-slate-900 hover:bg-slate-800 text-white"
              >
                {t('إغلاق')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}