'use client';

import React, { useState, useEffect } from 'react';
import { db, auth } from '@/lib/firebase';
import { collection, query, where, onSnapshot, doc, getDocs } from 'firebase/firestore';
import { useRouter } from 'next/navigation';
import { Card } from '@/components/ui/card';
import { MessageSquare, User, Loader2, ArrowRight, Search } from 'lucide-react';
import { useLanguage } from '@/components/language-switcher';

function isIosChatDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    Capacitor?: { getPlatform?: () => string };
  };
  if (win.Capacitor?.getPlatform?.() === 'ios') return true;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /iPhone|iPad|iPod/i.test(ua);
}

// مكون الكارت الفردي
const ChatCard = ({ chat, onClick }: { chat: any, onClick: () => void }) => {
  const [unreadCount, setUnreadCount] = useState(0);
  const { t, language } = useLanguage();

  const isCompleted = chat.status === 'completed' || chat.isRated === true || chat.ratingDone === true;

  const formattedDate = React.useMemo(() => {
    if (!chat.createdAt) return '';
    try {
      const dateObj = chat.createdAt instanceof Date ? chat.createdAt : new Date(chat.createdAt);
      return new Intl.DateTimeFormat(language === 'ar' ? 'ar-EG' : 'en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(dateObj);
    } catch (e) {
      return '';
    }
  }, [chat.createdAt, language]);

  useEffect(() => {
    if (!chat?.sourceCollection || !chat?.id || isCompleted) return;
    const chatDocRef = doc(db, chat.sourceCollection, chat.id, 'chat', 'chat');
    const q = query(collection(chatDocRef, 'Talk'), where("isRead", "==", false), where("senderId", "!=", auth.currentUser?.uid));
    
    return onSnapshot(q, (snapshot) => {
      setUnreadCount(snapshot.size);
    });
  }, [chat, isCompleted]);

  return (
    <Card 
      onClick={isCompleted ? undefined : onClick}
      className={`p-5 rounded-[2.5rem] border-none shadow-sm transition-all bg-white group relative overflow-hidden ${
        isCompleted 
          ? 'opacity-50 grayscale cursor-not-allowed bg-slate-50' 
          : 'hover:shadow-xl hover:scale-[1.01] cursor-pointer'
      }`}
      dir={language === 'ar' ? 'rtl' : 'ltr'}
    >
      <div className={`absolute top-5 ${language === 'ar' ? 'left-5' : 'right-5'} flex items-center gap-2`}>
        {formattedDate && (
          <span className="text-[10px] text-slate-400 font-bold tracking-tight">
            {formattedDate}
          </span>
        )}
        {!isCompleted && unreadCount > 0 && (
          <div className="w-3 h-3 bg-red-500 rounded-full animate-pulse shadow-sm shadow-red-300" />
        )}
      </div>
      
      <div className="flex items-center justify-between">
        <div className={`flex items-center gap-4 ${language === 'ar' ? 'text-right' : 'text-left'}`}>
          <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shrink-0 ${isCompleted ? 'bg-slate-200 text-slate-500' : 'bg-indigo-50 text-indigo-600'}`}>
            <User size={28} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-black text-slate-800 text-lg">
                {chat.clientName || chat.requestorName || t('مستخدم')}
              </h3>
              {isCompleted ? (
                <span className="text-xs bg-slate-200 text-slate-600 font-bold px-3 py-0.5 rounded-full">
                  {t('مكتملة')}
                </span>
              ) : (
                <span className="text-xs bg-emerald-50 text-emerald-600 font-bold px-3 py-0.5 rounded-full">
                  {t('نشطة')}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 font-bold uppercase mt-1">
              {chat.subject || chat.taskSubject || t('بدون موضوع')}
            </p>
          </div>
        </div>

        <div className={`w-10 h-10 rounded-full flex items-center justify-center transition-all shrink-0 ${
          isCompleted 
            ? 'bg-slate-100 text-slate-300' 
            : 'bg-slate-50 text-slate-300 group-hover:bg-indigo-600 group-hover:text-white'
        }`}>
          <ArrowRight size={20} className={language === 'en' ? 'rotate-180' : ''} />
        </div>
      </div>
    </Card>
  );
};

export default function LawyerChatsListPage() {
  const [activeConsultations, setActiveConsultations] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [isIosDevice, setIsIosDevice] = useState(false);
  const router = useRouter();
  const { t, language } = useLanguage();

  useEffect(() => {
    setIsIosDevice(isIosChatDevice());
  }, []);

  useEffect(() => {
    const user = auth.currentUser;
    if (!user) {
      setLoading(false);
      return;
    }

    const collectionsToSearch = ["consultation_requests", "Lawyer_live", "emergency_lawyer", "colleague_requests"];
    const unsubscribes: (() => void)[] = [];
    
    let allDataMap: { [key: string]: any } = {};

    collectionsToSearch.forEach((colName) => {
      const q = query(collection(db, colName), where("assignedTo", "==", user.uid));
      
      const unsub = onSnapshot(q, (snapshot) => {
        snapshot.docs.forEach(docSnap => {
          const data = docSnap.data();
          const chatDate = data.createdAt?.toDate ? data.createdAt.toDate() : (data.createdAt ? new Date(data.createdAt) : new Date(0));
          allDataMap[docSnap.id] = { id: docSnap.id, sourceCollection: colName, ...data, createdAt: chatDate };
        });

        // إزالة المستندات التي لم تعد مطابقة أو تم حذفها
        snapshot.docChanges().forEach(change => {
          if (change.type === "removed") {
            delete allDataMap[change.doc.id];
          }
        });

        const results = Object.values(allDataMap);
        results.sort((a: any, b: any) => b.createdAt.getTime() - a.createdAt.getTime());

        setActiveConsultations([...results]);
        setLoading(false); // ضمان إيقاف التحميل فور وصول أي داتا أو استجابة
      }, (error) => {
        console.error(`Error fetching ${colName}:`, error);
        setLoading(false);
      });

      unsubscribes.push(unsub);
    });

    // مؤمان أمان إضافي لإيقاف الـ loading خلال ثانية كحد أقصى لمنع التعليق اللانهائي نهائياً
    const safetyTimer = setTimeout(() => {
      setLoading(false);
    }, 1500);

    return () => {
      unsubscribes.forEach(unsub => unsub());
      clearTimeout(safetyTimer);
    };
  }, []);

  const filteredChats = activeConsultations.filter(chat => {
    const name = (chat.clientName || chat.requestorName || '').toLowerCase();
    const subject = (chat.subject || chat.taskSubject || '').toLowerCase();
    const queryStr = searchQuery.toLowerCase();
    return name.includes(queryStr) || subject.includes(queryStr);
  });

  if (loading) return (
    <div className="h-screen flex items-center justify-center bg-slate-50">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-black"></div>
    </div>
  );

  return (
    <div
      className={
        isIosDevice
          ? "fixed inset-0 h-dvh w-screen box-border bg-[#f8fafc] overflow-hidden flex flex-col pb-4 px-3.5 z-10"
          : "fixed inset-0 h-screen w-screen bg-[#f8fafc] overflow-hidden flex flex-col pt-16 pb-4 px-4 sm:px-6 lg:px-8 z-10"
      }
      style={
        isIosDevice
          ? { paddingTop: 'calc(env(safe-area-inset-top, 0px) + 84px)' }
          : undefined
      }
      dir={language === 'ar' ? 'rtl' : 'ltr'}
    >
      <div className="max-w-2xl mx-auto w-full h-full flex flex-col overflow-hidden space-y-4">
        
        {/* رأس الصفحة والهيدر ثابتان */}
        <div className="flex-shrink-0 space-y-3 mt-0">
          <div className="flex items-center justify-between bg-white p-5 rounded-[2.2rem] shadow-sm border border-slate-100">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl overflow-hidden shadow-md bg-black border border-slate-900 p-0 flex items-center justify-center flex-shrink-0">
                <img 
                  src="/logo.jpg" 
                  alt="LawyerLive Logo" 
                  className="w-full h-full object-contain" 
                />
              </div>
              <div className={language === 'ar' ? 'text-right' : 'text-left'}>
                <h1 className="text-lg sm:text-xl font-black text-slate-800 tracking-tight">{t('الدردشة')}</h1>
                <p className="text-xs text-slate-400 font-bold uppercase tracking-widest mt-0.5">{t('طلبات الأستشارة')}</p>
              </div>
            </div>

            <div className="bg-indigo-50 p-3 rounded-2xl text-indigo-600 flex-shrink-0">
              <MessageSquare size={24} />
            </div>
          </div>

          {/* خانة البحث */}
          <div className="relative w-full">
            <span className={`absolute inset-y-0 ${language === 'ar' ? 'right-0 pr-4' : 'left-0 pl-4'} flex items-center pointer-events-none text-slate-400`}>
              <Search size={20} />
            </span>
            <input 
              type="text"
              className={`w-full py-3.5 ${language === 'ar' ? 'pr-12 pl-4 text-right' : 'pl-12 pr-4 text-left'} bg-white rounded-2xl shadow-sm border border-slate-200 outline-none text-slate-800 placeholder-slate-400 font-bold text-sm focus:ring-2 focus:ring-indigo-500 transition-all`}
              placeholder={t('بحث')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>
{/* الكروت والتمرير الداخلي مع تخصيص رسالة الحالة الفارغة */}
<div className="flex-1 overflow-y-auto custom-scrollbar pr-1 pl-1 pb-6">
          {filteredChats.length === 0 ? (
            <div className="bg-white p-12 rounded-[2.5rem] text-center border-2 border-dashed border-slate-200 my-auto">
              <p className="text-slate-400 font-black text-sm">
                {searchQuery.trim() !== '' 
                  ? t('لا توجد غرف دردشة مطابقة للبحث') 
                  : t('لا توجد دردشة')}
              </p>
            </div>
       
          ) : (
            <div className="grid gap-3">
              {filteredChats.map((chat) => (
                <ChatCard 
                  key={chat.id} 
                  chat={chat} 
                  onClick={() => router.push(`/chat/${chat.id}?col=${chat.sourceCollection}`)} 
                />
              ))}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}