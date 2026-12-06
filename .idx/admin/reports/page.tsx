'use client';

import React, { useState } from 'react';
import {
  collection,
  query,
  where,
  runTransaction,
  doc,
  serverTimestamp,
  Timestamp,
  DocumentData,
} from 'firebase/firestore';
import { useUser, useFirestore, useCollection, useMemoFirebase } from '@/firebase';
import { Button } from '../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import { Badge } from '../../components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { toast } from '../../../app/hooks/use-toast';
import { Loader2, Inbox, CheckCircle, Hourglass } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { ar } from 'date-fns/locale';

type Report = {
  id: string;
  subject: string;
  details: string;
  status: 'new' | 'in_progress' | 'resolved';
  createdAt: Timestamp;
  reportingUserId: string;
  assignedAdminId?: string;
};

const ReportCard = ({
  report,
  onClaim,
  isClaiming,
}: {
  report: Report;
  onClaim: (reportId: string) => void;
  isClaiming: boolean;
}) => {
  const timeAgo = formatDistanceToNow(report.createdAt.toDate(), { addSuffix: true, locale: ar });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{report.subject}</CardTitle>
        <CardDescription>أرسل {timeAgo}</CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-sm">{report.details}</p>
      </CardContent>
      {report.status === 'new' && (
        <CardFooter>
          <Button onClick={() => onClaim(report.id)} disabled={isClaiming}>
            {isClaiming ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            استلام ومتابعة البلاغ
          </Button>
        </CardFooter>
      )}
    </Card>
  );
};

const ReportList = ({
  reports,
  isLoading,
  onClaim,
  isClaiming,
  emptyMessage,
}: {
  reports: DocumentData[] | null;
  isLoading: boolean;
  onClaim: (reportId: string) => void;
  isClaiming: boolean;
  emptyMessage: string;
}) => {
  if (isLoading) {
    return (
      <div className="space-y-4">
        {[1, 2].map((i) => (
          <Card key={i}>
            <CardHeader>
              <Skeleton className="h-6 w-3/4" />
              <Skeleton className="h-4 w-1/4 mt-2" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-full mt-2" />
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  if (!reports || reports.length === 0) {
    return (
      <div className="text-center py-16">
        <Inbox className="mx-auto h-12 w-12 text-muted-foreground" />
        <p className="mt-4 text-muted-foreground">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {(reports as Report[]).map((report) => (
        <ReportCard key={report.id} report={report} onClaim={onClaim} isClaiming={isClaiming} />
      ))}
    </div>
  );
};


export default function ReportsPage() {
  const { user } = useUser();
  const firestore = useFirestore();
  const [isClaiming, setIsClaiming] = useState(false);

  // Query for new, unassigned reports
  const newReportsQuery = useMemoFirebase(() =>
    query(collection(firestore, 'reports'), where('status', '==', 'new'))
  , [firestore]);

  // Query for reports assigned to the current admin
  const myReportsQuery = useMemoFirebase(() =>
    user ? query(collection(firestore, 'reports'), where('assignedAdminId', '==', user.uid)) : null
  , [firestore, user]);

  const { data: newReports, isLoading: isLoadingNew } = useCollection<Report>(newReportsQuery);
  const { data: myReports, isLoading: isLoadingMine } = useCollection<Report>(myReportsQuery);

  const handleClaimReport = async (reportId: string) => {
    if (!user) {
      toast({ variant: 'destructive', title: 'غير مصرح به', description: 'يجب أن تكون مديرًا لاستلام بلاغ.' });
      return;
    }
    setIsClaiming(true);

    try {
      const reportRef = doc(firestore, 'reports', reportId);
      await runTransaction(firestore, async (transaction) => {
        const reportDoc = await transaction.get(reportRef);
        if (!reportDoc.exists()) {
          throw 'لا وجود لهذا البلاغ!';
        }
        if (reportDoc.data().status !== 'new') {
          throw 'هذا البلاغ تم استلامه بواسطة مدير آخر.';
        }
        transaction.update(reportRef, {
          status: 'in_progress',
          assignedAdminId: user.uid,
        });
      });

      toast({
        title: 'تم استلام البلاغ',
        description: 'أصبح هذا البلاغ الآن في قائمة "بلاغاتي".',
      });
    } catch (error) {
      console.error('Error claiming report: ', error);
      toast({
        variant: 'destructive',
        title: 'حدث خطأ',
        description: typeof error === 'string' ? error : 'لم نتمكن من استلام البلاغ.',
      });
    } finally {
      setIsClaiming(false);
    }
  };

  return (
    <>
      <div className="container mx-auto p-4 sm:p-6 lg:p-8 pt-20">
        <div className="mb-6 text-center">
          <h1 className="text-3xl font-headline">مراجعة البلاغات</h1>
          <p className="text-muted-foreground mt-2">
            متابعة وحل المشاكل التي يبلغ عنها المستخدمون.
          </p>
        </div>

        <Tabs defaultValue="new" className="w-full">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="new">
              <Inbox className="ml-2 h-4 w-4" />
              البلاغات الجديدة
              {newReports && newReports.length > 0 && (
                  <Badge variant="secondary" className="mr-2">{newReports.length}</Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="mine">
              <Hourglass className="ml-2 h-4 w-4" />
              بلاغاتي
            </TabsTrigger>
          </TabsList>
          <TabsContent value="new" className="mt-6">
            <ReportList
              reports={newReports}
              isLoading={isLoadingNew}
              onClaim={handleClaimReport}
              isClaiming={isClaiming}
              emptyMessage="لا توجد بلاغات جديدة في الوقت الحالي."
            />
          </TabsContent>
          <TabsContent value="mine" className="mt-6">
            <ReportList
              reports={myReports}
              isLoading={isLoadingMine}
              onClaim={() => {}} // No claim action needed here
              isClaiming={false}
              emptyMessage="ليس لديك أي بلاغات معينة لك."
            />
          </TabsContent>
        </Tabs>
      </div>
    </>
  );
}
