'use client';

import { useEffect, useRef } from 'react';
import { collection, onSnapshot, query, where, Unsubscribe } from 'firebase/firestore';
import { db, auth } from '@/lib/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { useToast } from "@/app/hooks/use-toast";
import { usePathname } from 'next/navigation';

export default function GlobalListener() {
  const { toast } = useToast();
  const pathname = usePathname();
  const notifiedIds = useRef<Set<string>>(new Set());

  const triggerAlertAndNotify = async (title: string, message: string) => {
    try {
     // const audio = new Audio('/lawyerliveaiTone.mp3');
      //audio.play().catch(e => console.log("Audio play blocked", e));
    } catch (err) {
      console.log("Audio error:", err);
    }

    toast({
      title: title,
      description: message,
    });
  };

  useEffect(() => {
    let unsubNotifications: Unsubscribe | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, (currentUser) => {
      if (unsubNotifications) unsubNotifications();

      // 🛑 1. منع التشغيل لو المستخدم مش عامل تسجيل دخول أو لو واقف في صفحات التسجيل واللوجن
      const isAuthPath = ['/signup', '/login', '/forgot-password', '/signup/pending-activation'].includes(pathname);
      if (!currentUser || isAuthPath) return;

      const currentUserId = currentUser.uid;

      const qNotifications = query(
        collection(db, 'notifications'),
        where('userId', '==', currentUserId)
      );

      let isInitialLoad = true; // 👈 2. علم التجميد لأول سحبة بيانات

      unsubNotifications = onSnapshot(qNotifications, (snapshot) => {
        // لو دي أول مرة يجيب الإشعارات (إشعارات قديمة)، سجل الـ IDs فقط بدون أي توست!
        if (isInitialLoad) {
          isInitialLoad = false;
          snapshot.docs.forEach((docSnap) => {
            notifiedIds.current.add(docSnap.id);
          });
          return;
        }

        // فقط الإشعارات الجديدة اللحظية التي تصل بعد فتح الصفحة
        snapshot.docChanges().forEach((change) => {
          if (change.type === "added") {
            const docId = change.doc.id;
            const data: any = change.doc.data();

            if (notifiedIds.current.has(docId)) return;

            const senderId = data.senderId || data.clientId || data.creatorId;
            if (senderId && senderId === currentUserId) return;

            notifiedIds.current.add(docId);

            const notifTitle = data.title || '🔔 تنبيه جديد من LawyerLiveAI';
            const notifBody = data.message || data.body || 'لديك تحديث جديد في المنصة';

            triggerAlertAndNotify(notifTitle, notifBody);
          }
        });
      });
    });

    return () => {
      unsubscribeAuth();
      if (unsubNotifications) unsubNotifications();
    };
  }, [toast, pathname]);

  return null;
}