'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { db, auth } from '@/lib/firebase';
import { collection, query, where, getDocs, doc, getDoc, onSnapshot, orderBy, limit } from 'firebase/firestore';
import { MessageSquare, Loader2, User, ArrowRight, Search, FileQuestion } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { useLanguage } from '@/components/language-switcher';

const ClientChatCard = ({
  chat,
  onClick,
  isNavigating,
  isAnyNavigating,
}: {
  chat: any;
  onClick: () => void;
  isNavigating: boolean;
  isAnyNavigating: boolean;
}) => {
  const { t, language } = useLanguage();
  const [unreadCount, setUnreadCount] = useState(0);
  const [lastMessageText, setLastMessageText] = useState(chat.lastMessage);

  const isCompleted = chat.status === 'completed' || chat.isRated === true || chat.ratingDone === true;
  const isDisabled = isCompleted || isAnyNavigating;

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
    if (!chat?.collectionName || !chat?.id || isCompleted) return;
    const chatDocRef = doc(db, chat.collectionName, chat.id, 'chat', 'chat');
    const talkCollection = collection(chatDocRef, 'Talk');

    const unreadQuery = query(
      talkCollection, 
      where("isRead", "==", false), 
      where("senderId", "!=", auth.currentUser?.uid)
    );

    const unsubscribeUnread = onSnapshot(unreadQuery, (snapshot) => {
      setUnreadCount(snapshot.size);
    });

    const lastMsgQuery = query(talkCollection, orderBy("createdAt", "desc"), limit(1));
    const unsubscribeLastMsg = onSnapshot(lastMsgQuery, (snapshot) => {
      if (!snapshot.empty) {
        const latestDoc = snapshot.docs[0].data();
        if (latestDoc.text || latestDoc.message) {
          setLastMessageText(latestDoc.text || latestDoc.message);
        }
      }
    });

    return () => {
      unsubscribeUnread();
      unsubscribeLastMsg();
    };
  }, [chat, isCompleted]);

  return (
    <Card 
      aria-disabled={isDisabled}
      onClick={isDisabled ? undefined : onClick}
      className={`p-5 rounded-[2.5rem] border-none shadow-sm transition-all bg-white group relative overflow-hidden ${
        isCompleted 
          ? 'opacity-50 grayscale cursor-not-allowed bg-slate-50' 
          : isAnyNavigating
          ? 'opacity-70 cursor-wait pointer-events-none'
          : 'hover:shadow-xl hover:scale-[1.01] cursor-pointer'
      }`}
    >
      <div className="absolute top-5 end-5 flex items-center gap-2">
        {!isCompleted && unreadCount > 0 && (
          <div className="w-3 h-3 bg-red-500 rounded-full animate-pulse shadow-sm shadow-red-300" />
        )}
        {formattedDate && (
          <span className="text-[10px] text-slate-400 font-bold tracking-tight">
            {formattedDate}
          </span>
        )}
      </div>

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4 text-start">
          <div className={`w-14 h-14 rounded-2xl overflow-hidden flex items-center justify-center shrink-0 border ${isCompleted ? 'bg-slate-200 text-slate-500 border-slate-300' : 'bg-indigo-50 text-indigo-600 border-indigo-100'}`}>
            {chat.lawyerPhoto ? (
              <img src={chat.lawyerPhoto} alt={chat.lawyerName} className="w-full h-full object-cover" />
            ) : (
              <User size={28} />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-black text-slate-800 text-lg">
                {chat.lawyerName}
              </h3>
              <span className={`text-xs px-3 py-0.5 rounded-full font-bold ${isCompleted ? 'bg-slate-200 text-slate-600' : 'bg-emerald-50 text-emerald-600'}`}>
                {isCompleted ? t('مكتملة') : t('نشطة')}
              </span>
            </div>
                
            <p className="text-[11px] text-indigo-600 font-extrabold uppercase tracking-wide mt-0.5">
              {chat.subject || t('استشارة')}
            </p>

            <p className="text-[11px] text-slate-400 font-bold uppercase mt-0.5 line-clamp-1">
              {lastMessageText}
            </p>
          </div>
        </div>

        <div className={`w-10 h-10 rounded-full flex items-center justify-center transition-all shrink-0 ${
          isCompleted 
            ? 'bg-slate-100 text-slate-300' 
            : isNavigating
            ? 'bg-indigo-600 text-white'
            : 'bg-slate-50 text-slate-300 group-hover:bg-indigo-600 group-hover:text-white'
        }`}>
          {isNavigating ? (
            <Loader2 size={18} className="animate-spin" />
          ) : (
            <ArrowRight size={20} className="rtl:rotate-180" />
          )}
        </div>
      </div>
    </Card>
  );
};

export default function ClientChatsPage() {
  const { t, language } = useLanguage();
  const [chats, setChats] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [navigatingChatKey, setNavigatingChatKey] = useState<string | null>(null);
  const navLockRef = useRef(false);
  const router = useRouter();
  const currentUser = auth.currentUser;

  useEffect(() => {
    const fetchClientChats = async () => {
      if (!currentUser) return;
      try {
        const collectionsList = ['consultation_requests', 'emergency_lawyer', 'Lawyer_live'];
        let allChats: any[] = [];

        for (const colName of collectionsList) {
          const q = query(collection(db, colName), where("clientId", "==", currentUser.uid));
          const snapshot = await getDocs(q);
          
          for (const documentSnap of snapshot.docs) {
            const data = documentSnap.data();
            let lawyerName = data.assignedToName || t('محامي');
            let lawyerPhoto = data.assignedToPhoto || data.lawyerPhoto || null;

            if (data.assignedTo) {
              try {
                const lawyerDoc = await getDoc(doc(db, 'users', data.assignedTo));
                if (lawyerDoc.exists()) {
                  const lawyerData = lawyerDoc.data();
                  lawyerName = lawyerData.name || lawyerName;
                  lawyerPhoto = lawyerPhoto || lawyerData.photoURL || lawyerData.image || lawyerData.profileImage || null;
                }
              } catch (err) {
                console.error("Error fetching lawyer details:", err);
              }
            }

            const chatDate = data.createdAt?.toDate ? data.createdAt.toDate() : (data.createdAt ? new Date(data.createdAt) : new Date(0));

            allChats.push({
              id: documentSnap.id,
              collectionName: colName,
              lawyerName,
              lawyerPhoto,
              subject: data.subject || data.taskSubject || data.title || '',
              status: data.status || 'active',
              isRated: data.isRated || data.ratingDone || false,
              createdAt: chatDate,
              lastMessage: data.lastMessage || t('تم فتح الدردشة يمكنك البدء الآن')
            });
          }
        }

        allChats.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        setChats(allChats);
      } catch (error) {
        console.error("Error fetching client chats:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchClientChats();
  }, [currentUser, t]);

  const filteredChats = chats.filter(chat => {
    const lawyer = (chat.lawyerName || '').toLowerCase();
    const subject = (chat.subject || '').toLowerCase();
    const msg = (chat.lastMessage || '').toLowerCase();
    const queryStr = searchQuery.toLowerCase();
    return lawyer.includes(queryStr) || subject.includes(queryStr) || msg.includes(queryStr);
  });

  const handleOpenChat = (chat: any) => {
    const chatKey = `${chat.collectionName}_${chat.id}`;
    if (navLockRef.current || navigatingChatKey) return;
    navLockRef.current = true;
    setNavigatingChatKey(chatKey);
    router.push(`/chat/${chat.id}?col=${chat.collectionName}`);
  };

  if (loading) {
    return (
      <div className="h-screen w-screen fixed inset-0 flex items-center justify-center bg-slate-50 z-50">
        <Loader2 className="h-8 w-8 animate-spin text-black" />
      </div>
    );
  }

  return (
    <div className="fixed inset-0 h-screen w-screen bg-[#f8fafc] overflow-hidden flex flex-col pt-16 pb-4 px-4 sm:px-6 lg:px-8 z-10" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <div className="max-w-2xl mx-auto w-full h-full flex flex-col overflow-hidden space-y-4">
        
        {/* حاوية رئيسية ثابتة تضم الهيدر والبحث بدون أي فجوات علوية */}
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
              <div className="text-start">
                <h1 className="text-lg sm:text-xl font-black text-slate-800 tracking-tight">{t('الدردشة')}</h1>
                <p className="text-xs text-slate-400 font-bold uppercase tracking-widest mt-0.5">{t('دردش مع المحامي')}</p>
              </div>
            </div>

            <div className="bg-indigo-50 p-3 rounded-2xl text-indigo-600 flex-shrink-0">
              <MessageSquare size={24} />
            </div>
          </div>

          <div className="relative w-full">
            <span className="absolute inset-y-0 start-0 flex items-center ps-4 pointer-events-none text-slate-400">
              <Search size={20} />
            </span>
            <input 
              type="text"
              className="w-full py-3.5 ps-12 pe-4 bg-white rounded-2xl shadow-sm border border-slate-200 outline-none text-slate-800 placeholder-slate-400 font-bold text-sm focus:ring-2 focus:ring-indigo-500 transition-all text-start"
              placeholder={t('بحث')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        {/* حاوية الكروت المستقلة مع سكرول داخلي حصري */}
        <div className="flex-1 overflow-y-auto custom-scrollbar pr-1 pl-1 pb-6">
          {chats.length === 0 ? (
            <div className="bg-white p-12 rounded-[2.5rem] text-center border-2 border-dashed border-slate-200 my-auto">
              <MessageSquare className="mx-auto text-slate-300 mb-4" size={48} />
              <p className="text-slate-600 font-black text-lg">{t('لا توجد دردشات حالياً')}</p>
              <p className="text-slate-400 text-xs mt-1">{t('ستظهر الدردشات هنا فور قبول عرض المحامي و بدء الاستشارة')}</p>
            </div>
          ) : filteredChats.length === 0 ? (
            <div className="bg-white p-12 rounded-[2.5rem] text-center border-2 border-dashed border-slate-200 my-auto">
              <FileQuestion className="mx-auto text-slate-300 mb-4" size={48} />
              <p className="text-slate-600 font-black text-lg">{t('لا توجد نتائج لبحثك')}</p>
              <p className="text-slate-400 text-xs mt-1">{t('تأكد من كتابة اسم المحامي أو موضوع الاستشارة بشكل صحيح')}</p>
            </div>
          ) : (
            <div className="grid gap-3">
              {filteredChats.map((chat) => {
                const chatKey = `${chat.collectionName}_${chat.id}`;
                return (
                  <ClientChatCard 
                    key={chatKey} 
                    chat={chat}
                    isNavigating={navigatingChatKey === chatKey}
                    isAnyNavigating={Boolean(navigatingChatKey)}
                    onClick={() => handleOpenChat(chat)} 
                  />
                );
              })}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}