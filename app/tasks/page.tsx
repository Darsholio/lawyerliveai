'use client';

import React, { useState, useEffect } from 'react';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { auth, db } from '@/lib/firebase';
import { collection, query, where, getDocs, doc, getDoc, DocumentData } from 'firebase/firestore';
import { onAuthStateChanged, User } from 'firebase/auth';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Briefcase, MessageSquare, Handshake, Loader2, Phone } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';

// التنسيق الخاص بكل نوع
const TaskItemCard = ({
  title,
  description,
  status,
  amount,
  type,
  targetId, // الـ ID للطرف الآخر لجلب رقمه
}: {
  title: string;
  description: string;
  status: string;
  amount: number;
  type: 'task' | 'case' | 'consultation';
  targetId?: string;
}) => {
  const [phone, setPhone] = useState<string>('');
  const typeDetails = {
    task: { icon: Handshake, label: 'مهمة من زميل', color: 'bg-sky-500' },
    case: { icon: Briefcase, label: 'طلب قضية', color: 'bg-green-500' },
    consultation: {
      icon: MessageSquare,
      label: 'طلب استشارة',
      color: 'bg-purple-500',
    },
  };

  useEffect(() => {
    // إذا كانت الحالة مقبولة، اذهب لجلب رقم الهاتف من جدول المستخدمين
    if ((status === 'accepted' || status === 'مقبول') && targetId) {
      getDoc(doc(db, 'users', targetId)).then((snap) => {
        if (snap.exists()) {
          setPhone(snap.data().phoneNumber || '');
        }
      });
    }
  }, [status, targetId]);

  const Icon = typeDetails[type].icon;
  const isAccepted = status === 'accepted' || status === 'مقبول';

  return (
    <Card className="hover:shadow-md transition-shadow mb-4">
      <CardHeader>
        <div className="flex justify-between items-start text-right" dir="rtl">
          <div>
            <CardTitle className="text-lg mb-1">{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </div>
          <div className="flex flex-col items-end gap-2">
            <Badge variant="secondary" className="capitalize">
              {status}
            </Badge>
            <div className={`flex items-center gap-1 text-xs p-1 rounded-md text-white ${typeDetails[type].color}`}>
              <Icon className="w-3 h-3" />
              <span>{typeDetails[type].label}</span>
            </div>
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex justify-between items-center" dir="rtl">
        <div>
          <p className="text-sm font-bold text-primary">
            {amount ? `${amount.toLocaleString()} جنيه` : 'لم يحدد السعر'}
          </p>
          {isAccepted && phone && (
            <div className="mt-2 flex items-center gap-2 text-green-600 font-bold">
              <Phone className="w-4 h-4" />
              <a href={`tel:${phone}`} className="text-sm hover:underline">{phone}</a>
            </div>
          )}
        </div>
        {isAccepted && phone && (
          <Button size="sm" variant="outline" className="gap-2 border-green-500 text-green-600" asChild>
            <a href={`tel:${phone}`}>
              اتصال
              <Phone className="w-4 h-4" />
            </a>
          </Button>
        )}
      </CardContent>
    </Card>
  );
};

export default function UnifiedTasksPage() {
  const [user, setUser] = useState<User | null>(null);
  const [userType, setUserType] = useState<'lawyer' | 'client' | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [data, setData] = useState<{
    cases: any[],
    consultations: any[],
    tasks: any[]
  }>({ cases: [], consultations: [], tasks: [] });

  const router = useRouter();

  // 1. التأكد من حالة المستخدم ونوعه
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (currentUser) {
        setUser(currentUser);
        const userDoc = await getDoc(doc(db, 'users', currentUser.uid));
        if (userDoc.exists()) {
          const uType = userDoc.data().userType;
          setUserType(uType);
          fetchAppData(currentUser.uid, uType);
        } else {
          router.push('/');
        }
      } else {
        router.push('/login');
      }
    });
    return () => unsubscribe();
  }, [router]);

  // 2. جلب البيانات لكل قسم بشكل يدوي بديل لـ useCollection
  const fetchAppData = async (uid: string, type: 'lawyer' | 'client') => {
    setIsLoading(true);
    try {
      const isLawyer = type === 'lawyer';
      const fieldToMatch = isLawyer ? 'lawyerId' : 'clientId';

      
      // جلب الاستشارات
      const consultSnap = await getDocs(query(collection(db, 'consultation_requests'), where(fieldToMatch, '==', uid)));
      const consultList = consultSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));

      // جلب المهمات (للمحامين فقط)
      let tasksList: any[] = [];
      if (isLawyer) {
        const tasksSnap = await getDocs(query(collection(db, 'tasks'), where('assignedLawyerId', '==', uid)));
        const requestedTasksSnap = await getDocs(query(collection(db, 'tasks'), where('requesterId', '==', uid)));
        
        const combinedTasks = [...tasksSnap.docs, ...requestedTasksSnap.docs];
        const uniqueTasks = Array.from(new Map(combinedTasks.map(d => [d.id, d])).values());
        tasksList = uniqueTasks.map(doc => ({ id: doc.id, ...doc.data() }));
      }

      setData({ cases: [], consultations: consultList, tasks: tasksList });
    } catch (error) {
      console.error("Error fetching tasks:", error);
    } finally {
      setIsLoading(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  const isLawyer = userType === 'lawyer';

  return (
    <div className="container mx-auto p-4 sm:p-6 lg:p-8 pt-20">
      <div className="mb-6 text-center">
        <h1 className="text-3xl font-headline">سجل الأعمال</h1>
        <p className="text-muted-foreground mt-2">تابع جميع مهماتك وقضاياك واستشاراتك من هنا.</p>
      </div>

      <Tabs defaultValue="cases" className="w-full">
        <TabsList className={`grid w-full ${isLawyer ? 'grid-cols-3' : 'grid-cols-2'}`}>
          <TabsTrigger value="cases">
            <Briefcase className="ml-2 h-4 w-4" /> قضايا
          </TabsTrigger>
          <TabsTrigger value="consultations">
            <MessageSquare className="ml-2 h-4 w-4" /> استشارات
          </TabsTrigger>
          {isLawyer && (
            <TabsTrigger value="other">
              <Handshake className="ml-2 h-4 w-4" /> أعمال أخرى
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="cases" className="mt-6">
          {data.cases.length > 0 ? data.cases.map(item => (
            <TaskItemCard 
              key={item.id} 
              title={item.caseSubject || 'طلب قضية'} 
              description={item.caseDescription} 
              status={item.status} 
              amount={0} 
              type="case" 
              targetId={isLawyer ? item.clientId : item.lawyerId}
            />
          )) : <p className="text-center text-muted-foreground py-8">لا توجد قضايا حالياً.</p>}
        </TabsContent>

        <TabsContent value="consultations" className="mt-6">
            {data.consultations.length > 0 ? data.consultations.map(item => (
            <TaskItemCard 
              key={item.id} 
              title={item.subject || 'استشارة قانونية'} 
              description={item.summary} 
              status={item.status} 
              amount={item.fee} 
              type="consultation" 
              targetId={isLawyer ? item.clientId : item.lawyerId}
            />
          )) : <p className="text-center text-muted-foreground py-8">لا توجد استشارات حالياً.</p>}
        </TabsContent>

        {isLawyer && (
          <TabsContent value="other" className="mt-6">
              {data.tasks.length > 0 ? data.tasks.map(item => (
              <TaskItemCard 
                key={item.id} 
                title="مهمة عمل" 
                description={item.description} 
                status={item.status} 
                amount={item.price} 
                type="task" 
                targetId={item.requesterId === user?.uid ? item.assignedLawyerId : item.requesterId}
              />
            )) : <p className="text-center text-muted-foreground py-8">لا توجد مهمات عمل من زملاء.</p>}
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}