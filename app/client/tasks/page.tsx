'use client';

import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { auth, db } from '@/lib/firebase';
import { collection, query, where, onSnapshot, orderBy } from 'firebase/firestore';
import { onAuthStateChanged, User } from 'firebase/auth';
import { Badge } from '@/components/ui/badge';
import { MessageSquare, Loader2, ChevronDown, ChevronUp, Tag, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/components/language-switcher';

const TaskItemCard = ({
  id,
  title,
  description,
  status,
  type,
  offersCount,
  onViewOffers,
}: {
  id: string;
  title: string;
  description: string;
  status: string;
  type: 'consultation' ;
  targetId?: string;
  offersCount?: number;
  onViewOffers?: () => void;
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const router = useRouter();
  const { t, language } = useLanguage();

  return (
    <Card className="hover:shadow-md transition-all duration-300 mb-4 rounded-[1.5rem] border border-slate-100 bg-white overflow-hidden">
      <CardHeader className="p-4 sm:p-5 pb-2">
        <div className={`flex justify-between items-start gap-3 ${language === 'ar' ? 'text-right' : 'text-left'}`} dir={language === 'ar' ? 'rtl' : 'ltr'}>
          <div className="flex-1 min-w-0 cursor-pointer" onClick={() => router.push(`/client/tasks/${id}`)}>
            <CardTitle className="text-sm sm:text-base font-black text-slate-800 truncate mb-1">
              {title}
            </CardTitle>
            <div 
              className={`text-xs text-slate-500 font-bold leading-relaxed break-all ${
                !isExpanded ? 'line-clamp-2 max-h-[2.5rem] overflow-hidden' : ''
              }`}
            >
              {description}
            </div>
          </div>

          <div className={`flex flex-col ${language === 'ar' ? 'items-end' : 'items-start'} gap-1.5 shrink-0`}>
          <Badge 
  variant="secondary" 
  className={`capitalize text-[10px] font-extrabold px-2.5 py-0.5 rounded-full ${
    status === 'completed' 
      ? 'bg-emerald-50 text-emerald-600 border border-emerald-100' 
      : status === 'active' 
      ? 'bg-blue-50 text-blue-600 border border-blue-100' 
      : status === 'pending' 
      ? 'bg-amber-50 text-amber-600 border border-amber-100' 
      : status === 'quoted' 
      ? 'bg-indigo-50 text-indigo-600 border border-indigo-100' 
      : status === 'assigned' 
      ? 'bg-purple-50 text-purple-600 border border-purple-100' 
      : 'bg-slate-100 text-slate-700'
  }`}
>
  {status === 'quoted' 
    ? t('تم الحفظ') 
    : status === 'active' 
    ? t('نشطة') 
    : status === 'pending' 
    ? t('العروض') 
    : status === 'completed' 
    ? t('✓ مكتملة') 
    : status === 'assigned' 
    ? t('تم تعيين محامي') 
    : t(status || 'قيد المعالجة')}
</Badge>
            {type === 'consultation' && (
              <div className="flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-lg text-purple-700 bg-purple-50 font-black">
                <MessageSquare className="w-3 h-3" />
                <span>{t('استشارة')}</span>
              </div>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-4 sm:p-5 pt-0" dir={language === 'ar' ? 'rtl' : 'ltr'}>
  <div className="flex flex-wrap justify-between items-center gap-3 pt-3 border-t border-slate-50 mt-2">
    {/* زر العروض يظهر فقط إذا كانت الحالة pending */}
    <div className="flex items-center gap-3">
      {onViewOffers && status === 'pending' && (
        <Button 
          size="sm" 
          variant="outline" 
          onClick={onViewOffers}
          className="relative h-8 rounded-xl text-xs font-bold gap-1.5 border-indigo-200 text-indigo-600 hover:bg-indigo-50"
        >
          {offersCount && offersCount > 0 ? (
            <span className={`absolute -top-1 ${language === 'ar' ? '-right-1' : '-left-1'} w-2.5 h-2.5 bg-red-500 rounded-full border-2 border-white animate-pulse`} />
          ) : null}
          <Tag className="w-3 h-3" />
          <span>{t('العروض')} ({offersCount || 0})</span>
        </Button>
      )}
    </div>

    <div className="flex items-center gap-2">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setIsExpanded(!isExpanded)}
        className="h-8 px-2.5 text-slate-400 hover:text-slate-600 rounded-xl text-xs font-bold gap-1"
      >
        <span>{isExpanded ? t('إخفاء') : t('المزيد')}</span>
        {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
      </Button>
    </div>
  </div>
</CardContent>
    </Card>
  );
};

export default function ClientTasksPage() {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [tasks, setTasks] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const { t, language } = useLanguage();
  const router = useRouter();

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, async (currentUser) => {
      if (currentUser) {
        setUser(currentUser);
        
        const consultQuery = query(
          collection(db, 'consultation_requests'), 
          where('clientId', '==', currentUser.uid), // <--- ضفنا الفاصلة هنا
          orderBy("createdAt", "desc")
        );

        const unsubConsult = onSnapshot(consultQuery, (snapshot) => {
          const consultList = snapshot.docs.map(doc => ({ 
            id: doc.id, 
            type: 'consultation', 
            ...doc.data() 
          }));
          
          setTasks(consultList);
          setIsLoading(false);
        });

        // تنظيف الاستماع عند مغادرة المكون
        return () => {
          unsubConsult();
        };
      } else {
        setUser(null);
        setTasks([]);
        setIsLoading(false);
      }
    });

    return () => unsubscribeAuth();
  }, [router]);
  
  // تصفية المهمات بناءً على نص البحث
  const filteredTasks = tasks.filter((item) => {
    const title = item.subject || item.situationDescription || '';
    const description = item.summary || item.situationDescription || '';
    return (
      title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      description.toLowerCase().includes(searchQuery.toLowerCase())
    );
  });

  if (isLoading) {
    return (
      <div className="h-screen flex items-center justify-center bg-slate-50">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-black"></div>
    </div>

    );
  }

  return (
    <div className="container mx-auto px-3.5 sm:p-6 lg:p-8 pt-4 max-w-xl font-sans" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      {/* هيدر الصفحة مع الشعار بجانب العنوان وشريط البحث المصغر */}
      <div className="mb-4 sm:mb-6 bg-white p-4 sm:p-5 rounded-[2rem] sm:rounded-[2.5rem] shadow-sm border border-slate-100">
        <div className={`flex items-center gap-3 mb-3.5 ${language === 'ar' ? 'text-right' : 'text-left'}`}>
          {/* الشعار المحبب المعتمد */}
          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl overflow-hidden shadow-md bg-black border border-slate-900 p-0 flex items-center justify-center flex-shrink-0">
            <img 
              src="/logo.jpg" 
              alt="LawyerLive Logo" 
              className="w-full h-full object-contain" 
            />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-base sm:text-lg font-black text-slate-800">{t('سجل المهمات والاستشارات')}</h1>
            <p className="text-slate-400 text-xs font-bold mt-0.5">{t('تابع طلباتك واستشاراتك القانونية بكل سلاسة')}</p>
          </div>
        </div>

        {/* شريط البحث المصغر والفعلي */}
        <div className="relative max-w-sm mx-auto">
          <Search className={`absolute top-1/2 -translate-y-1/2 ${language === 'ar' ? 'right-3' : 'left-3'} w-4 h-4 text-slate-400`} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('بحث')}
            className={`w-full h-9 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all ${
              language === 'ar' ? 'pr-9 pl-3 text-right' : 'pl-9 pr-3 text-left'
            }`}
          />
        </div>
      </div>
      <div className="space-y-3">
        {filteredTasks.length > 0 ? (
          filteredTasks.map(item => (
            <TaskItemCard 
              key={item.id} 
              id={item.id}
              title={item.subject || item.situationDescription || t('طلب استشارة')} 
description={item.summary || item.situationDescription || t('لا توجد تفاصيل إضافية مسجلة')} 
              status={item.status || 'pending'} 
              type={item.type} 
              targetId={item.assignedTo || item.lawyerId}
              offersCount={item.offersCount || item.offers?.length || 0}
              onViewOffers={() => router.push(`/client/tasks/${item.id}`)}
            />
          ))
        ) : (
          <div className="bg-white p-12 rounded-[2rem] text-center shadow-sm border border-slate-100">
            <p className="text-slate-400 font-bold text-xs">{t('لا توجد مهمات أو استشارات مسجلة حالياً')}</p>
          </div>
        )}
      </div>
    </div>
  );
}
