'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { 
  UsersRound, BarChart3, Send, Timer, Loader2, Search, 
  Activity, Gavel, Handshake, X, MessageSquare, Camera, UserCheck, ShieldAlert, ArrowRightLeft, AlertTriangle, Briefcase, MapPin, Clock, Download, Wallet
} from 'lucide-react';
import { collection, query, onSnapshot, doc, updateDoc, getDocs, orderBy, getDoc, addDoc, serverTimestamp, setDoc, increment, limit, where } from 'firebase/firestore';
import { db, auth } from '@/lib/firebase';
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import ChatDialog from '@/components/assistant/ChatDialog';
import { useToast } from '@/app/hooks/use-toast';
import { getAuth, onAuthStateChanged } from 'firebase/auth'; 
import Link from 'next/link';
import { useLanguage } from '@/components/language-switcher';

export default function AdminDashboard() {
  const router = useRouter();
  const { toast } = useToast();
  const { t, language } = useLanguage();
  const isRtl = language === 'ar';
  const [isActive, setIsActive] = useState(false);
  const [seconds, setSeconds] = useState(0); 
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [adminStatus, setAdminStatus] = useState('active'); 
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [currentAdminData, setCurrentAdminData] = useState<any>(null);

  // Salary & Session Tracking States
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [isDownloadingSalary, setIsDownloadingSalary] = useState(false);
  
  // 🛑 تبدأ true لمنع ظهور أي زر تنزيل أخضر لحظة الريفرش
  const [isSalaryStopped, setIsSalaryStopped] = useState<boolean>(true);

  const [tableData, setTableData] = useState<any[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [isRequestsModalOpen, setIsRequestsModalOpen] = useState(false);

  const [selectedUser, setSelectedUser] = useState<{id: string, name: string, role: string} | null>(null);
  const [userDetailsModalOpen, setUserDetailsModalOpen] = useState(false);
  const [userDetailsData, setUserDetailsData] = useState<any>(null);
  const [loadingUserDetails, setLoadingUserDetails] = useState(false);

  const [chatHistory, setChatHistory] = useState<any[]>([]);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [loadingChat, setLoadingChat] = useState(false);
  const [currentRequest, setCurrentRequest] = useState<any>(null);

  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isAmeenOpen, setIsAmeenOpen] = useState(false);
  const [issueText, setIssueText] = useState('');
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);

  const [isOwnerModalOpen, setIsOwnerModalOpen] = useState(false);
  const [ownerIssueText, setOwnerIssueText] = useState('');
  const [isSubmittingOwner, setIsSubmittingOwner] = useState(false);

  const isSuspended = adminStatus === 'suspended';
  const restrictedClass = isSuspended ? "opacity-30 grayscale cursor-not-allowed pointer-events-none" : "hover:shadow-xl";

  const hasReachedTwoHours = seconds >= 7200;

  // حالة العداد لطلبات الباي اوت السحب المعلقة
  const [pendingPayoutsCount, setPendingPayoutsCount] = useState<number>(0);

  // حالة العداد لطلبات مراجعة الصور المعلقة
  const [pendingPhotosCount, setPendingPhotosCount] = useState<number>(0);

  // الاستماع اللحظي للطلبات المعلقة في جدول payout_requests
  useEffect(() => {
    if (!isAuthorized || isSuspended) return;

    const q = query(
      collection(db, 'payout_requests'), 
      where('status', '==', 'pending')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      setPendingPayoutsCount(snapshot.size);
    }, (error) => {
      console.error("Error listening to pending payouts:", error);
    });

    return () => unsubscribe();
  }, [isAuthorized, isSuspended]);

  // الاستماع اللحظي لطلبات تغيير الصور المعلقة للمحامين
  useEffect(() => {
    if (!isAuthorized || isSuspended) return;

    const q = query(
      collection(db, 'users'),
      where('userType', '==', 'lawyer'),
      where('photoStatus', '==', 'pending')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      setPendingPhotosCount(snapshot.size);
    }, (error) => {
      console.error("Error listening to pending photos:", error);
    });

    return () => unsubscribe();
  }, [isAuthorized, isSuspended]);

  // ⚡ التحقق من حالة المرتب أولاً وقبل أي شيء في الـ Real-time
  useEffect(() => {
    const authInstance = getAuth();
    let unsubUserDoc: (() => void) | undefined;

    const unsubAuth = onAuthStateChanged(authInstance, (currentUser) => {
      if (unsubUserDoc) {
        unsubUserDoc();
        unsubUserDoc = undefined;
      }

      if (!currentUser) {
        setWalletBalance(0);
        return;
      }

      unsubUserDoc = onSnapshot(doc(db, 'users', currentUser.uid), (docSnap) => {
        if (docSnap.exists()) {
          const userData = docSnap.data();
          setWalletBalance(Number(userData.walletBalance ?? 0));
          
          // 1. فحص المرتب أولاً وقبل حالة الحساب لتثبيت الإيقاف فوراً
          const stopped = userData.isSalaryDisabled === true || userData.salaryStatus === 'disabled';
          setIsSalaryStopped(stopped);
          if (stopped) {
            setIsActive(false);
          }

          // 2. تعيين باقي البيانات وحالة الحساب لاحقاً
          setCurrentAdminData((prev: any) => ({ ...(prev || {}), uid: currentUser.uid, ...userData }));
          
          const status = userData.accountStatus || 'active';
          if (status === 'suspended' || status === 'blocked') {
            setAdminStatus(status); 
          } else {
            setAdminStatus('active');
          }
        }
      });
    });

    return () => {
      if (unsubUserDoc) unsubUserDoc();
      unsubAuth();
    };
  }, []);

 // Auth state & Persistent Salary Session Initialization
 useEffect(() => {
  let unsubscribeSession: (() => void) | undefined;

  const unsubscribeAuth = auth.onAuthStateChanged(async (user) => {
    if (user) { 
      setIsAuthorized(true); 
      setIsActive(true);
      const userDocRef = doc(db, 'users', user.uid);
      const userDoc = await getDoc(userDocRef);
      
      if (userDoc.exists()) {
        const userData = userDoc.data();
        setWalletBalance(Number(userData.walletBalance ?? 0));
        
        // ⚡ فحص المرتب أولاً فور التحميل والريفرش
        const stopped = userData.isSalaryDisabled === true || userData.salaryStatus === 'disabled';
        setIsSalaryStopped(stopped);
        if (stopped) {
          setIsActive(false);
        }

        setCurrentAdminData({ uid: user.uid, ...userData });
        setAdminStatus(userData.accountStatus || 'active');

        // --- PERSISTENT ADMIN SALARY SESSION START ---
        try {
          const salaryColRef = collection(db, 'users', user.uid, 'adminSalaryCount');
          const q = query(salaryColRef, where("paid", "==", false), limit(1));
          const salarySnap = await getDocs(q);
          
          let activeSessionId = null;
          let existingSeconds = 0;

          if (!salarySnap.empty) {
            const activeDoc = salarySnap.docs[0];
            activeSessionId = activeDoc.id;
            const sData = activeDoc.data();
            
            const h = Number(sData.activeHours) || 0;
            const m = Number(sData.activeMinutes) || 0;
            const s = Number(sData.activeSeconds) || 0;
            existingSeconds = (h * 3600) + (m * 60) + s;
          } else {
            const newSessionRef = doc(collection(db, 'users', user.uid, 'adminSalaryCount'));
            await setDoc(newSessionRef, {
              sessionId: newSessionRef.id,
              loginTime: serverTimestamp(),
              lastActiveTime: serverTimestamp(),
              logoutTime: null,
              activeHours: 0,
              activeMinutes: 0,
              activeSeconds: 0,
              paid: false,
              status: 'active'
            }, { merge: true });

            activeSessionId = newSessionRef.id;
            existingSeconds = 0;
          }

          setCurrentSessionId(activeSessionId);
          setSeconds(existingSeconds); 

          const sessionDocRef = doc(db, 'users', user.uid, 'adminSalaryCount', activeSessionId);
          unsubscribeSession = onSnapshot(sessionDocRef, (docSnap) => {
            if (docSnap.exists()) {
              const sData = docSnap.data();
              const h = Number(sData.activeHours) || 0;
              const m = Number(sData.activeMinutes) || 0;
              const s = Number(sData.activeSeconds) || 0;
              const totalSecs = (h * 3600) + (m * 60) + s;
              
              setSeconds(prev => totalSecs > prev ? totalSecs : prev);
            }
          });

        } catch (e) {
          console.error("Error managing persistent salary session:", e);
        }        
      }
    } else { 
      setIsAuthorized(false); 
      setIsActive(false); 
      setSeconds(0);
      setWalletBalance(0);
      setCurrentSessionId(null);
      router.push('/login'); 
    }
    setCheckingAuth(false);
  });

  return () => {
    unsubscribeAuth();
    if (unsubscribeSession) unsubscribeSession();
  };
}, [router]);

