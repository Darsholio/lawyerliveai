'use client';

import { useEffect, useState } from 'react';
import { useUser, useFirestore, useMemoFirebase } from '@/firebase';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Loader2, Banknote, DollarSign, ShieldAlert } from 'lucide-react';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '../../components/ui/form';
import { Input } from '../../components/ui/input';
import { useToast } from '../../../app/hooks/use-toast';
import { Alert, AlertTitle, AlertDescription } from '../../components/ui/alert';

const bankAccountSchema = z.object({
  bankName: z.string().min(3, 'اسم البنك مطلوب.'),
  accountNumber: z.string().min(10, 'رقم الحساب مطلوب.'),
  swiftCode: z.string().optional(),
});

const paymentSettingsSchema = z.object({
  egpAccount: bankAccountSchema,
  usdAccount: bankAccountSchema,
});

type PaymentSettingsForm = z.infer<typeof paymentSettingsSchema>;

export default function AdminPaymentsPage() {
  const { user, isUserLoading } = useUser();
  const firestore = useFirestore();
  const router = useRouter();
  const { toast } = useToast();

  const [isLoadingPage, setIsLoadingPage] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAuthorized, setIsAuthorized] = useState(false);

  const settingsDocRef = useMemoFirebase(() => doc(firestore, 'platform_settings', 'payments'), [firestore]);
  
  const form = useForm<PaymentSettingsForm>({
    resolver: zodResolver(paymentSettingsSchema),
    defaultValues: {
      egpAccount: { bankName: '', accountNumber: '', swiftCode: '' },
      usdAccount: { bankName: '', accountNumber: '', swiftCode: '' },
    },
  });

  useEffect(() => {
    const checkAuthAndLoadData = async () => {
      if (isUserLoading) return;
      if (!user) {
        router.push('/login');
        return;
      }

      const userDocRef = doc(firestore, 'users', user.uid);
      const userDocSnap = await getDoc(userDocRef);

      if (userDocSnap.exists() && ['admin', 'consultant'].includes(userDocSnap.data().userType)) {
        setIsAuthorized(true);
        const settingsSnap = await getDoc(settingsDocRef);
        if (settingsSnap.exists()) {
          form.reset(settingsSnap.data() as PaymentSettingsForm);
        }
      } else {
        setIsAuthorized(false);
      }
      setIsLoadingPage(false);
    };

    checkAuthAndLoadData();
  }, [user, isUserLoading, firestore, router, form, settingsDocRef]);

  const onSubmit = async (data: PaymentSettingsForm) => {
    setIsSubmitting(true);
    try {
      await setDoc(settingsDocRef, data, { merge: true });
      toast({
        title: 'تم حفظ الإعدادات بنجاح',
        description: 'تم تحديث معلومات الحسابات البنكية للمنصة.',
      });
    } catch (error) {
      console.error('Error saving payment settings:', error);
      toast({
        variant: 'destructive',
        title: 'خطأ في الحفظ',
        description: 'لم نتمكن من حفظ الإعدادات. الرجاء المحاولة مرة أخرى.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoadingPage) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-muted">
        <Loader2 className="h-8 w-8 animate-spin" />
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
                    ليس لديك الصلاحية للوصول إلى هذه الصفحة.
                </AlertDescription>
                 <div className="mt-4">
                    <Button variant="outline" onClick={() => router.back()}>
                        العودة
                    </Button>
                </div>
            </Alert>
        </div>
    );
  }

  return (
    <div className="bg-muted min-h-screen flex items-center justify-center pt-24 pb-8">
      <div className="container mx-auto p-4 sm:p-6 lg:p-8 max-w-4xl">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
            <div className="text-center mb-8">
              <h1 className="text-3xl font-headline">إعدادات الدفع والتحصيل</h1>
              <p className="text-muted-foreground mt-2">
                إدارة الحسابات البنكية التي تستقبل عمولات وأرباح المنصة.
              </p>
            </div>

            <Card>
              <CardHeader>
                <div className="flex items-center gap-3">
                  <div className="flex items-center justify-center h-10 w-10 rounded-full bg-primary/10">
                     <Banknote className="h-6 w-6 text-primary" />
                  </div>
                  <div>
                    <CardTitle>التحصيل بالجنيه المصري (EGP)</CardTitle>
                    <CardDescription>
                      يستخدم للمستخدمين المصريين (أرقام تبدأ بـ 010, 011, 012, 015).
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField
                  control={form.control}
                  name="egpAccount.bankName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>اسم البنك</FormLabel>
                      <FormControl>
                        <Input placeholder="مثال: البنك الأهلي المصري" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="egpAccount.accountNumber"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>رقم الحساب</FormLabel>
                      <FormControl>
                        <Input placeholder="رقم الحساب البنكي" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                 <FormField
                  control={form.control}
                  name="egpAccount.swiftCode"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>SWIFT Code (اختياري)</FormLabel>
                      <FormControl>
                        <Input placeholder="رمز السويفت" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>

            <Card>
               <CardHeader>
                <div className="flex items-center gap-3">
                   <div className="flex items-center justify-center h-10 w-10 rounded-full bg-green-500/10">
                     <DollarSign className="h-6 w-6 text-green-600" />
                   </div>
                  <div>
                    <CardTitle>التحصيل بالدولار الأمريكي (USD)</CardTitle>
                    <CardDescription>
                      يستخدم للمستخدمين الدوليين (أي أرقام هواتف أخرى).
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                 <FormField
                  control={form.control}
                  name="usdAccount.bankName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>اسم البنك</FormLabel>
                      <FormControl>
                        <Input placeholder="Bank Name" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="usdAccount.accountNumber"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>رقم الحساب / IBAN</FormLabel>
                      <FormControl>
                        <Input placeholder="Account Number / IBAN" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                 <FormField
                  control={form.control}
                  name="usdAccount.swiftCode"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>SWIFT Code</FormLabel>
                      <FormControl>
                        <Input placeholder="SWIFT / BIC Code" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>
            
            <div className="flex justify-start gap-4">
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting && <Loader2 className="ml-2 h-4 w-4 animate-spin" />}
                حفظ الإعدادات
              </Button>
               <Button variant="outline" type="button" onClick={() => router.back()}>
                إلغاء
              </Button>
            </div>
          </form>
        </Form>
      </div>
    </div>
  );
}
