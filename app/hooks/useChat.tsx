'use client';

import { useState, useEffect } from 'react';
import { db } from '@/lib/firebase';
import { 
  collection, query, orderBy, onSnapshot, addDoc, doc, 
  serverTimestamp, writeBatch, where, getDocs, updateDoc, getDoc 
} from 'firebase/firestore';
import { toast } from './use-toast';
import { useLanguage } from '@/components/language-switcher';


interface Message {
  id?: string;
  text: string;
  senderId: string;
  senderName: string;
  createdAt?: any;
  isRead: boolean;
}

export function useChat(initialCollectionName: string, taskId: string, currentUserId: string) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [chatStatus, setChatStatus] = useState<'active' | 'completed'>('active');
  const [isRated, setIsRated] = useState(false);
  const [resolvedCollection, setResolvedCollection] = useState<string>(initialCollectionName);
  const { t, language } = useLanguage();

  // البحث التلقائي عن الكولكشن الصحيح للمهمة إذا لم يكن معروفا بدقة
  useEffect(() => {
    const resolveCollection = async () => {
      if (!taskId) return;
      const collections = [initialCollectionName, 'emergency_lawyer', 'Lawyer_live', 'consultation_requests'].filter(Boolean) as string[];
      const uniqueCols = Array.from(new Set(collections));

      for (const col of uniqueCols) {
        try {
          const docRef = doc(db, col, taskId);
          const snap = await getDoc(docRef);
          if (snap.exists()) {
            setResolvedCollection(col);
            const data = snap.data();
            setChatStatus(data.status === 'completed' ? 'completed' : 'active');
            break;
          }
        } catch (e) {
          console.error("Error resolving collection in useChat:", e);
        }
      }
    };
    resolveCollection();
  }, [taskId, initialCollectionName]);

  const getTalkCollection = () => {
    const chatDocRef = doc(db, resolvedCollection, taskId, 'chat', 'chat');
    return collection(chatDocRef, 'Talk');
  };

  const checkIfRated = async () => {
    try {
      const q = query(collection(db, "ratings"), where("consultationId", "==", taskId), where("clientId", "==", currentUserId));
      const snapshot = await getDocs(q);
      setIsRated(!snapshot.empty);
    } catch (e) {
      console.error("Error checking rating:", e);
    }
  };

  const submitRating = async (rating: number) => {
    try {
      await addDoc(collection(db, "ratings"), {
        rating,
        consultationId: taskId,
        clientId: currentUserId,
        createdAt: serverTimestamp(),
      });
      setIsRated(true);
      toast({ title: t("تم التقييم بنجاح"), description: t("شكراً") });
      } catch (e) {
      console.error("Error submitting rating:", e);
    }
  };

  const completeTask = async () => {
    try {
      const taskDocRef = doc(db, resolvedCollection, taskId);
      await updateDoc(taskDocRef, {
        status: 'completed',
        updatedAt: serverTimestamp()
      });
    } catch (error) {
      console.error(t("خطأ في تحديث حالة المحادثة"), error);
    }
  };

  const markAsRead = async () => {
    try {
      const talkPath = getTalkCollection();
      const q = query(talkPath, where("isRead", "==", false), where("senderId", "!=", currentUserId));
      const snapshot = await getDocs(q);
      
      if (!snapshot.empty) {
        const batch = writeBatch(db);
        snapshot.docs.forEach((doc) => {
          batch.update(doc.ref, { isRead: true });
        });
        await batch.commit();
      }
    } catch (e) {
      console.error("Error marking as read:", e);
    }
  };

  useEffect(() => {
    if (!taskId || !resolvedCollection) return;
    checkIfRated();

    const taskDocRef = doc(db, resolvedCollection, taskId);
    const unsubscribeTask = onSnapshot(taskDocRef, (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        setChatStatus(data.status === 'completed' ? 'completed' : 'active');
      }
    }, (error) => {
      console.warn("Task Snapshot Error:", error.message);
    });

    const talkPath = getTalkCollection();
    const q = query(talkPath, orderBy('createdAt', 'asc'));
    
    const unsubscribeChat = onSnapshot(q, async (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Message));
      setMessages(data);
      setLoading(false);
      markAsRead();

      const lastMessage = data[data.length - 1];
      if (lastMessage && lastMessage.text && lastMessage.text.includes("تم فتح الدردشة يمكنك البدء الآن")) {
        try {
          const taskSnap = await getDoc(taskDocRef);
          if (taskSnap.exists()) {
            const taskData = taskSnap.data();
            const isUserClient = currentUserId === taskData.clientId;
            const otherName = isUserClient ? taskData.assignedToName : taskData.clientName;
            const otherPhone = isUserClient ? taskData.assignedToPhone : taskData.clientPhone;
            
            const audio = new Audio('/lawyerliveaiTone.mp3');
            audio.play().catch(e => console.error("Audio play failed", e));

            toast({
              title: t("تم فتح الدردشة"),
              description: `${t("مع")} ${otherName}`,
            });
          }
        } catch (e) {
          console.error("Error fetching task info for toast:", e);
        }
      }
    }, (error) => {
      console.warn("Chat Snapshot Error:", error.message);
    });

    return () => {
      unsubscribeTask();
      unsubscribeChat();
    };
  }, [taskId, resolvedCollection, currentUserId]);

  const sendMessage = async (text: string, sender: { id: string, name: string }) => {
    if (!text.trim()) return;
    try {
      const talkPath = getTalkCollection();
      const currentSenderId = sender?.id || currentUserId;
      await addDoc(talkPath, {
        text,
        senderId: currentSenderId,
        senderName: sender?.name || t('مستخدم'),
        createdAt: serverTimestamp(),
        isRead: false,
      });
    } catch (e) {
      console.error("Error sending message:", e);
    }
  };

  return { messages, sendMessage, loading, chatStatus, completeTask, isRated, submitRating };
}