// Timer & DB Sync
useEffect(() => {
  if (!isActive || !isAuthorized || isSuspended || !currentSessionId || isSalaryStopped) return;

  const initialSeconds = seconds;
  const startTime = Date.now() - (initialSeconds * 1000);

  const interval = setInterval(() => {
    const now = Date.now();
    const diffSeconds = Math.floor((now - startTime) / 1000);
    setSeconds(diffSeconds > 0 ? diffSeconds : 0);

    if (diffSeconds > 0 && diffSeconds % 3600 === 0) {
      new Audio('/lawyerliveaiTone.mp3').play().catch(() => {});
    }
  }, 1000);

  const syncInterval = setInterval(async () => {
    if (!currentSessionId) return;

    try {
      const currentUser = auth.currentUser;
      if (currentUser) {
        const sessionRef = doc(db, 'users', currentUser.uid, 'adminSalaryCount', currentSessionId);
        setSeconds(currentSecs => {
          const hours = Math.floor(currentSecs / 3600);
          const minutes = Math.floor((currentSecs % 3600) / 60);
          const secsVal = currentSecs % 60;

          updateDoc(sessionRef, {
            lastActiveTime: serverTimestamp(),
            activeHours: hours,
            activeMinutes: minutes,
            activeSeconds: secsVal,
          }).catch(err => console.error("❌ Error syncing count:", err));

          return currentSecs;
        });
      }
    } catch (err) {
      console.error("❌ Error Adsc count :", err);
    }
  }, 60000);

  return () => {
    clearInterval(interval);
    clearInterval(syncInterval);
  };
}, [isActive, isAuthorized, isSuspended, currentSessionId, isSalaryStopped]);

  // وظيفة تنزيل مدة العمل وإضافتها للمحفظة مع توثيق المعاملة وإرسال إشعار wallet_credited موجه لصفحة المدفوعات
  const handleDownloadSalarySession = async () => {
    if (!currentSessionId || !auth.currentUser || !hasReachedTwoHours) return;
    setIsDownloadingSalary(true);
    try {
      const user = auth.currentUser;
      const sessionRef = doc(db, 'users', user.uid, 'adminSalaryCount', currentSessionId);
      const sessionSnap = await getDoc(sessionRef);

      if (!sessionSnap.exists()) {
        toast({ title: "جلسة العمل غير موجودة", variant: "destructive" });
        return;
      }

      const sessionData = sessionSnap.data();
      if (sessionData.paid) {
        toast({ title: "تم تنزيل هذه المدة مسبقاً", variant: "destructive" });
        return;
      }

      const totalHours = seconds / 3600; 
      const hourlyRate = Number(currentAdminData?.hourlyRate) || 50; 
      const earnedAmount = totalHours * hourlyRate;

      if (earnedAmount <= 0) {
        toast({ title: "لا توجد مدة عمل كافية للتنزيل بعد", variant: "destructive" });
        setIsDownloadingSalary(false);
        return;
      }

      const userRef = doc(db, 'users', user.uid);
      await updateDoc(userRef, {
        walletBalance: increment(earnedAmount)
      });

      await updateDoc(sessionRef, {
        paid: true,
        status: 'completed',
        earnedAmount: earnedAmount,
        logoutTime: serverTimestamp()
      });

      await addDoc(collection(db, 'transactions'), {
        userId: user.uid,
        amount: earnedAmount,
        type: 'credit',
        description: `مرتب جلسة عمل أدمن (${totalHours.toFixed(2)} ساعة بسعر ${hourlyRate}/ساعة)`,
        createdAt: serverTimestamp()
      });

      await addDoc(collection(db, 'notifications'), {
        userId: user.uid,
        title: t('💰 إضافة مرتب جلسة العمل'),
        message: `${t('تم اضافة مرتب جلسة العمل لمحفظتك بقيمة')} ${earnedAmount.toFixed(2)} $`,
        type: 'wallet_credited',
        isRead: false,
        link: `/payments`,
        requestId: currentSessionId,
        createdAt: serverTimestamp()
      });

      toast({ title: `تم تنزيل مدة العمل بنجاح وإضافة ${earnedAmount.toFixed(2)} جنيه لمحفظتك!` });

      const newSessionRef = doc(collection(db, 'users', user.uid, 'adminSalaryCount'));
      await setDoc(newSessionRef, {
        sessionId: newSessionRef.id,
        loginTime: serverTimestamp(),
        lastActiveTime: serverTimestamp(),
        logoutTime: null,
        activeHours: 0,
        activeMinutes: 0,
        activeSeconds: 0,
        paid: false,
        status: 'active'
      }, { merge: true });

      setCurrentSessionId(newSessionRef.id);
      setSeconds(0);

    } catch (error) {
      console.error("Error downloading salary:", error);
      toast({ title: "حدث خطأ أثناء تنزيل مدة العمل", variant: "destructive" });
    } finally {
      setIsDownloadingSalary(false);
    }
  };

  useEffect(() => {
    if (!isRequestsModalOpen || !isAuthorized || isSuspended) return;

    let colData: any[] = [];
    let conData: any[] = [];
    let emeData: any[] = [];

    const updateAllRequests = () => {
      const combined = [...colData, ...conData, ...emeData];
      setTableData(combined);
    };

    const unsub1 = onSnapshot(query(collection(db, 'colleague_requests')), (snap) => {
      colData = snap.docs.map(doc => ({ id: doc.id, sourceCol: 'colleague_requests', ...doc.data() }));
      updateAllRequests();
    });

    const unsub2 = onSnapshot(query(collection(db, 'consultation_requests')), (snap) => {
      conData = snap.docs.map(doc => ({ id: doc.id, sourceCol: 'consultation_requests', ...doc.data() }));
      updateAllRequests();
    });

    const unsub3 = onSnapshot(query(collection(db, 'emergency_lawyer')), (snap) => {
      emeData = snap.docs.map(doc => ({ id: doc.id, sourceCol: 'emergency_lawyer', ...doc.data() }));
      updateAllRequests();
    });

    return () => {
      unsub1();
      unsub2();
      unsub3();
    };
  }, [isRequestsModalOpen, isAuthorized, isSuspended]);

  const handleUserClick = async (id: string, name: string, role: string) => {
    if (!id) return;
    setSelectedUser({ id, name, role });
    setUserDetailsModalOpen(true);
    setLoadingUserDetails(true);
    try {
      const userDocRef = doc(db, 'users', id);
      const userSnap = await getDoc(userDocRef);
      if (userSnap.exists()) {
        setUserDetailsData(userSnap.data());
      } else {
        setUserDetailsData(null);
      }
    } catch (e) {
      console.error("Error fetching user details:", e);
      setUserDetailsData(null);
    } finally {
      setLoadingUserDetails(false);
    }
  };

  const openFullChat = async (item: any) => {
    if (!item.sourceCol || isSuspended) return;
    setCurrentRequest(item);
    setLoadingChat(true);
    setIsChatOpen(true);
    try {
      let messagesRef;
      if (item.sourceCol === 'consultation_requests') {
        messagesRef = collection(db, 'consultation_requests', item.id, "chat", "chat", "Talk");
      } else if (item.sourceCol === 'emergency_lawyer') {
        messagesRef = collection(db, 'emergency_lawyer', item.id, "chat", "chat", "Talk");
      } else {
        messagesRef = collection(db, 'colleague_requests', item.id, "messages");
      }
      
      const q = query(messagesRef, orderBy("createdAt", "asc"));
      const snap = await getDocs(q);
      setChatHistory(snap.docs.map(d => d.data()));
    } catch (e) {
      console.error("Chat Error:", e);
      setChatHistory([]);
    } finally {
      setLoadingChat(false);
    }
  };

  const submitAdminIssue = async () => {
    const trimmedText = issueText.trim();
    if (trimmedText.length < 10) return;
    setIsSubmittingReport(true);
    try {
      const user = auth.currentUser;
      let finalRole = currentAdminData?.userType || currentAdminData?.role || "admin";
      let finalName = currentAdminData?.firstName || currentAdminData?.lastName || currentAdminData?.name || "أدمن النظام";
      let finalPhone = currentAdminData?.phoneNumber || currentAdminData?.phone || "";
      let finalNationalId = currentAdminData?.nationalId || "";
      let finalEmail = user?.email || currentAdminData?.email || "";

      if (user) {
        const userDocRef = doc(db, "users", user.uid);
        const userSnap = await getDoc(userDocRef);
        if (userSnap.exists()) {
          const userData = userSnap.data();
          finalName = `${userData.firstName || ''} ${userData.lastName || ''}`.trim() || userData.name || "أدمن النظام";
          finalPhone = userData.phoneNumber || userData.phone || "";
          finalNationalId = userData.nationalId || "";
          finalEmail = userData.email || user.email || "";
          finalRole = userData.userType || userData.role || finalRole;
        }
      }

      await addDoc(collection(db, "admin_issues"), {
        senderId: user?.uid || currentAdminData?.uid || "",
        senderRole: finalRole,
        senderName: finalName,
        senderPhone: finalPhone,
        NationalId: finalNationalId,
        email: finalEmail,
        text: trimmedText,
        status: "unassigned",
        handledBy: { adminId: null, adminName: null },
        isRead: false,
        createdAt: serverTimestamp()
      });

      toast({ title: t("تم إرسال البلاغ للآدمنز بنجاح") });
      setIssueText('');
      setIsReportModalOpen(false);
    } catch (error) {
      console.error("خطأ في إرسال البلاغ:", error);
      toast({ title: t("حدث خطأ أثناء إرسال البلاغ"), variant: "destructive" });
    } finally {
      setIsSubmittingReport(false);
    }
  };

  const submitOwnerIssue = async () => {
    const trimmedText = ownerIssueText.trim();
    if (trimmedText.length < 10) return;
    setIsSubmittingOwner(true);
    try {
      const user = auth.currentUser;
      let finalRole = currentAdminData?.userType || currentAdminData?.role || "admin";
      let finalName = currentAdminData?.firstName || currentAdminData?.lastName || t("أدمن النظام");
      let finalPhone = currentAdminData?.phoneNumber || "";
      let finalNationalId = currentAdminData?.nationalId || "";
      let finalEmail = user?.email || "";

      const ownerId = "XHRJQedcrcVNpSHGCwUWiCwlQdq2";
      
      const docRef = await addDoc(collection(db, "Owner_issues"), {
        senderId: user?.uid || "",
        senderRole: finalRole,
        senderName: finalName,
        senderPhone: finalPhone,
        NationalId: finalNationalId,
        email: finalEmail,
        text: trimmedText,
        status: "assigned",
        handledBy: { adminId: ownerId, adminName: "Mostafa Nagi" },
        isRead: false,
        createdAt: serverTimestamp()
      });

      await addDoc(collection(db, "notifications"), {
        title: `⚠️ بلاغ  من الأدمن ${finalName}`,
        message: trimmedText,
        senderName: finalName,
        senderId: user?.uid || "",
        targetUserId: ownerId,
        requestId: docRef.id,
        isRead: false,
        type: "owner_issue_report",
        createdAt: new Date().toISOString()
      });

      toast({ title: t("تم إرسال البلاغ للمستشار القانوني بنجاح") });
      setOwnerIssueText('');
      setIsOwnerModalOpen(false);
    } catch (error) {
      console.error("خطأ في إرسال بلاغ المستشار:", error);
      toast({ title: t("حدث خطأ أثناء الإرسال للمستشار"), variant: "destructive" });
    } finally {
      setIsSubmittingOwner(false);
    }
  };

  const formatTime = (s: number) => {
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    const pad = (n: number) => n < 10 ? `0${n}` : n;
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  };

  const filteredData = tableData.filter(item => 
    JSON.stringify(item).toLowerCase().includes(searchTerm.toLowerCase())
  );

  const UserLink = ({ id, name, role }: { id: string, name: string, role: string }) => (
    <button 
      onClick={(e) => { e.stopPropagation(); handleUserClick(id, name, role); }}
      className="text-blue-600 hover:text-blue-800 font-black decoration-dotted underline underline-offset-4 mx-1 outline-none"
    >
      {name || t("مستخدم")}
    </button>
  );

  const renderHumanReadableData = (item: any) => {
    const isColleague = item.sourceCol === 'colleague_requests';
    const isEmergency = item.sourceCol === 'emergency_lawyer';

    const firstPartyName = item.requesterName || item.clientName || t("غير معروف");
    const firstPartyId = item.requesterId || item.clientId;
    const isAssigned = item.status === 'assigned' || item.status === 'active' || !!item.assignedTo || item.status === 'completed' || !!item.lawyerId;
    const assignedLawyerName = item.acceptedOffer?.bidderName || item.assignedLawyerName || item.lawyerName || t("محامي");
    const assignedLawyerId = item.assignedTo || item.acceptedOffer?.bidderId || item.lawyerId;
    const finalPrice = item.acceptedOffer?.price || item.assignedLawyerFee || item.price || item.amount || t("غير محدد");
    
    const rawAddress = item.location?.address || item.clientLocation || (item.location?.lat ? `${t('خط عرض')}: ${item.location.lat.toFixed(4)}, ${t('خط طول')}: ${item.location.lng.toFixed(4)}` : null);
    const rawDate = item.createdAt || item.timestamp || item.date;
    const formattedDate = rawDate 
      ? new Date(rawDate?.toDate ? rawDate.toDate() : rawDate).toLocaleString('ar-EG', {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit'
        })
        : t('تاريخ غير متوفر');
        let serviceTypeLabel = t("طلب استشارة قانونية");
        if (isColleague) serviceTypeLabel = `${t('خدمة من زميل')} ${item.courtName ? `${t('في')} "${item.courtName}"` : item.location?.address ? `${t('في')} "${item.location.address}"` : ''}`;
        if (isEmergency) serviceTypeLabel = t("طلب محامي طوارئ");
    return (
      <div className="space-y-4">
        <div className="bg-white p-5 rounded-3xl border-r-4 border-blue-600 shadow-sm space-y-3">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <span className="text-[11px] font-bold px-3 py-1 bg-indigo-50 text-indigo-700 rounded-full">
            {isColleague ? `🤝 ${t('خدمة من زميل')}` : isEmergency ? `🚨 ${t('محامي طوارئ')}` : `⚖️ ${t('استشارة قانونية')}`}            </span>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold px-3 py-1 bg-slate-100 text-slate-600 rounded-full flex items-center gap-1.5">
                <Clock size={12} className="text-slate-400" />
                <span>{formattedDate}</span>
              </span>
              <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${item.status === 'completed' ? 'bg-emerald-50 text-emerald-600' : isAssigned ? 'bg-blue-50 text-blue-600' : 'bg-amber-50 text-amber-600'}`}>
              {item.status === 'completed' ? t('مكتمل') : isAssigned ? t('مُسند ') : t('قيد الانتظار')}
             </span>
            </div>
          </div>

          <p className="text-sm leading-relaxed text-slate-700 pt-1">
          {t('المستخدم')} <UserLink id={firstPartyId} name={firstPartyName} role="requester" />
          {t('طلب')} <span className="font-black text-slate-900">{serviceTypeLabel}</span>            
            {rawAddress && (
              <span className="flex items-center gap-1.5 text-xs text-slate-500 mt-1.5 bg-slate-50 p-2 rounded-xl w-fit">
                <MapPin size={14} className="text-rose-500 flex-shrink-0" />
                <span>{t('العنوان/المكان')}: {rawAddress}</span>
                 </span>
            )}

            {isAssigned ? (
              <span className="block mt-2">
              {t('وقبل بالعرض المقدم من المحامي')} <UserLink id={assignedLawyerId} name={assignedLawyerName} role="lawyer" /> 
              {t('بمبلغ')} <span className="font-black text-emerald-600">{finalPrice}$</span> 
            </span>
            ) : (
              <span className="text-amber-600 font-bold block mt-2 bg-amber-50 p-2.5 rounded-xl border border-amber-100 w-fit">⏳ الطلب قيد انتظار قبول العروض من المحامين حالياً.</span>
            )}
          </p>

          {isAssigned && (
            <button 
              onClick={() => openFullChat(item)} 
              className="w-full text-right bg-blue-50/70 hover:bg-blue-100/80 p-3.5 rounded-2xl border border-blue-100 transition-all group shadow-sm flex flex-col gap-1 mt-2"
            >
              <div className="flex items-center gap-2 text-[11px] font-black text-blue-700">
              <MessageSquare size={14}/> ✓ {t('والدردشة بينهما مفتوحة الآن للتواصل (اضغط لعرض الشات):')}
               </div>
            </button>
          )}
        </div>
      </div>
    );
  };

  if (checkingAuth) return <div className="h-screen flex items-center justify-center bg-slate-50">
  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-black"></div>
</div>

  const activeUid = auth.currentUser?.uid || currentAdminData?.uid || '';

  return (
    <div
      className={`min-h-screen bg-[#f8fafc] pt-20 sm:pt-24 px-3 sm:px-6 pb-12 ${isRtl ? 'text-right' : 'text-left'}`}
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      <main className="max-w-4xl mx-auto space-y-5">

        {/* شريط إجمالي الرصيد: يمين في العربي ويسار في الإنجليزي */}
        <div className="w-full flex justify-start">
          <button
            type="button"
            onClick={() => !isSuspended && router.push('/payments')}
            disabled={isSuspended}
            className={`inline-flex items-center gap-2 bg-white px-3.5 py-1.5 rounded-xl shadow-sm border border-blue-100/80 transition ${
              isSuspended ? 'opacity-30 grayscale cursor-not-allowed pointer-events-none' : 'hover:border-blue-300 hover:shadow cursor-pointer'
            }`}
          >
            <span className="w-6 h-6 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <Wallet size={15} strokeWidth={2.5} />
            </span>
            <span className="text-xs font-semibold text-slate-600">{t('إجمالي الرصيد')}</span>
            <span
              className="text-sm font-black text-blue-600 tracking-tight inline-flex items-baseline gap-1.5"
              dir={language === 'ar' ? 'rtl' : 'ltr'}
            >
              {language === 'ar' ? (
                <>
                  <span dir="ltr">{walletBalance.toFixed(2)}</span>
                  <span>{t('جنيه')}</span>
                </>
              ) : (
                <>
                  <span dir="ltr">{walletBalance.toFixed(2)}</span>
                  <span>{t('جنيه')}</span>
                </>
              )}
            </span>
          </button>
        </div>
        
        {/* Widget عداد مرتب الأدمن */}
<div className="bg-white p-4 rounded-3xl shadow-sm border border-slate-100 grid grid-cols-1 sm:grid-cols-3 items-center gap-4">
  
  <div 
    className={`flex justify-center ${
      language === 'ar' 
        ? 'sm:justify-start order-1 sm:order-1' 
        : 'sm:justify-end order-3 sm:order-3'
    }`}
  >
    <span className="text-xs font-bold text-slate-500">
      {t('عداد مرتب الأدمن')}
    </span>
  </div>

  {/* 2. العداد الزمني (مظلم وبهتان فوراً عند الريفرش ولحين جلب الداتا) */}
  <div className="flex justify-center order-2 sm:order-2">
    <div className={`group flex items-center gap-3 px-5 py-2 rounded-full transition-all shadow-sm bg-blue-600/10 text-blue-600 ${
      isSuspended || isSalaryStopped ? 'opacity-30 grayscale cursor-not-allowed' : ''
    }`}>
      <Timer size={18} className="animate-pulse" />
      <span className="text-sm font-mono font-black">{formatTime(seconds)}</span>
    </div>
  </div>

  <div 
    className={`flex justify-center ${
      language === 'ar' 
        ? 'sm:justify-end order-3 sm:order-3' 
        : 'sm:justify-start order-1 sm:order-1'
    }`}
  >
    {isSalaryStopped ? (
      <span className="text-rose-600 font-black text-xs bg-rose-50 px-4 py-2 rounded-2xl border border-rose-100 shadow-sm animate-pulse">
        🛑 {t('مرتبك موقوف من الإدارة')}
      </span>
    ) : (
      <Button 
        onClick={handleDownloadSalarySession} 
        disabled={isDownloadingSalary || isSuspended || !hasReachedTwoHours}
        className={`rounded-full px-5 py-2 h-auto text-xs font-black shadow-sm flex items-center gap-1.5 transition-all ${
          hasReachedTwoHours && !isSuspended 
            ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/20 shadow-lg animate-bounce' 
            : 'bg-slate-200 text-slate-400 cursor-not-allowed opacity-50 grayscale'
        }`}
      >
        {isDownloadingSalary ? <Loader2 className="animate-spin" size={14} /> : <Download size={14} />}
        <span>{t('تنزيل مدة العمل')} {hasReachedTwoHours ? '' : `(${t('حد أدني ساعتين')})`}</span>
      </Button>
    )}
  </div>
</div>


       <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-center gap-3 pt-1">
  
  <Card 
    onClick={() => !isSuspended && router.push('/admin/users-management')} 
    className={`p-2 w-36 h-28 rounded-2xl bg-white border-none shadow-sm flex flex-col items-center justify-center gap-1.5 ${restrictedClass} relative cursor-pointer hover:scale-105 transition-transform`}
  >
    <div className="w-10 h-10 rounded-xl bg-emerald-100 flex items-center justify-center text-emerald-600 shadow-sm">
      <UsersRound size={22} strokeWidth={2.5} />
    </div>
    <span className="font-semibold text-slate-700 text-sm text-center w-full">{t('إدارة حسابات المستخدمين')}</span>
  </Card>

  <Card 
    onClick={() => !isSuspended && setIsRequestsModalOpen(true)} 
    className={`p-2 w-36 h-28 rounded-2xl bg-white border-none shadow-sm flex flex-col items-center justify-center gap-1.5 ${restrictedClass} relative cursor-pointer hover:scale-105 transition-transform`}
  >
    <div className="w-10 h-10 rounded-xl bg-purple-100 flex items-center justify-center text-purple-600 shadow-sm">
      <Handshake size={22} strokeWidth={2.5} />
    </div>
    <span className="font-semibold text-slate-700 text-sm text-center w-full">{t('طلبات المستخدمين')}</span>
  </Card>

  <Card 
    onClick={() => setIsReportModalOpen(true)} 
    className={`p-2 w-36 h-28 rounded-2xl bg-white border-none shadow-sm flex flex-col items-center justify-center gap-1.5 ${restrictedClass} relative cursor-pointer hover:scale-105 transition-transform`}
  >
    <div className="w-10 h-10 rounded-xl bg-rose-100 flex items-center justify-center text-rose-600 shadow-sm">
      <AlertTriangle size={22} strokeWidth={2.5} />
    </div>
    <span className="font-semibold text-slate-700 text-sm text-center w-full">{t('إبلاغ عن مشكلة')}</span>
  </Card>

  <Card 
    onClick={() => !isSuspended && router.push('/admin/payouts')} 
    className={`p-2 w-36 h-28 rounded-2xl bg-white border-none shadow-sm flex flex-col items-center justify-center gap-1.5 ${restrictedClass} relative cursor-pointer hover:scale-105 transition-transform`}
  >
    {pendingPayoutsCount > 0 && (
      <span className="absolute -top-3 left-2 bg-rose-500 text-white text-[11px] px-2 py-0.5 rounded-full animate-bounce z-10 font-black border-2 border-white shadow-md">
        {pendingPayoutsCount}
      </span>
    )}
    <div className="w-10 h-10 rounded-xl bg-amber-100 flex items-center justify-center text-amber-600 shadow-sm text-lg">
      💸
    </div>
    <span className="font-semibold text-slate-700 text-sm text-center w-full">{t('طلبات سحب الأرباح')}</span>
  </Card>

  <Card 
    onClick={() => !isSuspended && router.push('/admin/pending-photos')} 
    className={`p-2 w-36 h-28 rounded-2xl bg-white border-none shadow-sm flex flex-col items-center justify-center gap-1.5 ${restrictedClass} relative cursor-pointer hover:scale-105 transition-transform`}
  >
    {pendingPhotosCount > 0 && (
      <span className="absolute -top-3 left-2 bg-rose-500 text-white text-[11px] px-2 py-0.5 rounded-full animate-bounce z-10 font-black border-2 border-white shadow-md">
        {pendingPhotosCount}
      </span>
    )}
    <div className="w-10 h-10 rounded-xl bg-amber-100 flex items-center justify-center text-amber-600 shadow-sm text-lg">
      📷
    </div>
    <span className="font-semibold text-slate-700 text-sm text-center w-full">{t('مراجعة الصور')}</span>
  </Card>

  <Card 
    onClick={() => !isSuspended && setIsAmeenOpen(true)} 
    className={`w-36 h-28 rounded-2xl bg-white border-none shadow-sm flex flex-col items-center justify-between overflow-hidden p-0 ${restrictedClass} relative cursor-pointer hover:scale-105 transition-transform`}
  >
    <div className="flex-1 w-full overflow-hidden bg-slate-100 flex items-center justify-center">
      <img
        src="/ameen-secret-keeper.jpg"
        alt={t('أمين سر')}
        className="w-full h-full object-cover object-[50%_4%] scale-[0.97] contrast-105"
      />
    </div>
    <span className="font-semibold text-slate-700 text-xs py-1 bg-white w-full text-center">{t('أمين سر')}</span>
  </Card>

  <Card 
    onClick={() => setIsOwnerModalOpen(true)} 
    className={`p-2 w-36 h-28 rounded-2xl bg-white border-none shadow-sm flex flex-col items-center justify-center gap-1.5 ${restrictedClass} relative cursor-pointer hover:scale-105 transition-transform`}
  >
    <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center text-slate-700 shadow-sm">
      <Send size={22} strokeWidth={2.5} />
    </div>
    <span className="font-semibold text-slate-700 text-xs text-center w-full leading-tight">
      {t('إبلاغ للمستشار القانوني')}
    </span>
  </Card>

</div>

        <Dialog open={isAmeenOpen} onOpenChange={setIsAmeenOpen}>
          <DialogContent
            onPointerDownOutside={(e) => e.preventDefault()}
            className="p-0 max-w-2xl h-[90dvh] sm:h-[80vh] flex flex-col overflow-hidden border-none shadow-2xl rounded-2xl"
          >
            <div className="sr-only">
              <DialogTitle>{t('المساعد الذكي')}</DialogTitle>
              <DialogDescription>{t('مساعد محامي لايڤ AI')}</DialogDescription>
            </div>
            <ChatDialog
              userType={currentAdminData?.userType || currentAdminData?.role || 'admin'}
              userName={currentAdminData?.firstName || 'أدمن'}
              userId={activeUid}
            />
          </DialogContent>
        </Dialog>

        {isRequestsModalOpen && (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-2 sm:p-6">
          <div 
            dir={language === 'ar' ? 'rtl' : 'ltr'} 
            className="bg-slate-50 rounded-[2.5rem] w-full max-w-4xl h-[92vh] flex flex-col shadow-2xl overflow-hidden border border-slate-200 animate-in fade-in zoom-in duration-200 text-right"
          >
              
              <div className="bg-white px-6 py-5 border-b flex justify-between items-center shadow-sm">
                <div className="space-y-1">
                <h3 className="font-black text-xl text-slate-900">{t('رصد طلبات المستخدمين')} (Live Monitoring)</h3>                  
                <p className="text-xs text-slate-500 font-bold">{t('متابعة الاستشارات، خدمات الزملاء، ومحامي الطوارئ لحظياً')}</p>
                </div>
                <button onClick={() => setIsRequestsModalOpen(false)} className="p-2.5 bg-slate-100 hover:bg-rose-50 hover:text-rose-600 rounded-full text-slate-500 transition-colors">
                  <X size={22} />
                </button>
              </div>

              <div className="p-4 bg-white border-b flex items-center gap-3 px-6">
                <Search size={18} className="text-slate-400" />
                <Input 
                  value={searchTerm} 
                  onChange={(e) => setSearchTerm(e.target.value)} 
                  placeholder={t('بحث')}
                  className="border-none bg-slate-50 focus-visible:ring-1 focus-visible:ring-blue-500 rounded-2xl h-11 text-sm font-bold"
                />
              </div>

              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
                {filteredData.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-20 space-y-3">
                    <Loader2 className="animate-spin text-blue-600" size={36} />
                    <p className="text-slate-400 font-bold text-sm">{t('جاري جلب الطلبات لحظياً أو لا توجد نتائج مطابقة')}</p>                  </div>
                ) : (
                  filteredData.map((item, index) => (
                    <div key={index} className="bg-white rounded-3xl p-2 shadow-sm border border-slate-100 hover:shadow-md transition-shadow">
                      {renderHumanReadableData(item)}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

{userDetailsModalOpen && (
  <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4">
    <div 
      dir={language === 'ar' ? 'rtl' : 'ltr'} 
      className="bg-white rounded-[2.5rem] w-full max-w-md p-6 shadow-2xl relative space-y-6 animate-in fade-in zoom-in duration-200"
    >
      <button onClick={() => setUserDetailsModalOpen(false)} className="absolute top-6 left-6 p-2 bg-slate-100 hover:bg-rose-50 hover:text-rose-600 rounded-full text-slate-500 transition-colors">
        <X size={20} />
      </button>
      
      <div className="text-center space-y-2 pt-2">
        <div className="w-14 h-14 bg-blue-50 rounded-full flex items-center justify-center mx-auto text-blue-600 border border-blue-100 shadow-sm">
          <UsersRound size={26} />
        </div>
        <h3 className="text-lg font-black text-slate-900">{t('بيانات المستخدم/المحامي')}</h3>
        <p className="text-xs text-slate-500 font-bold">{t('معلومات الملف الشخصي المسجلة بالنظام')}</p>
      </div>

              {loadingUserDetails ? (
                <div className="flex justify-center items-center py-10">
                  <Loader2 className="animate-spin text-blue-600" size={32} />
                </div>
              ) : (
                <div className="bg-slate-50 p-4 rounded-2xl space-y-3 border border-slate-100 text-sm">
                  <div className="flex justify-between items-center pb-2 border-b border-slate-200/60">
                  <span className="text-slate-400 font-bold text-xs">{t('الاسم')}:</span>
                                      <span className="font-black text-slate-900">
                      {userDetailsData ? `${userDetailsData.firstName || ''} ${userDetailsData.lastName || ''}`.trim() || userDetailsData.name || selectedUser?.name : selectedUser?.name || t('غير متوفر')}
                    </span>
                  </div>

                  <div className="flex justify-between items-center pb-2 border-b border-slate-200/60">
                    <span className="text-slate-400 font-bold text-xs">User ID:</span>
                    <span className="font-mono text-xs font-bold text-indigo-600 bg-indigo-50 px-2 py-1 rounded-lg">
                      {selectedUser?.id ||t('غير متوفر')}
                    </span>
                  </div>

                  <div className="flex justify-between items-center pb-2 border-b border-slate-200/60">
                  <span className="text-slate-400 font-bold text-xs">{t('الرقم القومي')} </span>                    <span className="font-mono text-xs font-black text-slate-800">
                      {userDetailsData?.nationalId || userDetailsData?.NationalId || t('غير مسجل')}
                    </span>
                  </div>

                  <div className="flex justify-between items-center">
                  <span className="text-slate-400 font-bold text-xs">{t('رقم التليفون')}:</span>
                  <span className="font-mono text-xs font-black text-emerald-600" dir="ltr">
                      {userDetailsData?.phoneNumber || userDetailsData?.phone ||t('غير مسجل')}
                    </span>
                  </div>
                </div>
              )}

              <Button onClick={() => setUserDetailsModalOpen(false)} className="w-full bg-slate-900 hover:bg-slate-800 text-white rounded-2xl h-12 font-black shadow-md">
              {t('إغلاق')}   
              </Button>
            </div>
          </div>
        )}

        {isChatOpen && (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4">
            <div className="bg-white rounded-[2.5rem] w-full max-w-xl h-[80vh] flex flex-col shadow-2xl overflow-hidden border border-slate-100 animate-in fade-in zoom-in duration-200">
              <div className="px-6 py-5 border-b flex justify-between items-center bg-slate-50">
                <div>
                <h3 className="text-base font-black text-slate-900">{t('سجل مراسلات الدردشة')} (Monitoring)</h3>                  <p className="text-[11px] text-slate-500 font-bold">رصد كامل لحوار الطرفين للفصل في النزاعات</p>
                </div>
                <button onClick={() => setIsChatOpen(false)} className="p-2 hover:bg-slate-200 rounded-full text-slate-500 transition-colors">
                  <X size={20} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/50">
                {loadingChat ? (
                  <div className="flex justify-center items-center h-full"><Loader2 className="animate-spin text-blue-600" size={36} /></div>
                ) : chatHistory.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full text-slate-400 text-xs font-bold space-y-2">
                    <MessageSquare size={32} className="text-slate-300" />
                    <p>{t('لا توجد رسائل مسجلة في شات هذا الطلب حتى الآن')}</p>
                    </div>
                ) : (
                  chatHistory.map((msg, idx) => (
                    <div key={idx} className="bg-white p-3.5 rounded-2xl border border-slate-100 shadow-sm space-y-1">
                      <div className="flex justify-between text-[10px] text-slate-400 font-bold">
                        <span className="text-indigo-600">{msg.senderName || msg.senderId}</span>
                        <span>{msg.createdAt ? new Date(msg.createdAt?.toDate ? msg.createdAt.toDate() : msg.createdAt).toLocaleTimeString('ar-EG') : ''}</span>
                      </div>
                      <p className="font-bold text-slate-800 text-xs leading-relaxed">{msg.message || msg.text || t('محتوى رسالة')}</p>
                    </div>
                  ))
                )}
              </div>

              <div className="p-4 bg-white border-t">
                <Button onClick={() => setIsChatOpen(false)} className="w-full bg-slate-900 hover:bg-slate-800 text-white rounded-2xl h-12 font-black">
                {t('إغلاق')}   
                </Button>
              </div>
            </div>
          </div>
        )}

        {isReportModalOpen && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-[2rem] w-full max-w-lg p-6 shadow-2xl relative space-y-6 animate-in fade-in zoom-in duration-200">
              <button onClick={() => setIsReportModalOpen(false)} className="absolute top-6 left-6 text-slate-400 hover:text-slate-600 transition-colors">
                <X size={20} />
              </button>
              <div className="text-center space-y-3 pt-2">
                <div className="w-12 h-12 bg-rose-50 rounded-full flex items-center justify-center mx-auto text-rose-500 border border-rose-100">
                  <AlertTriangle size={24} />
                </div>
                <h2 className="text-lg font-black text-slate-900">{t('إبلاغ عن مشكلة')}</h2>
                </div>
              <Textarea 
                value={issueText} 
                onChange={(e) => setIssueText(e.target.value)} 
                placeholder={t('التفاصيل')}
                className="min-h-[120px] rounded-2xl bg-slate-50 border-slate-200 text-sm font-bold p-4"
              />
              <div className="flex gap-3">
                <Button onClick={() => setIsReportModalOpen(false)} variant="outline" className="flex-1 rounded-2xl h-12 font-black border-slate-200">إلغاء</Button>
                <Button onClick={submitAdminIssue} disabled={isSubmittingReport || issueText.trim().length < 10} className="flex-1 bg-rose-600 hover:bg-rose-700 text-white rounded-2xl h-12 font-black shadow-lg shadow-rose-600/20">
                  {isSubmittingReport ? <Loader2 className="animate-spin" size={18} /> : t('إرسال')}
                </Button>
              </div>
            </div>
          </div>
        )}

        {isOwnerModalOpen && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-[2rem] w-full max-w-lg p-6 shadow-2xl relative space-y-6 animate-in fade-in zoom-in duration-200">
              <button onClick={() => setIsOwnerModalOpen(false)} className="absolute top-6 left-6 text-slate-400 hover:text-slate-600 transition-colors">
                <X size={20} />
              </button>
              <div className="text-center space-y-3 pt-2">
                <div className="w-12 h-12 bg-slate-100 rounded-full flex items-center justify-center mx-auto text-slate-900 shadow-sm">
                  <Send size={22} />
                </div>
                <h2 className="text-lg font-black text-slate-900">{t('بلاغ للمستشار القانوني')} (Mostafa Nagi)</h2>
              </div>
              <Textarea 
                value={ownerIssueText} 
                onChange={(e) => setOwnerIssueText(e.target.value)} 
                placeholder={t('اكتب هنا')}
                className="min-h-[120px] rounded-2xl bg-slate-50 border-slate-200 text-sm font-bold p-4"
              />
              <div className="flex gap-3">
                <Button onClick={() => setIsOwnerModalOpen(false)} variant="outline" className="flex-1 rounded-2xl h-12 font-black border-slate-200">إلغاء</Button>
                <Button onClick={submitOwnerIssue} disabled={isSubmittingOwner || ownerIssueText.trim().length < 10} className="flex-1 bg-slate-900 hover:bg-slate-800 text-white rounded-2xl h-12 font-black shadow-lg">
                {isSubmittingOwner ? <Loader2 className="animate-spin" size={18} /> : t('إرسال للمستشار')}
                </Button>
              </div>
            </div>
          </div>
        )}

      </main>
    </div>
  );
}

export function PendingPhotosButton() {
  return (
    <Link href="/admin/pending-photos">
      <Button variant="outline" className="rounded-2xl font-bold flex items-center gap-2 border-amber-300 bg-amber-50/50 hover:bg-amber-100/50 text-amber-900">
        <Camera className="w-4 h-4 text-amber-600" />
        <span>مراجعة الصور المعلقة</span>
      </Button>
    </Link>
  );
}