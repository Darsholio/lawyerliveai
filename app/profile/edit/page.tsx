'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm, SubmitHandler } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { auth, db } from '@/lib/firebase'; // الاستيراد الصحيح والمباشر
import { doc, getDoc, updateDoc, collection, query, where, getDocs } from 'firebase/firestore';
import { updateProfile, updateEmail, onAuthStateChanged, User } from 'firebase/auth';
import { Loader2 } from 'lucide-react';

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { useToast } from '@/app/hooks/use-toast';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const profileSchema = z.object({
  title: z.string().optional(),
  fullName: z.string().min(3, { message: 'الاسم الكامل مطلوب.' }).refine(name => name.trim().split(' ').length >= 2, {
    message: 'الرجاء إدخال اسم ثنائي على الأقل.',
  }),
  email: z.string().email({ message: 'الرجاء إدخال بريد إلكتروني صالح.' }),
  specialization: z.string().optional(),
});

type ProfileFormInputs = z.infer<typeof profileSchema>;

type UserProfile = {
  title?: 'Mr' | 'Mrs';
  firstName?: string;
  lastName?: string;
  email?: string;
  phoneNumber?: string;
  userType?: string;
  [key: string]: any;
};

type LawyerProfile = {
  id?: string;
  licenseNumber?: string;
  [key: string]: any;
};

