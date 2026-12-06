'use client';

import { auth, db } from '@/lib/firebase';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Briefcase, UserCog, Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Logo } from '@/components/logo';
import { useState, useEffect } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';

// القائمة المعتمدة للمستشارين القانونيين (أنت وفريقك الخاص)
const legalConsultantIdentifiers = [
  'mostafanagi1987@gmail.com',
  'mostafa.nagi123@gmail.com',
  '01007670021',
  '01143322570',
  '01110411009',
];

export default function RoleSelectorPage() {
  const router = useRouter();
  const [user, setUser] = useState<any>(null);
  const [isUserLoading, setIsUserLoading] = useState(true);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);

  // مراقبة حالة الجلسة
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setIsUserLoading(false);
    });
    return () => unsubscribe();
  }, []);

  // فحص الصلاحيات الأمنية فور الدخول
  useEffect(() => {
    const checkAuthorization = async () => {
      if (isUserLoading) return;

      if (!user) {
        router.push('/login');
        return;
      }

      const userDocRef = doc(db, 'users', user.uid);
      const userDocSnap = await getDoc(userDocRef);

      if (userDocSnap.exists()) {
        const userData = userDocSnap.data();
        const userEmail = userData.email || '';
        const userPhone = userData.phoneNumber || '';

        // التحقق من وجود الإيميل أو الهاتف في القائمة البيضاء
        if (
          legalConsultantIdentifiers.includes(userEmail) ||
          legalConsultantIdentifiers.includes(userPhone)
        ) {
          setIsAuthorized(true);
        } else {
          router.push('/'); // لو مش مستشار يرجعه للرئيسية
        }
      } else {
        router.push('/');
      }
      setIsCheckingAuth(false);
    };

    checkAuthorization();
  }, [user, isUserLoading, router]);

  const handleRoleSelection = (role: 'lawyer' | 'consultant') => {
    if (role === 'lawyer') {
      router.push('/lawyer/dashboard'); // مسار المحامي العادي
    } else if (role === 'consultant' && isAuthorized) {
      router.push('/legal-consultant/dashboard'); // مسار الإدارة والمستشار
    }
  };

  // شاشة التحميل أثناء فحص الصلاحيات
  if (isCheckingAuth || !isAuthorized) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-muted">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
      </div>
    );
  }

  return (
    <div className="flex items-center justify-center min-h-screen bg-muted p-4" dir="rtl">
      <Card className="w-full max-w-lg text-center shadow-2xl rounded-[2.5rem] border-none">
        <CardHeader className="space-y-4">
          <div className="mx-auto">
            <Logo />
          </div>
          <CardTitle className="text-3xl font-black text-slate-800">اختر وضع العمل</CardTitle>
          <CardDescription className="text-slate-500 font-bold">
            أهلاً بك يا {user?.displayName?.split(' ')[0] || 'سيادة المستشار'}! اختر الواجهة التي تود إدارتها الآن.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid sm:grid-cols-2 gap-6 p-8">
          {/* خيار المحامي */}
          <Button
            variant="outline"
            size="lg"
            className="w-full p-8 flex flex-col h-auto rounded-[2rem] border-2 border-slate-100 hover:border-indigo-200 hover:bg-indigo-50/50 transition-all group"
            onClick={() => handleRoleSelection('lawyer')}
          >
            <Briefcase className="mb-4 h-10 w-10 text-slate-400 group-hover:text-indigo-600 transition-colors" />
            <p className="text-lg font-black text-slate-700">المحامي</p>
            <p className="text-xs font-bold text-slate-400 mt-2">
              لوحة تحكم العمليات اليومية.
            </p>
          </Button>

          {/* خيار المستشار القانوني */}
          <Button
            variant="default"
            size="lg"
            className="w-full p-8 flex flex-col h-auto rounded-[2rem] bg-slate-900 hover:bg-indigo-600 shadow-xl shadow-slate-200 transition-all group"
            onClick={() => handleRoleSelection('consultant')}
          >
            <UserCog className="mb-4 h-10 w-10 text-white" />
            <p className="text-lg font-black text-white">المستشار</p>
            <p className="text-xs font-bold text-indigo-100 mt-2">
              صلاحيات الإدارة والرقابة الكاملة.
            </p>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}