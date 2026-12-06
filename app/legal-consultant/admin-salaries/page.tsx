'use client';

import React, { useState, useEffect } from 'react';
import { collection, getDocs, doc, getDoc, updateDoc } from 'firebase/firestore';
import { useUser, useFirestore } from '@/app/firebase/provider';
import { useRouter } from 'next/navigation';

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { Loader2, ShieldAlert, Timer, Search } from 'lucide-react';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/app/hooks/use-toast';
import { useLanguage } from '@/components/language-switcher';

const legalConsultantIdentifiers = [
  'XHRJQedcrcVNpSHGCwUWiCwlQdq2', 
];

type AdminUser = {
  id: string;
  firstName: string;
  lastName: string;
  phoneNumber?: string;
  nationalId?: string;
  totalSeconds: number;
  hourlyRate: number;
};

const formatDuration = (seconds: number) => {
    const h = Math.floor(seconds / 3600).toString().padStart(2, '0');
    const m = Math.floor((seconds % 3600) / 60).toString().padStart(2, '0');
    const s = Math.floor(seconds % 60).toString().padStart(2, '0');
    return `${h}:${m}:${s}`;
};

export default function AdminSalariesPage() {
  const { user, isUserLoading } = useUser();
  const firestore = useFirestore();
  const router = useRouter();
  const { toast } = useToast();
  const { t, language } = useLanguage();

  const [isLoadingPage, setIsLoadingPage] = useState(true);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [isLoadingAdmins, setIsLoadingAdmins] = useState(true);
  
  const [selectedAdmin, setSelectedAdmin] = useState<AdminUser | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  // States for Search, Selection & Bulk Rate Update
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedAdminIds, setSelectedAdminIds] = useState<string[]>([]);
  const [bulkRate, setBulkRate] = useState<string>('');
  const [isUpdatingBulk, setIsUpdatingBulk] = useState(false);

  useEffect(() => {
    const checkAuth = async () => {
      if (isUserLoading) return;
      if (!user) {
        router.push('/login');
        return;
      }

      try {
        // السماح المباشر للـ Super Admin بدون انتظار قراءة الوثيقة إذا لزم الأمر
        if (user.uid === 'XHRJQedcrcVNpSHGCwUWiCwlQdq2') {
          setIsAuthorized(true);
          setIsLoadingPage(false);
          return;
        }

        const userDocRef = doc(firestore, 'users', user.uid);
        const userDocSnap = await getDoc(userDocRef);

        if (userDocSnap.exists()) {
          const userData = userDocSnap.data();
          const isConsultant = legalConsultantIdentifiers.includes(userData.email) || legalConsultantIdentifiers.includes(userData.phoneNumber);
          
          if (isConsultant || userData.userType === 'admin') {
              setIsAuthorized(true);
          }
        }
      } catch (error) {
        console.error("Auth check failed:", error);
        setIsAuthorized(false);
      } finally {
        setIsLoadingPage(false);
      }
    };

    checkAuth();
  }, [user, isUserLoading, firestore, router]);

  useEffect(() => {
    // شرط قاطع لعدم بدء جلب الأدمين إلا لو المستخدم مسجل ومتأكدين من صلاحيته
    if (!isAuthorized || !user || isUserLoading) return;

    const fetchAdminsAndSalaries = async () => {
      try {
        setIsLoadingAdmins(true);
        const usersSnap = await getDocs(collection(firestore, 'users'));

        const adminsList: AdminUser[] = [];

        for (const userDoc of usersSnap.docs) {
          const adminData = userDoc.data();
          const adminId = userDoc.id;

          const isAdmin = adminData.userType === 'admin' || 
                          legalConsultantIdentifiers.includes(adminData.email) || 
                          legalConsultantIdentifiers.includes(adminData.phoneNumber) ||
                          adminId === 'XHRJQedcrcVNpSHGCwUWiCwlQdq2';

          if (isAdmin) {
            let totalSecs = 0;
            try {
              const salaryColRef = collection(firestore, 'users', adminId, 'adminSalaryCount');
              const salarySnap = await getDocs(salaryColRef);

              salarySnap.forEach((docItem) => {
                const sData = docItem.data();
                const h = Number(sData.activeHours) || 0;
                const m = Number(sData.activeMinutes) || 0;
                const s = Number(sData.activeSeconds) || 0;
                
                const calculatedSecs = (h * 3600) + (m * 60) + s;
                totalSecs += calculatedSecs;
              });
            } catch (err) {
              console.error(`Error reading salary subcollection for ${adminId}:`, err);
            }

            adminsList.push({
              id: adminId,
              firstName: adminData.firstName || adminData.name || adminData.fullName || 'مدير',
              lastName: adminData.lastName || '',
              phoneNumber: adminData.phoneNumber || 'غير متوفر',
              nationalId: adminData.nationalId || 'غير متوفر',
              totalSeconds: totalSecs,
              hourlyRate: Number(adminData.hourlyRate) || 50,
            });
          }
        }

        setAdmins(adminsList);
      } catch (error) {
        console.error("Error fetching admins salaries:", error);
      } finally {
        setIsLoadingAdmins(false);
      }
    };

    fetchAdminsAndSalaries();
  }, [isAuthorized, user, isUserLoading, firestore]);

  // تحديث سعر الساعة وحفظه في وثيقة المستخدم بـ Firestore فوراً
  const handleRateChange = async (id: string, newRate: number) => {
    setAdmins(prev => prev.map(adm => adm.id === id ? { ...adm, hourlyRate: newRate } : adm));
    try {
      const userDocRef = doc(firestore, 'users', id);
      await updateDoc(userDocRef, { hourlyRate: newRate });
    } catch (error) {
      console.error("Error updating hourly rate in Firestore:", error);
      toast({ title: "فشل حفظ سعر الساعة في قاعدة البيانات", variant: "destructive" });
    }
  };

  const toggleSelectAdmin = (id: string) => {
    setSelectedAdminIds(prev => 
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (selectedAdminIds.length === filteredAdmins.length) {
      setSelectedAdminIds([]);
    } else {
      setSelectedAdminIds(filteredAdmins.map(adm => adm.id));
    }
  };

  const applyBulkRate = async () => {
    const rateNum = parseFloat(bulkRate);
    if (isNaN(rateNum) || selectedAdminIds.length === 0) return;

    setIsUpdatingBulk(true);
    try {
      const updatePromises = selectedAdminIds.map(async (id) => {
        const userDocRef = doc(firestore, 'users', id);
        await updateDoc(userDocRef, { hourlyRate: rateNum });
      });

      await Promise.all(updatePromises);

      setAdmins(prev => prev.map(adm => 
        selectedAdminIds.includes(adm.id) ? { ...adm, hourlyRate: rateNum } : adm
      ));

      toast({ title: `تم تحديث سعر الساعة بنجاح لـ ${selectedAdminIds.length} من المديرين` });
      setBulkRate('');
      setSelectedAdminIds([]);
    } catch (error) {
      console.error("Error applying bulk rate:", error);
      toast({ title: "حدث خطأ أثناء التحديث الجماعي", variant: "destructive" });
    } finally {
      setIsUpdatingBulk(false);
    }
  };

  const handleOpenAdminDetails = (admin: AdminUser) => {
    setSelectedAdmin(admin);
    setIsDialogOpen(true);
  };

  const filteredAdmins = admins.filter(admin => {
    const fullName = `${admin.firstName} ${admin.lastName}`.toLowerCase();
    const phone = admin.phoneNumber || '';
    const queryStr = searchTerm.toLowerCase();
    return fullName.includes(queryStr) || phone.includes(queryStr);
  });

  if (isLoadingPage || isUserLoading || !user) {
    return (
      <div className="h-screen flex items-center justify-center bg-slate-50">
  <div className="animate-spin rounded-full h-8 w-8 border-2 border-slate-300 border-t-black-600"></div>
</div>
    );
  }

  if (!isAuthorized) {
    return (
       <div className="flex items-center justify-center min-h-screen bg-muted p-4">
            <Alert variant="destructive" className="max-w-lg">
                <ShieldAlert className="h-4 w-4" />
                <AlertTitle>غير مصرح بالدخول</AlertTitle>
                <AlertDescription>
                    ليس لديك الصلاحية للوصول إلى هذه الصفحة
                </AlertDescription>
            </Alert>
        </div>
    );
  }

  return (
    <div className="container mx-auto p-4 sm:p-6 lg:p-8 pt-20" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <Card className="shadow-sm border-slate-100 rounded-3xl">
        <CardHeader className="space-y-4">
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl overflow-hidden shadow-md bg-black border border-slate-900 flex items-center justify-center flex-shrink-0">
                <img 
                  src="/logo.jpg" 
                  alt="LawyerLiveAI Logo" 
                  className="w-full h-full object-contain" 
                />
              </div>
              <div>
                <CardTitle className="font-headline text-2xl font-black text-slate-900 self-start text-start">
                    {t('أجور المديرين')}
                </CardTitle>
                <CardDescription className="text-xs text-slate-500 font-bold mt-1">
                  {t('تحكم في مستحقات فريق الإدارة بناءً على ساعات العمل المسجلة وتحديث الأجور')}
                </CardDescription>
              </div>
            </div>

            <div className="relative w-full sm:w-80 pt-1">
              <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input 
                placeholder={t('بحث')} 
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pr-9 h-10 rounded-2xl bg-slate-50 border-slate-200 text-xs font-bold w-full"
              />
            </div>
          </div>

          {selectedAdminIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 bg-blue-50/70 p-3 rounded-2xl border border-blue-100 animate-in fade-in duration-200">
              <span className="text-xs font-black text-blue-900">
                {t('تم تحديد')} ({selectedAdminIds.length}) {t('مدير')}
              </span>
              <div className="flex items-center gap-2 mr-auto">
              <Input 
  type="number" 
  placeholder={t('سعر موحد')} 
  value={bulkRate}
  onChange={(e) => setBulkRate(e.target.value)}
  className="w-28 h-9 text-center bg-white rounded-xl text-xs font-bold text-slate-700 placeholder:text-slate-400"
/>
                <Button 
                  onClick={applyBulkRate}
                  disabled={isUpdatingBulk || !bulkRate}
                  size="sm"
                  className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black h-9"
                >
                  {isUpdatingBulk ? <Loader2 className="animate-spin rounded-full border-2 h-3.5 w-3.5" /> : t('حفظ')}
                </Button>
              </div>
            </div>
          )}
        </CardHeader>

        <CardContent>
          <Table>
            <TableHeader>
              <TableRow className="text-right">
                <TableHead className="w-12 text-center">
                  <Checkbox 
                    checked={filteredAdmins.length > 0 && selectedAdminIds.length === filteredAdmins.length}
                    onCheckedChange={toggleSelectAll}
                  />
                </TableHead>
                <TableHead className="text-right">{t('المدير')}</TableHead>
                <TableHead className="text-right">{t('مدة الجلسة')}</TableHead>
                <TableHead className="text-right">{t('سعر الساعة')}</TableHead>
                <TableHead className="text-right">{t('إجمالي المستحق')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoadingAdmins ? (
                [...Array(2)].map((_, i) => (
                  <TableRow key={i}>
                    <TableCell><Skeleton className="h-4 w-4" /></TableCell>
                    <TableCell><Skeleton className="h-5 w-24" /></TableCell>
                    <TableCell><Skeleton className="h-5 w-20" /></TableCell>
                    <TableCell><Skeleton className="h-8 w-28" /></TableCell>
                    <TableCell><Skeleton className="h-5 w-20" /></TableCell>
                  </TableRow>
                ))
              ) : filteredAdmins && filteredAdmins.length > 0 ? (
                filteredAdmins.map((admin) => {
                  const totalHours = admin.totalSeconds / 3600;
                  const totalDue = (totalHours * admin.hourlyRate).toFixed(2);
                  const isSelected = selectedAdminIds.includes(admin.id);

                  return (
                    <TableRow key={admin.id} className={`text-right ${isSelected ? 'bg-blue-50/40' : ''}`}>
                      <TableCell className="text-center">
                        <Checkbox 
                          checked={isSelected}
                          onCheckedChange={() => toggleSelectAdmin(admin.id)}
                        />
                      </TableCell>
                      <TableCell className="text-right">
                        <button 
                          onClick={() => handleOpenAdminDetails(admin)}
                          className="font-bold text-blue-600 hover:text-blue-800 hover:underline text-right block"
                        >
                          {admin.firstName} {admin.lastName}
                        </button>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center gap-2 text-primary">
                          <Timer className="h-4 w-4" />
                          <span>{formatDuration(admin.totalSeconds)}</span> 
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center gap-2">
                          <Input 
                            type="number" 
                            value={admin.hourlyRate} 
                            onChange={(e) => handleRateChange(admin.id, parseFloat(e.target.value) || 0)}
                            className="w-24 h-8 text-center rounded-xl text-xs font-bold" 
                          />
                          <span className="text-xs text-muted-foreground">{t('جنيه')}</span>
                        </div>
                      </TableCell>
                      <TableCell className="font-black text-emerald-600 text-right">
                          {totalDue} {t('جنيه')}
                      </TableCell>
                    </TableRow>
                  );
                })
              ) : (
                <TableRow>
                  <TableCell colSpan={5} className="h-24 text-center text-slate-400 font-bold text-xs">
                    {t('لا يوجد نتائج لبحثك')}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="sm:max-w-md rounded-3xl" dir="rtl">
          <DialogHeader>
            <DialogTitle className="font-black text-lg">{t('تفاصيل المستخدم')}</DialogTitle>
          </DialogHeader>
          {selectedAdmin && (
            <div className="space-y-3 py-2 text-sm bg-slate-50 p-4 rounded-2xl border border-slate-100">
              <div className="flex justify-between border-b border-slate-200/60 pb-2">
                <span className="font-bold text-slate-400 text-xs">{t('الاسم')}</span>
                <span className="font-black text-slate-900">{selectedAdmin.firstName} {selectedAdmin.lastName}</span>
              </div>
              <div className="flex justify-between border-b border-slate-200/60 pb-2">
                <span className="font-bold text-slate-400 text-xs">{t('ID')}</span>
                <span className="font-mono text-xs text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded select-all font-bold">{selectedAdmin.id}</span>
              </div>
              <div className="flex justify-between border-b border-slate-200/60 pb-2">
                <span className="font-bold text-slate-400 text-xs">{t('الهاتف')}</span>
                <span className="font-mono text-xs font-black text-emerald-600" dir="ltr">{selectedAdmin.phoneNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-bold text-slate-400 text-xs">{t('الرقم القومي (National ID):')}</span>
                <span className="font-mono text-xs font-black text-slate-800">{selectedAdmin.nationalId}</span>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}