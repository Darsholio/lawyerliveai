'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { collection, doc, updateDoc, query, DocumentData, getDoc, setDoc, serverTimestamp, writeBatch, where, getDocs, deleteDoc, addDoc } from 'firebase/firestore';
import { useUser, useFirestore, useCollection, useMemoFirebase } from '@/firebase';
import { useToast } from '../../../app/hooks/use-toast';
import { Input } from '../../components/ui/input';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/ui/dropdown-menu';
import { MoreHorizontal, Loader2, UserX, UserCheck, UserCog, Star, Shield } from 'lucide-react';
import { Badge } from '../../components/ui/badge';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../components/ui/alert-dialog';

type User = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber: string;
  nationalId: string;
  userType: 'client' | 'lawyer' | 'admin';
  accountStatus: 'active' | 'pending' | 'banned';
};

type LawyerProfile = {
  licenseNumber?: string;
  userId: string;
}

type Rating = {
  id: string;
  rating: number;
};

const statusColors = {
  active: 'bg-green-500',
  pending: 'bg-yellow-500',
  banned: 'bg-red-500',
};

const statusMeanings = {
    active: 'نشط',
    pending: 'معلق',
    banned: 'محظور',
}

const userTypeMeanings = {
    lawyer: 'محامي',
    client: 'عميل',
    admin: 'مدير',
}

// These identifiers determine who has full control over all users, including other admins.
const legalConsultantIdentifiers = [
    'mostafanagi1987@gmail.com',
    'mostafa.nagi123@gmail.com',
    '01007670021',
    '01143322570',
    '01110411009',
];

const UserRating = ({ userId }: { userId: string }) => {
    const firestore = useFirestore();
    const ratingsQuery = useMemoFirebase(
        () => query(collection(firestore, 'users', userId, 'ratings')),
        [firestore, userId]
    );
    const { data: ratings, isLoading } = useCollection<Rating>(ratingsQuery);

    if (isLoading) {
        return <Loader2 className="h-4 w-4 animate-spin" />;
    }

    if (!ratings || ratings.length === 0) {
        return <span className="text-xs text-muted-foreground">لا يوجد تقييم</span>;
    }

    const avgRating = ratings.reduce((acc, r) => acc + r.rating, 0) / ratings.length;

    return (
        <div className="flex items-center gap-1">
            <Star className="w-4 h-4 text-yellow-400 fill-yellow-400" />
            <span className="font-bold text-sm">{avgRating.toFixed(1)}</span>
            <span className="text-xs text-muted-foreground">({ratings.length})</span>
        </div>
    );
};


const UserRow = ({ user, onStatusChange, canManageAdmins }: { user: User, onStatusChange: (userId: string, status: User['accountStatus']) => void, canManageAdmins: boolean }) => {
  const [isDialogOpen, setIsDialogOpen] = React.useState(false);
  const [selectedStatus, setSelectedStatus] = React.useState<User['accountStatus']>(user.accountStatus);
  const router = useRouter();

  const handleConfirmStatusChange = () => {
    onStatusChange(user.id, selectedStatus);
    setIsDialogOpen(false);
  };
  
  const getDialogDescription = () => {
    const userName = <span className="font-bold">{user.firstName} {user.lastName}</span>;
    switch(selectedStatus) {
        case 'active':
            return <>هل أنت متأكد من رغبتك في تفعيل حساب {userName}؟ سيتمكن المستخدم من استخدام جميع ميزات التطبيق وستتم إزالة بياناته من قائمة الحظر.</>;
        case 'pending':
            return <>هل أنت متأكد من رغبتك في تعليق حساب {userName}؟ سيتم منعه من استخدام معظم الميزات وسيتم تسجيل بياناته لمنعه من إنشاء حساب جديد.</>;
        case 'banned':
            return <>هل أنت متأكد من رغبتك في حظر حساب {userName}؟ سيتم منعه من تسجيل الدخول وتسجيل بياناته لمنعه نهائياً من إنشاء حساب جديد.</>;
        default:
            return `هل أنت متأكد من تغيير حالة ${userName}؟`;
    }
  }
  
  // An admin who is not a legal consultant cannot manage other admins.
  const canManageThisUser = canManageAdmins || user.userType !== 'admin';

  return (
    <TableRow>
      <TableCell>
        <div className="font-medium">{user.firstName} {user.lastName}</div>
        <div className="text-sm text-muted-foreground">{user.email}</div>
      </TableCell>
      <TableCell>
        <Badge variant="outline" className="capitalize">
            {user.userType === 'admin' && <Shield className="ml-1 h-3 w-3 text-primary"/>}
            {userTypeMeanings[user.userType]}
        </Badge>
      </TableCell>
      <TableCell>
        {user.userType !== 'admin' && <UserRating userId={user.id} />}
      </TableCell>
      <TableCell>
        <div className="flex items-center gap-2">
           <span className={`h-2 w-2 rounded-full ${statusColors[user.accountStatus]}`} />
           <span className="capitalize">{statusMeanings[user.accountStatus]}</span>
        </div>
      </TableCell>
      <TableCell>
         {canManageThisUser ? (
            <AlertDialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="h-8 w-8 p-0">
                    <span className="sr-only">Open menu</span>
                    <MoreHorizontal className="h-4 w-4" />
                </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => { setSelectedStatus('active'); setIsDialogOpen(true); }}>
                    <UserCheck className="ml-2 h-4 w-4" />
                    تفعيل
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => { setSelectedStatus('pending'); setIsDialogOpen(true); }}>
                    <UserCog className="ml-2 h-4 w-4" />
                    تعليق
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => { setSelectedStatus('banned'); setIsDialogOpen(true); }} className="text-red-600">
                    <UserX className="ml-2 h-4 w-4" />
                    حظر
                </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>تأكيد تغيير الحالة</AlertDialogTitle>
                    <AlertDialogDescription>
                    {getDialogDescription()}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>إلغاء</AlertDialogCancel>
                    <AlertDialogAction onClick={handleConfirmStatusChange}>
                    تأكيد
                    </AlertDialogAction>
                </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
         ) : (
            <Badge variant="secondary">لا يمكن التعديل</Badge>
         )}
      </TableCell>
    </TableRow>
  );
};


