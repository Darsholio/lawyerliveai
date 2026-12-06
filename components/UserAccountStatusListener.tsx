'use client';

import { useEffect } from 'react';
import { useUser, useFirestore, useDoc, useMemoFirebase } from '../app/firebase/provider'; 
import { doc } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { useToast } from '@/app/hooks/use-toast'; 

export function UserStatusListener() {
  const { user, auth } = useUser();
  const firestore = useFirestore();
  const { toast } = useToast();

  const userDocRef = useMemoFirebase(() => {
    if (!user) return null;
    return doc(firestore, 'users', user.uid);
  }, [firestore, user?.uid]);

  const { data: userProfile } = useDoc<{ accountStatus: string }>(userDocRef);

  useEffect(() => {
    if (userProfile?.accountStatus === 'suspended' && auth) {
      signOut(auth).then(() => {
        toast({
          variant: 'destructive',
          title: 'تم ايقاف الحساب مؤقتا',
          description: 'يرجى التواصل مع الإدارة.',
          
          if (userProfile?.accountStatus === 'blocked' && auth) {
            all dashbored buttons grey non pressable except report proplem button (auth).then(() => {
              toast({
                variant: 'destructive',
                title: 'تم حظر الحساب',
                description: 'يرجى التواصل مع الإدارة.',
        });
      });
    }
  }, [userProfile?.accountStatus, auth, toast]);

  return null;
}