'use client';

import React, { useState, useEffect, useRef } from 'react';
import { db, auth } from '@/lib/firebase';
import { 
  collection, query, where, onSnapshot, 
  doc, limit, orderBy, updateDoc, serverTimestamp, getDoc, arrayUnion, addDoc, or 
} from 'firebase/firestore';
import { Loader2, User, ArrowRight, ArrowLeft, Search, Mail, AlertTriangle, Fingerprint, Send, Phone, Check, ChevronDown, FileText } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useLanguage } from '@/components/language-switcher';

interface ReplyType {
  senderId: string;
  senderName: string;
  senderRole: string;
  text: string;
  createdAt: any;
  readBy?: string[];
}

interface MessageType {
  id: string;
  subject?: string;
  content?: string; 
  text?: string;        
  message?: string;
  senderId?: string;
  senderName?: string;
  senderRole?: string;
  receiverId?: string;
  receiverName?: string;
  nationalId?: string;
  NationalId?: string;
  phoneNumber?: string;
  phone?: string;       
  senderPhone?: string; 
  isRead?: boolean;
  createdAt?: any;
  type?: string;
  status?: string;
  collectionSource?: string;
  openedBy?: string;
  adminProcedures?: string;
  completedAt?: any;
  handledBy?: {
    adminId?: string | null;
    adminName?: string | null;
  };
  replies?: ReplyType[];
}