export default function ManageUsersPage() {
  const { user: currentUser } = useUser();
  const firestore = useFirestore();
  const { toast } = useToast();
  const [searchTerm, setSearchTerm] = React.useState('');
  const [isUpdating, setIsUpdating] = React.useState<string | boolean>(false);
  const [currentUserProfile, setCurrentUserProfile] = React.useState<User | null>(null);

  const usersQuery = useMemoFirebase(() => collection(firestore, 'users'), [firestore]);
  const { data: users, isLoading, error } = useCollection<User>(usersQuery);

  useEffect(() => {
    const fetchCurrentUserProfile = async () => {
        if (currentUser) {
            const userDocRef = doc(firestore, 'users', currentUser.uid);
            const docSnap = await getDoc(userDocRef);
            if (docSnap.exists()) {
                setCurrentUserProfile({ id: docSnap.id, ...docSnap.data() } as User);
            }
        }
    };
    fetchCurrentUserProfile();
  }, [currentUser, firestore]);
  
  const canManageAdmins = React.useMemo(() => {
    if (!currentUserProfile) return false;
    const userEmail = currentUserProfile.email || '';
    const userPhone = currentUserProfile.phoneNumber || '';
    return legalConsultantIdentifiers.includes(userEmail) || legalConsultantIdentifiers.includes(userPhone);
  }, [currentUserProfile]);

  const filteredUsers = React.useMemo(() => {
    if (!users) return [];
    
    let displayUsers = users;
    // If the current user is an admin but not the legal consultant, filter out other admins.
    if (currentUserProfile?.userType === 'admin' && !canManageAdmins) {
        displayUsers = users.filter(user => user.userType !== 'admin' || user.id === currentUserProfile.id);
    }
    
    return displayUsers.filter(user =>
      (user.firstName?.toLowerCase() || '').includes(searchTerm.toLowerCase()) ||
      (user.lastName?.toLowerCase() || '').includes(searchTerm.toLowerCase()) ||
      (user.email?.toLowerCase() || '').includes(searchTerm.toLowerCase()) ||
      (user.phoneNumber?.includes(searchTerm)) ||
      (user.nationalId?.includes(searchTerm))
    );
  }, [users, searchTerm, canManageAdmins, currentUserProfile]);
  
  const blockIdentifiers = async (batch: any, userToBlock: User, reason: 'banned' | 'pending') => {
      const identifiers = [
          { type: 'email', value: userToBlock.email },
          { type: 'phoneNumber', value: userToBlock.phoneNumber },
          { type: 'nationalId', value: userToBlock.nationalId },
      ];

      if (userToBlock.userType === 'lawyer') {
          const lawyerProfileQuery = query(collection(firestore, 'lawyer_profiles'), where('userId', '==', userToBlock.id));
          const lawyerProfileSnap = await getDocs(lawyerProfileQuery);
          if (!lawyerProfileSnap.empty) {
              const lawyerProfile = lawyerProfileSnap.docs[0].data() as LawyerProfile;
              if (lawyerProfile.licenseNumber) {
                  identifiers.push({ type: 'licenseNumber', value: lawyerProfile.licenseNumber });
              }
          }
      }

      for (const id of identifiers) {
          if (id.value) {
              const blockedDocRef = doc(firestore, 'blocked_identifiers', id.value);
              batch.set(blockedDocRef, {
                  type: id.type,
                  reason: reason,
                  originalUserId: userToBlock.id,
                  createdAt: serverTimestamp(),
              });
          }
      }
  };

  const unblockIdentifiers = async (batch: any, userToUnblock: User) => {
    const identifiers = [
        userToUnblock.email,
        userToUnblock.phoneNumber,
        userToUnblock.nationalId,
    ];

    if (userToUnblock.userType === 'lawyer') {
        const lawyerProfileQuery = query(collection(firestore, 'lawyer_profiles'), where('userId', '==', userToUnblock.id));
        const lawyerProfileSnap = await getDocs(lawyerProfileQuery);
        if (!lawyerProfileSnap.empty) {
            const lawyerProfile = lawyerProfileSnap.docs[0].data() as LawyerProfile;
            if (lawyerProfile.licenseNumber) {
                identifiers.push(lawyerProfile.licenseNumber);
            }
        }
    }

    for (const id of identifiers) {
        if (id) {
            const blockedDocRef = doc(firestore, 'blocked_identifiers', id);
            batch.delete(blockedDocRef);
        }
    }
  };

  const createNotificationForUser = async (userId: string, status: User['accountStatus']) => {
    const notificationsRef = collection(firestore, `users/${userId}/notifications`);
    let title = '';
    let description = '';

    switch (status) {
        case 'active':
            title = 'تم تفعيل حسابك';
            description = 'مرحباً بك مجدداً! تم إعادة تفعيل حسابك ويمكنك الآن استخدام جميع ميزات التطبيق.';
            break;
        case 'pending':
            title = 'تم تعليق حسابك مؤقتاً';
            description = 'تم تعليق حسابك لمراجعة بعض الأنشطة. يرجى التواصل مع الإدارة للمزيد من التفاصيل.';
            break;
        case 'banned':
            title = 'تم حظر حسابك';
            description = 'تم حظر حسابك بشكل دائم. للمزيد من المعلومات، يرجى التواصل مع الإدارة.';
            break;
    }

    await addDoc(notificationsRef, {
        userId: userId,
        title: title,
        description: description,
        link: '/profile',
        type: 'general',
        isRead: false,
        createdAt: serverTimestamp()
    });
};


  const handleStatusChange = async (userId: string, status: User['accountStatus']) => {
    setIsUpdating(userId);
    const userToUpdate = users?.find(u => u.id === userId);
    if (!userToUpdate) {
        toast({ variant: 'destructive', title: 'خطأ', description: 'لم يتم العثور على المستخدم.'});
        setIsUpdating(false);
        return;
    }

    try {
        const batch = writeBatch(firestore);
        const userRef = doc(firestore, 'users', userId);

        // Update user status
        batch.update(userRef, { accountStatus: status });

        // Handle blocking/unblocking identifiers
        if (status === 'banned' || status === 'pending') {
            await blockIdentifiers(batch, userToUpdate, status);
        } else if (status === 'active') {
            await unblockIdentifiers(batch, userToUpdate);
        }

        await batch.commit();
        
        // Send notification to the user after the batch commit is successful
        await createNotificationForUser(userId, status);


        toast({
            title: 'تم تحديث الحالة بنجاح',
            description: `تم تغيير حالة حساب ${userToUpdate.firstName} إلى ${statusMeanings[status]}.`,
        });

    } catch (error) {
      console.error("Error updating user status: ", error);
      toast({
        variant: 'destructive',
        title: 'حدث خطأ',
        description: 'لم نتمكن من تحديث حالة المستخدم.',
      });
    } finally {
      setIsUpdating(false);
    }
  };
  
  return (
    <>
      <div className="container mx-auto p-4 sm:p-6 lg:p-8 pt-20">
        <Card>
          <CardHeader>
            <CardTitle>إدارة المستخدمين</CardTitle>
            <CardDescription>ابحث، عدّل، وقم بإدارة جميع حسابات المستخدمين في المنصة.</CardDescription>
            <div className="pt-4">
              <Input
                placeholder="ابحث بالاسم، البريد الإلكتروني، رقم الهاتف، أو الرقم القومي..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </CardHeader>
          <CardContent>
            {isLoading ? (
                <div className="flex justify-center items-center py-10">
                    <Loader2 className="h-8 w-8 animate-spin text-primary" />
                </div>
            ) : (
                <Table>
                <TableHeader>
                    <TableRow>
                    <TableHead>المستخدم</TableHead>
                    <TableHead>النوع</TableHead>
                    <TableHead>التقييم</TableHead>
                    <TableHead>الحالة</TableHead>
                    <TableHead>إجراءات</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {filteredUsers.length > 0 ? (
                    filteredUsers.map((user) => (
                        <UserRow key={user.id} user={user} onStatusChange={handleStatusChange} canManageAdmins={canManageAdmins} />
                    ))
                    ) : (
                    <TableRow>
                        <TableCell colSpan={5} className="h-24 text-center">
                        لا توجد نتائج مطابقة للبحث.
                        </TableCell>
                    </TableRow>
                    )}
                </TableBody>
                </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
