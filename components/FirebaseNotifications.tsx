'use client';

import { useEffect } from 'react';
import { getToken, onMessage } from 'firebase/messaging';
import { messaging, db } from '@/lib/firebase';
import { doc, setDoc } from 'firebase/firestore';
import { toast } from "@/app/hooks/use-toast";

interface FirebaseNotificationsProps {
  userId: string | null;
}

export default function FirebaseNotifications({ userId }: FirebaseNotificationsProps) {
  useEffect(() => {
    if (!userId) return;

    async function requestNotificationPermission() {
      try {
        const permission = await Notification.requestPermission();
        if (permission === 'granted') {
          if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
            const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
            await navigator.serviceWorker.ready;

            const currentToken = await getToken(messaging, {
              serviceWorkerRegistration: registration,
            });

            if (currentToken) {
              const userRef = doc(db, 'users', userId);
              await setDoc(userRef, { fcmToken: currentToken }, { merge: true });
              console.log('FCM Token saved successfully:', currentToken);
            } else {
              console.log('No registration token available.');
            }
          }
        } else {
          console.log('Permission denied for notifications.');
        }
      } catch (error) {
        console.error('An error occurred while retrieving token: ', error);
      }
    }

    requestNotificationPermission();

    // الاستماع للرسائل في حال كان التطبيق مفتوحاً أمام المستخدم (Foreground)
    const unsubscribe = onMessage(messaging, (payload) => {
      console.log('Foreground push message received: ', payload);
      if (payload.notification) {
        // 1. تشغيل صوت الجرس بالتزامن التام مع لحظة ظهور إشعار المتصفح/الـ Toast
        try {
          //const audio = new Audio('/sounds/notification-bell.mp3'); // تأكد من مسار ملف الصوت عندك
          //audio.play().catch(err => console.log("Audio play blocked by browser policy:", err));
        } catch (audioErr) {
          console.error("Error playing notification sound:", audioErr);
        }

        // 2. إظهار تنبيه مرئي احترافي (Toast)
        toast({
          title: payload.notification.title || 'تنبيه جديد',
          description: payload.notification.body || '',
        });
      }
    });

    return () => {
      unsubscribe();
    };
  }, [userId]);

  return null;
}