export default function EditProfilePage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const { toast } = useToast();

  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [lawyerProfile, setLawyerProfile] = useState<LawyerProfile | null>(null);

  const form = useForm<ProfileFormInputs>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      title: 'Mr',
      fullName: '',
      email: '',
      specialization: '',
    },
  });

  // مراقبة حالة المستخدم يدوياً
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      if (!currentUser && !isLoading) {
        setIsLoading(false);
        router.push('/login');
      }
    });
    return () => unsubscribe();
  }, [router, isLoading]);

  useEffect(() => {
    const fetchProfileData = async () => {
      if (!user) return;
      
      setIsLoading(true);
      try {
        const userDocRef = doc(db, 'users', user.uid);
        const userDocSnap = await getDoc(userDocRef);

        if (userDocSnap.exists()) {
          const userData = userDocSnap.data() as UserProfile;
          setUserProfile(userData);

          if (userData.userType === 'lawyer') {
            const lawyerProfilesQuery = query(collection(db, 'lawyer_profiles'), where('userId', '==', user.uid));
            const lawyerProfileSnapshot = await getDocs(lawyerProfilesQuery);

            if (!lawyerProfileSnapshot.empty) {
              const lawyerDoc = lawyerProfileSnapshot.docs[0];
              const lawyerData = lawyerDoc.data() as LawyerProfile;
              setLawyerProfile({ ...lawyerData, id: lawyerDoc.id });
              
              form.reset({
                title: userData.title || 'Mr',
                fullName: `${userData.firstName || ''} ${userData.lastName || ''}`.trim(),
                email: userData.email || '',
                specialization: lawyerData.specialization || '',
              });
            }
          } else {
             form.reset({
              title: userData.title || 'Mr',
              fullName: `${userData.firstName || ''} ${userData.lastName || ''}`.trim(),
              email: userData.email || '',
            });
          }
        }
      } catch (error) {
        console.error("Error fetching data:", error);
      } finally {
        setIsLoading(false);
      }
    };

    if (user) fetchProfileData();
  }, [user, form]);
  
  const handleCancel = () => {
    if (userProfile?.userType === 'client') {
      router.push('/client/dashboard');
    } else {
      router.back();
    }
  };

  const onSubmit: SubmitHandler<ProfileFormInputs> = async (data) => {
    if (!user || !userProfile || !auth.currentUser) {
        toast({ variant: 'destructive', title: 'خطأ', description: 'لا يمكن تحديث الملف الشخصي حالياً.' });
        return;
    }

    setIsSubmitting(true);
    try {
        const nameParts = data.fullName.trim().split(' ');
        const firstName = nameParts.shift() || '';
        const lastName = nameParts.join(' ');
        
        const userDocRef = doc(db, 'users', user.uid);

        // تحديث الملف في Auth
        await updateProfile(auth.currentUser, { displayName: data.fullName });
        
        // تحديث الإيميل إذا تغير
        if (data.email !== userProfile.email) {
            await updateEmail(auth.currentUser, data.email);
        }

        // تحديث البيانات في Firestore
        await updateDoc(userDocRef, {
            title: data.title,
            firstName: firstName,
            lastName: lastName,
            email: data.email,
        });

        if (userProfile.userType === 'lawyer' && lawyerProfile?.id) {
            const lawyerProfileRef = doc(db, 'lawyer_profiles', lawyerProfile.id);
            await updateDoc(lawyerProfileRef, {
                specialization: data.specialization,
            });
        }

        toast({ title: 'تم تحديث الملف الشخصي بنجاح!' });
        
        if (userProfile?.userType === 'client') {
          router.push('/client/dashboard');
        } else {
          router.push('/profile');
        }

    } catch (error: any) {
        console.error('Update Error:', error);
        toast({
            variant: 'destructive',
            title: 'حدث خطأ',
            description: error.code === 'auth/requires-recent-login'
              ? 'يرجى تسجيل الخروج والدخول مرة أخرى لإتمام هذه العملية الحساسة.'
              : 'فشل التحديث، يرجى المحاولة لاحقاً.',
        });
    } finally {
        setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-muted p-4 pt-20">
        <Card className="w-full max-w-2xl">
          <CardHeader className="space-y-2">
            <Skeleton className="h-8 w-48" />
            <Skeleton className="h-4 w-64" />
          </CardHeader>
          <CardContent className="space-y-6">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <div className="flex gap-4">
               <Skeleton className="h-10 flex-1" />
               <Skeleton className="h-10 flex-1" />
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-center min-h-screen bg-muted p-4 pt-20">
      <Card className="w-full max-w-2xl">
        <CardHeader>
          <CardTitle className="text-2xl">تعديل الملف الشخصي</CardTitle>
          <CardDescription>
             قم بتحديث بياناتك الأساسية من هنا.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
              <FormItem>
                <FormLabel>الاسم بالكامل</FormLabel>
                <div className="flex gap-2">
                   <FormField
                      control={form.control}
                      name="title"
                      render={({ field }) => (
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger className="w-[120px]">
                              <SelectValue placeholder="اللقب" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="Mr">السيد</SelectItem>
                            <SelectItem value="Mrs">السيدة</SelectItem>
                          </SelectContent>
                        </Select>
                      )}
                    />
                  <FormField
                    control={form.control}
                    name="fullName"
                    render={({ field }) => (
                      <FormControl>
                        <Input {...field} className="flex-1" />
                      </FormControl>
                    )}
                  />
                </div>
                 <FormMessage />
              </FormItem>
              
               <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>البريد الإلكتروني</FormLabel>
                    <FormControl>
                      <Input type="email" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {userProfile?.userType === 'lawyer' && (
                <>
                  <FormField
                    control={form.control}
                    name="specialization"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>التخصص</FormLabel>
                        <FormControl>
                          <Input placeholder="مثال: جنائي، مدني..." {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormItem>
                    <FormLabel>رقم القيد</FormLabel>
                    <FormControl>
                      <Input value={lawyerProfile?.licenseNumber || ''} disabled />
                    </FormControl>
                  </FormItem>
                </>
              )}
              
              <FormItem>
                  <FormLabel>رقم الهاتف</FormLabel>
                  <FormControl>
                  <Input value={userProfile?.phoneNumber || ''} disabled />
                  </FormControl>
              </FormItem>

              <div className="flex justify-between gap-4 pt-4">
                <Button type="submit" disabled={isSubmitting} className="flex-1">
                  {isSubmitting ? (
                    <>
                      <Loader2 className="ml-2 h-4 w-4 animate-spin" />
                      جارٍ الحفظ...
                    </>
                  ) : (
                    'حفظ التعديلات'
                  )}
                </Button>
                <Button type="button" variant="outline" onClick={handleCancel} className="flex-1">
                  إلغاء
                </Button>
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  );
}