export default function MessagesPage() {
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [currentUserRole, setCurrentUserRole] = useState<string>('client');
  const [currentUserName, setCurrentUserName] = useState<string>('مستخدم');
  const [messages, setMessages] = useState<MessageType[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedMsg, setSelectedMsg] = useState<MessageType | null>(null);
  const { t, language } = useLanguage();
  
  const [showReplyBox, setShowReplyBox] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  /* {* حالات المودال الخاص بإجراءات الأدمن وإنهاء البلاغ - هنا فقط *} */
  const [openProceduresModal, setOpenProceduresModal] = useState(false);
  const [targetIssueForCompletion, setTargetIssueForCompletion] = useState<MessageType | null>(null);
  const [proceduresText, setProceduresText] = useState('');
  const [savingProcedures, setSavingProcedures] = useState(false);
  const [activeDropdownId, setActiveDropdownId] = useState<string | null>(null);

  useEffect(() => {
    let unsubMsgs: (() => void) | undefined;
    let unsubAdminIssues: (() => void) | undefined;
    let unsubOwnerIssues: (() => void) | undefined;

    const unsubAuth = auth.onAuthStateChanged(async (user) => {
      if (!user) { 
        setLoading(false); 
        return; 
      }
      
      setCurrentUserId(user.uid);

      let userIsAdmin = false;
      let userRole = 'client';
      let userName = user.displayName || 'مستخدم';
      
      try {
        const userDoc = await getDoc(doc(db, 'users', user.uid));
        if (userDoc.exists()) {
          const userData = userDoc.data();
          userRole = userData.userType || userData.role || 'client';
          userName = userData.name || userData.fullName || user.displayName || 'مستخدم';
          if (userData.userType === 'admin' || userData.userType === 'manager' || userData.isOwner || userData.isAdmin || user.email === 'mostafanagi1987@gmail.com') {
            userIsAdmin = true;
          }
        }
      } catch (e) {
        console.error("Error checking userType:", e);
      }
      
      if (user.email === 'mostafanagi1987@gmail.com') {
        userIsAdmin = true;
      }

      setIsAdmin(userIsAdmin);
      setCurrentUserRole(userRole);
      setCurrentUserName(userName);

      let personalMsgs: MessageType[] = [];
      let adminIssues: MessageType[] = [];
      let ownerIssues: MessageType[] = [];

      const updateAllMessages = () => {
        const allRawItems = [...personalMsgs, ...adminIssues, ...ownerIssues];
        const uniqueItems = Array.from(new Map(allRawItems.map(item => [item.id, item])).values());

        /* {* ترتيب الرسائل والبلاغات: المكتمل ينزل للأسفل والجديد والمفتوح في الأعلى - هنا فقط *} */
        const combined = uniqueItems.sort((a, b) => {
          const isACompleted = a.status === 'completed';
          const isBCompleted = b.status === 'completed';

          if (isACompleted && !isBCompleted) return 1;
          if (!isACompleted && isBCompleted) return -1;

          const timeA = a.createdAt?.seconds || (typeof a.createdAt === 'string' ? new Date(a.createdAt).getTime() / 1000 : 0);
          const timeB = b.createdAt?.seconds || (typeof b.createdAt === 'string' ? new Date(b.createdAt).getTime() / 1000 : 0);
          return timeB - timeA;
        });

        setMessages(combined);
        setLoading(false);
      };

      try {
        const qMessages = userIsAdmin 
          ? query(
              collection(db, 'messages'), 
              or(
                where('senderId', '==', user.uid),
                where('receiverId', '==', user.uid)
              ), 
              limit(50)
            )
          : query(
              collection(db, 'messages'), 
              where('receiverId', '==', user.uid), 
              limit(50)
            );
        
        unsubMsgs = onSnapshot(qMessages, (snapMsgs) => {
          personalMsgs = snapMsgs.docs.map(d => {
            const data = d.data();
            return { 
              id: d.id, 
              ...data,
              collectionSource: 'messages',
              subject: data.subject || (data.type === 'direct_admin_message' ? t('رسالة مباشرة من الإدارة') : t('رسالة جديدة')),
              text: data.message || data.text || data.content || ''
            } as MessageType;
          });
          updateAllMessages();
        }, (error) => {
          console.error("Messages snapshot error:", error);
          setLoading(false);
        });

        const qAdminIssues = query(collection(db, 'admin_issues'), limit(50));
          
        unsubAdminIssues = onSnapshot(qAdminIssues, (snapAdminIssues) => {
          const adminIssuesList = snapAdminIssues.docs.map(d => {
            const data = d.data();
            return {
              id: d.id,
              ...data,
              senderId: data.senderId || data.userId || '',
              subject: data.subject || '',
              text: data.text || data.message || '',
              type: 'issue_report',
              collectionSource: 'admin_issues'
            } as MessageType;
          });

          /* {* الفلترة الصحيحة لبلاغات المستخدمين العامة admin_issues *} */
          adminIssues = adminIssuesList.filter(issue => {
            const isOwnerOfIssue = issue.senderId === user.uid;

            // إذا كان المستخدم الحالي هو صاحب البلاغ، يظهر له بجميع حالاته
            if (isOwnerOfIssue) return true;

            // للأدمنز: البلاغ يظهر إذا كان غير مسند unassigned، أو إذا كان مسنداً لهذا الأدمن تحديداً
            if (userIsAdmin) {
              const status = issue.status || 'unassigned';
              if (status === 'unassigned' || !issue.handledBy?.adminId) {
                return true;
              }
              return issue.handledBy.adminId === user.uid;
            }

            return false;
          });

          updateAllMessages();
        }, (err) => {
          console.error("Admin issues error:", err);
        });
        
        const qOwnerIssues = query(collection(db, 'Owner_issues'), limit(50));
          
        unsubOwnerIssues = onSnapshot(qOwnerIssues, (snapOwnerIssues) => {
          const rawOwnerIssues = snapOwnerIssues.docs.map(d => {
            const data = d.data();
            return {
              id: d.id,
              ...data,
              senderId: data.senderId || data.userId || '',
              subject: data.subject || ` ${t('بلاغ للمستشار القانوني')}`,
              text: data.text || data.message || '',
              type: 'owner_issue_report',
              collectionSource: 'Owner_issues'
            } as MessageType;
          });

          /* {* الفلترة الخاصة بـ Owner_issues: حصرية بين الأدمنز والسوبر أدمن فقط *} */
          ownerIssues = rawOwnerIssues.filter(issue => {
            // لا تظهر إطلاقاً للمستخدمين العاديين
            if (!userIsAdmin) return false;

            const isOwnerOfIssue = issue.senderId === user.uid;
            // الأدمن مرسل البلاغ يراه دائماً
            if (isOwnerOfIssue) return true;

            const status = issue.status || 'unassigned';
            const handledAdminId = issue.handledBy?.adminId || issue.openedBy;

            if (status === 'unassigned' || !handledAdminId) return true;
            return handledAdminId === user.uid;
          });

          updateAllMessages();
        }, (err) => {
          console.error("Owner issues error:", err);
        });

      } catch (err) {
        console.error("Query setup error:", err);
        setLoading(false);
      }
    });

    return () => {
      unsubAuth();
      if (unsubMsgs) unsubMsgs();
      if (unsubAdminIssues) unsubAdminIssues();
      if (unsubOwnerIssues) unsubOwnerIssues();
    };
  }, []);

  const handleMarkReplyAsRead = async (replyIndex: number) => {
    if (!selectedMsg || !currentUserId) return;
    
    const replies = [...(selectedMsg.replies || [])];
    const targetReply = replies[replyIndex];
    
    if (targetReply && targetReply.senderId !== currentUserId) {
      const readByArr = Array.isArray(targetReply.readBy) ? targetReply.readBy : [];
      if (!readByArr.includes(currentUserId)) {
        targetReply.readBy = [...readByArr, currentUserId];
        
        const targetCollection = selectedMsg.collectionSource || 'messages';
        try {
          await updateDoc(doc(db, targetCollection, selectedMsg.id), {
            replies: replies
          });
          setSelectedMsg({ ...selectedMsg, replies });
        } catch (error) {
          console.error("Error marking reply as read:", error);
        }
      }
    }
  };

  const handleOpenMessage = async (msg: MessageType) => {
    setSelectedMsg({ ...msg, isRead: true });
    setShowReplyBox(false);
    setReplyText('');
    
    setMessages(prev => prev.map(m => m.id === msg.id ? { ...m, isRead: true } : m));

    try {
      const targetCollection = msg.collectionSource || 'messages';
      const updatePayload: any = { isRead: true };

      // {* منع إسناد البلاغ وتغيير حالته إذا كان الذي يفتحه هو صاحب البلاغ الأصلي نفسه *}
      if (isAdmin && (msg.type === 'issue_report' || msg.type === 'owner_issue_report')) {
        if (!msg.handledBy?.adminId && msg.senderId !== currentUserId) {
          updatePayload.status = 'opened';
          updatePayload.openedBy = currentUserId;
          updatePayload['handledBy.adminId'] = currentUserId;
          updatePayload['handledBy.adminName'] = currentUserName;
        }
      }

      await updateDoc(doc(db, targetCollection, msg.id), updatePayload);
    } catch (error) {
      console.error("Error updating message status:", error);
    }
  };

  /* {* دالة حفظ إجراءات الأدمن وتحويل الحالة إلى completed - هنا فقط *} */
  const handleSaveProceduresAndComplete = async () => {
    if (!targetIssueForCompletion || !proceduresText.trim()) return;
    setSavingProcedures(true);

    try {
      const targetCollection = targetIssueForCompletion.collectionSource || 'admin_issues';
      
      const updatePayload = {
        status: 'completed',
        adminProcedures: proceduresText.trim(),
        completedAt: new Date(),
        completedByAdminId: currentUserId,
        completedByAdminName: currentUserName
      };

      await updateDoc(doc(db, targetCollection, targetIssueForCompletion.id), updatePayload);

      setOpenProceduresModal(false);
      setTargetIssueForCompletion(null);
      setProceduresText('');

      if (selectedMsg && selectedMsg.id === targetIssueForCompletion.id) {
        setSelectedMsg({
          ...selectedMsg,
          status: 'completed',
          adminProcedures: proceduresText.trim()
        });
      }
    } catch (error) {
      console.error("Error saving procedures:", error);
    } finally {
      setSavingProcedures(false);
    }
  };

  const handleSendReply = async () => {
    if (!selectedMsg || !replyText.trim() || !currentUserId || selectedMsg.status === 'completed') return;
    setSendingReply(true);

    try {
      const newReply: ReplyType = {
        senderId: currentUserId,
        senderName: currentUserName,
        senderRole: currentUserRole || 'admin',
        text: replyText.trim(),
        createdAt: new Date()
      };

      const targetCollection = selectedMsg.collectionSource || 'messages';
      
      const updateData: any = {
        replies: arrayUnion(newReply),
        isRead: false
      };

      await updateDoc(doc(db, targetCollection, selectedMsg.id), updateData);

      if (selectedMsg.type === 'direct_admin_message') {
        const recipientId = currentUserId === selectedMsg.senderId 
          ? selectedMsg.receiverId 
          : selectedMsg.senderId;

        if (recipientId && recipientId !== currentUserId) {
          await addDoc(collection(db, 'notifications'), {
            title: `💬 رد جديد من ${currentUserName}`,
            message: replyText.trim(),
            senderName: currentUserName,
            senderId: currentUserId,
            targetUserId: recipientId,
            requestId: selectedMsg.id,
            isRead: false,
            createdAt: new Date().toISOString(),
            type: 'direct_admin_message'
          });
        }
      }

      const updatedReplies = [...(selectedMsg.replies || []), newReply];
      setSelectedMsg({ ...selectedMsg, replies: updatedReplies, isRead: true });
      setReplyText('');
      setShowReplyBox(false);
    } catch (error) {
      console.error("Error sending reply:", error);
    } finally {
      setSendingReply(false);
    }
  };

  if (loading) return (
    <div className="h-screen flex items-center justify-center bg-slate-50">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-rose-600"></div>
    </div>
  );

  const myRepliesCount = selectedMsg?.replies?.filter(r => r.senderId === currentUserId).length || 0;
  const isSelectedMsgCompleted = selectedMsg?.status === 'completed';
  const reachedLimit = myRepliesCount >= 3 || isSelectedMsgCompleted;

  return (
    <div className="h-[calc(100vh-5rem)] w-full bg-[#f8fafc] p-3 sm:p-5 overflow-hidden flex flex-col dir-rtl">
      <div className="max-w-6xl mx-auto w-full h-full flex flex-col overflow-hidden">
        {!selectedMsg ? (
          <div className="flex flex-col h-full overflow-hidden">
            
            <div className="flex flex-col gap-3 mb-3 flex-shrink-0">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2 flex-shrink-0">
                  <div className="w-10 h-10 rounded-xl overflow-hidden shadow-sm bg-black border border-slate-900 flex items-center justify-center">
                    <img 
                      src="/logo.jpg" 
                      alt="LawyerLive Logo" 
                      className="w-full h-full object-contain" 
                    />
                  </div>
                  <div className="bg-white p-2 rounded-xl shadow-sm border border-slate-100 flex items-center justify-center">
                    <Mail className="text-rose-600" size={20} />
                  </div>
                </div>
                <div className="text-start">
                  <h1 className="text-lg md:text-xl font-black text-slate-800 m-0 leading-none">{t('البريد')}</h1>
                  <p className="text-[10px] md:text-[11px] text-slate-400 font-bold m-0 mt-1">{t('متابعة دقيقة لكل رسائل وبلاغات المنصة')}</p>
                </div>
              </div>
  
              <div className="relative w-full">
                <Search className="absolute start-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                <Input 
                  placeholder={t('بحث')} 
                  className="ps-10 py-4 rounded-xl border-none shadow-sm font-bold bg-white w-full text-xs"
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
            </div>
  
            {/* {* قائمة الرسائل والكروت - السكرول المنفصل هنا فقط *} */}
            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 pl-1 custom-scrollbar pb-4">
              {messages.length === 0 ? (
                <div className="text-center py-16 bg-white rounded-3xl shadow-sm">
                  <Mail className="mx-auto text-slate-200 mb-2" size={36} />
                  <p className="text-slate-400 font-black text-xs">{t('لا توجد رسائل أو بلاغات')}</p>
                </div>
              ) : (
                messages.filter(m => 
                  (m.senderName || '').includes(searchQuery) || 
                  (m.subject || '').includes(searchQuery) ||
                  (m.text || '').includes(searchQuery)
                ).map(msg => {
                  
                  const isIssue = msg.type === 'issue_report' || msg.type === 'owner_issue_report';
                  const replies = msg.replies || [];
                  const lastReply = replies.length > 0 ? replies[replies.length - 1] : null;
                  const isLastReplyFromOther = lastReply && lastReply.senderId !== currentUserId;
                  const isLastReplyReadByMe = lastReply && Array.isArray(lastReply.readBy) && lastReply.readBy.includes(currentUserId || '');
                  
                  const hasUnreadReplies = isLastReplyFromOther && !isLastReplyReadByMe;

                  const shouldHighlight = isAdmin 
                    ? (hasUnreadReplies || (msg.isRead === false && msg.senderId !== currentUserId) || (isIssue && (!msg.handledBy?.adminId || msg.status === 'unassigned')))
                    : (hasUnreadReplies || (msg.isRead === false && msg.receiverId === currentUserId && (!lastReply || lastReply.senderId !== currentUserId)));
  
                  const isCompleted = msg.status === 'completed';

                  return (
                    <Card 
                      key={msg.id} 
                      onClick={() => handleOpenMessage(msg)}
                      className={`p-3.5 md:p-4 my-1.5 mx-1 rounded-2xl border-none cursor-pointer transition-all flex items-center justify-between gap-3 relative
                        ${isCompleted 
                          ? 'bg-slate-100/70 opacity-60 grayscale-[30%] shadow-none' 
                          : shouldHighlight
                            ? 'bg-white ring-2 ring-rose-500 shadow-md' 
                            : 'bg-white/80 hover:bg-white shadow-sm'}`}
                    >
                      <div className="flex items-center gap-3 overflow-hidden flex-1">
                        <div className={`w-10 h-10 flex-shrink-0 rounded-xl flex items-center justify-center 
                          ${isCompleted ? 'bg-slate-300 text-slate-600' : isIssue ? 'bg-rose-100/90 text-rose-600' : 'bg-slate-800 text-white'}`}>
                          {isIssue ? <AlertTriangle className="h-4 w-4 stroke-[2.5]" /> : <User size={18}/>}
                        </div>
                        
                        <div className="overflow-hidden text-start flex-1 min-w-0">
                          <p className="text-xs md:text-sm font-black text-slate-900 truncate mb-0.5">
                            {isIssue ? `${t(' بلاغ مشكلة من')} ${msg.senderName || t('مستخدم')}` : (msg.senderName || t('أدمن'))}
                          </p>
                          <p className="text-[11px] md:text-xs font-bold text-slate-500 truncate">
                            {msg.subject} - {msg.text}
                          </p>
                        </div>
                      </div>
  
                      <div className="text-end flex-shrink-0 flex flex-col items-end justify-center gap-1">
                        <div className="flex items-center gap-1 justify-end">
                          
                          {/* {* الدروب منيو تظهر حصرياً للأدمن، بينما غير الأدمن تظهر له شارة نصية ثابتة *} */}
                          {isIssue && (
                            isAdmin ? (
                              msg.status === 'unassigned' || !msg.status ? (
                                <span className="bg-rose-100 text-rose-600 text-[9px] px-2 py-0.5 rounded-full font-black">
                                  unassigned
                                </span>
                              ) : msg.status === 'completed' ? (
                                <span className="bg-slate-200 text-slate-600 text-[9px] px-2 py-0.5 rounded-full font-black">
                                  completed
                                </span>
                              ) : (
                                <div className="relative inline-block text-right" onClick={(e) => e.stopPropagation()}>
                                  <button
                                    type="button"
                                    onClick={() => setActiveDropdownId(activeDropdownId === msg.id ? null : msg.id)}
                                    className="text-[9px] px-2 py-0.5 rounded-full font-black flex items-center gap-1 transition-all bg-rose-100 text-rose-600 hover:bg-rose-200"
                                  >
                                    <span>{msg.status || 'opened'}</span>
                                    <ChevronDown size={11} />
                                  </button>

                                  {activeDropdownId === msg.id && (
                                    <div className="absolute left-0 mt-1 w-28 bg-white rounded-xl shadow-xl border border-slate-100 z-50 py-1 animate-in fade-in zoom-in-95">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setActiveDropdownId(null);
                                        }}
                                        className="w-full text-right px-3 py-1.5 text-[10px] font-black text-slate-700 hover:bg-rose-50 flex items-center justify-between"
                                      >
                                        <span>opened</span>
                                        {msg.status === 'opened' && <Check size={12} className="text-rose-600" />}
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => {
                                          setActiveDropdownId(null);
                                          setTargetIssueForCompletion(msg);
                                          setProceduresText(msg.adminProcedures || '');
                                          setOpenProceduresModal(true);
                                        }}
                                        className="w-full text-right px-3 py-1.5 text-[10px] font-black text-slate-700 hover:bg-rose-50 flex items-center justify-between"
                                      >
                                        <span>completed</span>
                                        {msg.status === 'completed' && <Check size={12} className="text-rose-600" />}
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )
                            ) : (
                              <span className={`text-[9px] px-2 py-0.5 rounded-full font-black ${
                                msg.status === 'completed' ? 'bg-slate-200 text-slate-600' : 'bg-rose-100 text-rose-600'
                              }`}>
                                {msg.status || 'opened'}
                              </span>
                            )
                          )}

                          {shouldHighlight && (
                            <span className="bg-rose-600 text-white text-[9px] px-2 py-0.5 rounded-full font-black animate-pulse">
                              {t('New')}
                            </span>
                          )}
                        </div>
  
                        <div className="text-[10px] font-bold text-slate-400 leading-tight">
                          <span className="block text-rose-500 font-black">
                            {msg.createdAt?.toDate ? msg.createdAt.toDate().toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-US') : (typeof msg.createdAt === 'string' ? new Date(msg.createdAt).toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-US') : t('الآن'))}
                          </span>
                          <span>
                            {msg.createdAt?.toDate ? msg.createdAt.toDate().toLocaleTimeString(language === 'ar' ? 'ar-EG' : 'en-US', {hour: '2-digit', minute:'2-digit'}) : (typeof msg.createdAt === 'string' ? new Date(msg.createdAt).toLocaleTimeString(language === 'ar' ? 'ar-EG' : 'en-US', {hour: '2-digit', minute:'2-digit'}) : '')}
                          </span>
                        </div>
                      </div>
                    </Card>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <div className="h-full flex flex-col max-w-4xl mx-auto py-1 animate-in fade-in slide-in-from-bottom-4 overflow-hidden w-full">
            <div className="flex-shrink-0">
              <Button variant="ghost" onClick={() => setSelectedMsg(null)} className="mb-2 font-black flex items-center gap-1.5 rounded-xl text-slate-600 text-xs">
                {language === 'ar' ? <ArrowRight size={16} /> : <ArrowLeft size={16} />} {t('العودة للبريد')}
              </Button>
            </div>
  
            <Card className="flex-1 overflow-y-auto p-4 md:p-6 rounded-3xl shadow-lg border-none bg-white text-start custom-scrollbar flex flex-col">

              <div className="flex items-center justify-between mb-3 pb-3 border-b border-slate-100 flex-shrink-0">
                <div className="flex items-center gap-3">
                  {(selectedMsg.type === 'issue_report' || selectedMsg.type === 'owner_issue_report') && (
                    <div className="p-2.5 bg-rose-100/80 text-rose-600 rounded-xl flex-shrink-0">
                      <AlertTriangle className="w-5 h-5 stroke-[2.5]" />
                    </div>
                  )}

                  <div className="flex flex-col justify-center text-start space-y-1">
                    <p className="text-xs font-bold text-slate-400 flex items-center gap-1.5 m-0 leading-none">
                      <span>{t('المرسل')}:</span>
                      <span className="text-slate-800 font-black">{selectedMsg.senderName || t('الإدارة')}</span>
                    </p>

                    {(selectedMsg.phoneNumber || selectedMsg.phone || selectedMsg.senderPhone) && (
                      <p className="text-xs font-bold text-slate-400 flex items-center gap-1.5 m-0 leading-none">
                        <span>{t('الهاتف')}:</span>
                        <span className="text-slate-700 font-mono dir-ltr inline-block">
                          {selectedMsg.phoneNumber || selectedMsg.phone || selectedMsg.senderPhone}
                        </span>
                      </p>
                    )}

                    {(selectedMsg.NationalId || selectedMsg.nationalId) && (
                      <p className="text-xs font-bold text-slate-400 flex items-center gap-1.5 m-0 leading-none">
                        <span>{t('الرقم القومي')}:</span>
                        <span className="text-slate-700 font-mono dir-ltr inline-block">
                          {selectedMsg.NationalId || selectedMsg.nationalId}
                        </span>
                      </p>
                    )}
                  </div>
                </div>

                {/* {* عرض حالة البلاغ والتاريخ فوق بعض أعلى اليسار داخل تفاصيل الوثيقة - هنا فقط *} */}
                <div className="text-end flex-shrink-0 flex flex-col items-end gap-1">
                  {(selectedMsg.type === 'issue_report' || selectedMsg.type === 'owner_issue_report') && (
                    <span className={`text-[9px] px-2.5 py-0.5 rounded-full font-black ${
                      selectedMsg.status === 'completed' 
                        ? 'bg-slate-200 text-slate-700' 
                        : 'bg-rose-100 text-rose-600'
                    }`}>
                      {selectedMsg.status || 'opened'}
                    </span>
                  )}
                  <p className="text-[10px] md:text-xs font-black text-rose-500 mb-0">
                    {selectedMsg.createdAt?.toDate ? selectedMsg.createdAt.toDate().toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-US') : (typeof selectedMsg.createdAt === 'string' ? new Date(selectedMsg.createdAt).toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-US') : '')}
                  </p>
                  <p className="text-[10px] md:text-xs font-black text-slate-400">
                    {selectedMsg.createdAt?.toDate ? selectedMsg.createdAt.toDate().toLocaleTimeString(language === 'ar' ? 'ar-EG' : 'en-US', {hour: '2-digit', minute:'2-digit'}) : (typeof selectedMsg.createdAt === 'string' ? new Date(selectedMsg.createdAt).toLocaleTimeString(language === 'ar' ? 'ar-EG' : 'en-US', {hour: '2-digit', minute:'2-digit'}) : '')}
                  </p>
                </div>
              </div>
  
              <div className="p-4 bg-slate-50 rounded-2xl text-xs md:text-sm font-bold text-slate-700 leading-relaxed mb-4 whitespace-pre-wrap">
                {selectedMsg.text}
              </div>

              {/* {* طباعة حقل إجراءات الأدمن داخل وثيقة البلاغ إذا كانت مسجلة - هنا فقط *} */}
              {selectedMsg.adminProcedures && (
                <div className="p-4 bg-emerald-50/80 border border-emerald-200/60 rounded-2xl text-xs md:text-sm font-bold text-emerald-900 leading-relaxed mb-4 text-start">
                  <div className="flex items-center gap-1.5 text-emerald-700 font-black mb-1.5">
                    <FileText size={16} />
                    <span>{t('إجراءات الأدمن')}</span>
                  </div>
                  <p className="m-0 whitespace-pre-wrap text-emerald-800">{selectedMsg.adminProcedures}</p>
                </div>
              )}
  
              {selectedMsg.replies && selectedMsg.replies.length > 0 && (
                <div className="space-y-2.5 mb-4">
                  <h3 className="text-xs font-black text-slate-400">{t('الردود السابقة')}</h3>
                  {selectedMsg.replies.map((reply, idx) => {
                    const isFromOther = reply.senderId !== currentUserId;
                    const isReadByMe = Array.isArray(reply.readBy) && reply.readBy.includes(currentUserId || '');
                    const isUnreadReply = isFromOther && !isReadByMe;
  
                    return (
                      <div 
                        key={idx} 
                        onClick={() => handleMarkReplyAsRead(idx)}
                        className={`p-3.5 rounded-xl text-start transition-all cursor-pointer ${
                          isUnreadReply 
                            ? 'border-2 border-rose-500 bg-rose-50/30 shadow-sm' 
                            : 'bg-slate-100/70 border border-transparent'
                        }`}
                      >
                        <div className="flex justify-between items-center mb-1">
                          <span className="text-xs font-black text-slate-800">
                            {reply.senderName} ({reply.senderRole === 'admin' ? t('أدمن') : reply.senderRole})
                          </span>
                          <span className="text-[9px] text-slate-400">
                            {reply.createdAt?.toDate ? reply.createdAt.toDate().toLocaleString(language === 'ar' ? 'ar-EG' : 'en-US') : (typeof reply.createdAt === 'string' ? new Date(reply.createdAt).toLocaleString(language === 'ar' ? 'ar-EG' : 'en-US') : t('منذ قليل'))}
                          </span>
                        </div>
                        <p className="text-xs font-bold text-slate-600">{reply.text}</p>
                      </div>
                    );
                  })}
                </div>
              )}
  
              {/* {* زر الرد المظلم عند اكتمال البلاغ - هنا فقط *} */}
              <div className="flex items-center justify-between mt-auto pt-3 border-t border-slate-100">
                <Button 
                  onClick={() => !isSelectedMsgCompleted && setShowReplyBox(!showReplyBox)}
                  disabled={reachedLimit}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-black text-white transition-all 
                    ${isSelectedMsgCompleted 
                      ? 'bg-slate-300 cursor-not-allowed opacity-60 shadow-none' 
                      : reachedLimit 
                        ? 'bg-slate-300 cursor-not-allowed opacity-50' 
                        : 'bg-emerald-600 hover:bg-emerald-700 shadow-sm'}`}
                >
                  {isSelectedMsgCompleted ? t('البلاغ مكتمل') : reachedLimit ? t('استنفذت عدد الردود') : t('رد')}
                </Button>
                
                <span className="text-[10px] font-bold text-slate-400">
                  {t('ردودك:')} {myRepliesCount} / 3
                </span>
              </div>
  
              {showReplyBox && !reachedLimit && !isSelectedMsgCompleted && (
                <div className="mt-3 p-3.5 bg-slate-50 rounded-2xl border border-slate-100 animate-in fade-in slide-in-from-top-2">
                  <textarea 
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={t('اكتب هنا')}
                    rows={2}
                    className="w-full p-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-bold text-xs bg-white text-slate-800 resize-none mb-2 text-start"
                  />
                  <div className="flex justify-end">
                    <Button 
                      onClick={handleSendReply}
                      disabled={sendingReply || !replyText.trim()}
                      className="px-4 py-1.5 rounded-xl text-xs font-black text-white bg-emerald-600 hover:bg-emerald-700 shadow-sm flex items-center gap-1.5"
                    >
                      {sendingReply ? (
                        <Loader2 className="animate-spin h-3.5 w-3.5 stroke-[2] text-current" />
                      ) : (
                        <Send size={13} />
                      )}
                      <span>{t('إرسال')}</span>
                    </Button>
                  </div>
                </div>
              )} 
            </Card>
          </div>
        )}
      </div>

      {/* {* مودال كتابة إجراءات الأدمن بحجم مناسب وبسيط - هنا فقط *} */}
      {openProceduresModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl p-5 md:p-6 w-full max-w-md shadow-2xl border border-slate-100 flex flex-col text-start space-y-4 animate-in zoom-in-95">
            <div className="flex items-center gap-2.5 pb-2 border-b border-slate-100">
              <div className="p-2 bg-emerald-100 text-emerald-700 rounded-xl">
                <FileText size={20} />
              </div>
              <div>
                <h3 className="text-sm font-black text-slate-900 m-0">{t('إجراءات إنهاء البلاغ')}</h3>
                <p className="text-[11px] font-bold text-slate-400 m-0 mt-0.5">{t('اكتب التفاصيل والإجراءات التي اتخذتها الإدارة')}</p>
              </div>
            </div>

            <textarea
              value={proceduresText}
              onChange={(e) => setProceduresText(e.target.value)}
              placeholder={t('اكتب الإجراءات التي تمت هنا...')}
              rows={4}
              className="w-full p-3 rounded-2xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-bold text-xs bg-slate-50 text-slate-800 resize-none text-start"
            />

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <Button
                variant="ghost"
                onClick={() => {
                  setOpenProceduresModal(false);
                  setTargetIssueForCompletion(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-black text-slate-600 hover:bg-slate-100"
              >
                {t('رجوع')}
              </Button>

              <Button
                onClick={handleSaveProceduresAndComplete}
                disabled={savingProcedures || !proceduresText.trim()}
                className="px-5 py-2 rounded-xl text-xs font-black text-white bg-emerald-600 hover:bg-emerald-700 shadow-sm flex items-center gap-1.5"
              >
                {savingProcedures ? (
                  <Loader2 className="animate-spin h-3.5 w-3.5 stroke-[2]" />
                ) : (
                  <Check size={14} />
                )}
                <span>{t('حفظ')}</span>
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}