'use client';

import { useMemo } from 'react';
import { collection, DocumentData } from 'firebase/firestore';
import { useFirestore, useCollection, useMemoFirebase } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import { Users, Briefcase, MessageSquare, Loader2, CheckCircle, Hourglass, Banknote } from 'lucide-react';

const StatCard = ({ title, value, icon, isLoading }: { title: string; value: number; icon: React.ReactNode; isLoading: boolean }) => (
  <Card>
    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
      <CardTitle className="text-sm font-medium">{title}</CardTitle>
      {icon}
    </CardHeader>
    <CardContent>
      {isLoading ? (
        <Skeleton className="h-8 w-1/2" />
      ) : (
        <div className="text-2xl font-bold">{value.toLocaleString()}</div>
      )}
    </CardContent>
  </Card>
);

const COLORS = ['#2962FF', '#D8E2FF', '#9147FF', '#FFC107', '#4CAF50'];

export default function StatisticsPage() {
  const firestore = useFirestore();

  const usersQuery = useMemoFirebase(() => collection(firestore, 'users'), [firestore]);
  const casesQuery = useMemoFirebase(() => collection(firestore, 'case_requests'), [firestore]);
  const consultationsQuery = useMemoFirebase(() => collection(firestore, 'consultation_requests'), [firestore]);
  const tasksQuery = useMemoFirebase(() => collection(firestore, 'tasks'), [firestore]);
  const paymentsQuery = useMemoFirebase(() => collection(firestore, 'payments'), [firestore]);

  const { data: users, isLoading: isLoadingUsers } = useCollection(usersQuery);
  const { data: cases, isLoading: isLoadingCases } = useCollection(casesQuery);
  const { data: consultations, isLoading: isLoadingConsultations } = useCollection(consultationsQuery);
  const { data: tasks, isLoading: isLoadingTasks } = useCollection(tasksQuery);
  const { data: payments, isLoading: isLoadingPayments } = useCollection(paymentsQuery);

  const stats = useMemo(() => {
    const lawyerCount = users?.filter(u => u.userType === 'lawyer').length || 0;
    const clientCount = users?.filter(u => u.userType === 'client').length || 0;
    const completedTasks = tasks?.filter(t => t.status === 'completed').length || 0;
    const ongoingTasks = tasks?.filter(t => t.status === 'accepted').length || 0;
    
    return {
      totalUsers: users?.length || 0,
      lawyerCount,
      clientCount,
      completedTasks,
      ongoingTasks,
      totalTransactions: payments?.length || 0,
    };
  }, [users, tasks, payments]);
  
  const userTypeData = [
    { name: 'محامين', value: stats.lawyerCount },
    { name: 'عملاء', value: stats.clientCount },
  ];

  const requestsByStatus = useMemo(() => {
    const allRequests = [...(cases || []), ...(consultations || [])];
    const statusCounts = allRequests.reduce((acc, req) => {
      const status = req.status || 'غير محدد';
      acc[status] = (acc[status] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);

    return Object.entries(statusCounts).map(([name, value]) => ({ name, value }));
  }, [cases, consultations]);

  const isLoading = isLoadingUsers || isLoadingCases || isLoadingConsultations || isLoadingTasks || isLoadingPayments;

  return (
    <>
      <div className="container mx-auto p-4 sm:p-6 lg:p-8 pt-20">
        <div className="mb-8 text-center">
          <h1 className="text-3xl font-headline">تقارير وإحصائيات المنصة</h1>
          <p className="text-muted-foreground mt-2">
            نظرة عامة على أداء ونشاط التطبيق.
          </p>
        </div>

        {isLoading && (
            <div className="flex justify-center items-center py-10">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
                <p className="mr-4">جاري تحميل البيانات...</p>
            </div>
        )}

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <StatCard title="إجمالي المستخدمين" value={stats.totalUsers} icon={<Users className="h-4 w-4 text-muted-foreground" />} isLoading={isLoadingUsers} />
          <StatCard title="المهام المكتملة" value={stats.completedTasks} icon={<CheckCircle className="h-4 w-4 text-muted-foreground" />} isLoading={isLoadingTasks} />
          <StatCard title="المهام قيد التنفيذ" value={stats.ongoingTasks} icon={<Hourglass className="h-4 w-4 text-muted-foreground" />} isLoading={isLoadingTasks} />
          <StatCard title="عدد المعاملات المالية" value={stats.totalTransactions} icon={<Banknote className="h-4 w-4 text-muted-foreground" />} isLoading={isLoadingPayments} />
          <StatCard title="عدد العمولات المحصلة" value={stats.totalTransactions} icon={<Banknote className="h-4 w-4 text-muted-foreground" />} isLoading={isLoadingPayments} />
        </div>

        <div className="grid gap-8 md:grid-cols-2 mt-8">
            <Card>
                <CardHeader>
                    <CardTitle>توزيع المستخدمين</CardTitle>
                    <CardDescription>نسبة المحامين إلى العملاء في المنصة.</CardDescription>
                </CardHeader>
                <CardContent>
                    <ResponsiveContainer width="100%" height={300}>
                        <PieChart>
                        <Pie data={userTypeData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={80} label>
                             {userTypeData.map((entry, index) => (
                                <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                            ))}
                        </Pie>
                        <Tooltip />
                        <Legend />
                        </PieChart>
                    </ResponsiveContainer>
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle>حالة الطلبات</CardTitle>
                    <CardDescription>توزيع القضايا والاستشارات حسب حالتها.</CardDescription>
                </CardHeader>
                <CardContent>
                    <ResponsiveContainer width="100%" height={300}>
                        <BarChart data={requestsByStatus}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="name" />
                        <YAxis allowDecimals={false} />
                        <Tooltip />
                        <Legend />
                        <Bar dataKey="value" fill="#8884d8" name="عدد الطلبات" />
                        </BarChart>
                    </ResponsiveContainer>
                </CardContent>
            </Card>
        </div>
      </div>
    </>
  );
}
