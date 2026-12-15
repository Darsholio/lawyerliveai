'use client';

import React, { useState, useEffect, useRef, Component, ErrorInfo, ReactNode } from 'react';
import { 
  Plus, 
  CheckCircle2, 
  Clock, 
  Trash2, 
  MessageSquare, 
  Sparkles, 
  X 
} from 'lucide-react';
import { db, auth } from '@/lib/firebase';
import { 
  collection, 
  query, 
  orderBy, 
  onSnapshot, 
  updateDoc, 
  deleteDoc, 
  doc, 
  serverTimestamp,
  addDoc 
} from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { toast } from "@/app/hooks/use-toast";
import { Capacitor } from '@capacitor/core';
import { useLanguage } from '@/components/language-switcher';
import { extractStructuredSchedulePlan } from '@/ai/flows/lawyer-assistant-flow';

import dynamic from 'next/dynamic';
const FirebaseNotifications = dynamic(() => import('@/components/FirebaseNotifications'), { ssr: false });

interface TaskHistoryItem {
  id: string;
  note: string;
  createdAt: any;
  type: 'general_note' | 'schedule_update';
}

interface TaskItem {
  id: string;
  title: string;
  dueDate: string;
  status: 'pending' | 'completed';
  lawyerId: string;
  history?: TaskHistoryItem[];
  createdAt: any;
}

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  errorStack: string;
}

function isIosAgendaDevice(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios') {
      return true;
    }
  } catch {
    // تجاهل أي خطأ في استدعاء Capacitor على الويب
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /iPhone|iPad|iPod/i.test(ua);
}

class NotificationErrorBoundary extends Component<ErrorBoundaryProps, { hasError: boolean }> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.warn('FirebaseNotifications skipped safely:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return null;
    }
    return this.props.children;
  }
}

class AgendaErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      errorStack: ''
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unknown client error',
      errorStack: error?.stack || ''
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('AgendaPage caught error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full bg-rose-50 text-rose-900 p-4 flex items-center justify-center" dir="rtl">
          <div className="max-w-lg w-full bg-white border border-rose-200 rounded-2xl p-5 shadow-md space-y-3">
            <h2 className="font-bold text-base text-rose-700">حدث خطأ في صفحة الأجندة على الجهاز</h2>
            <p className="text-xs font-mono bg-rose-50 p-3 rounded-xl border border-rose-100 break-words text-rose-900">
              {this.state.errorMessage}
            </p>
            {this.state.errorStack && (
              <pre className="text-[10px] font-mono bg-slate-100 p-3 rounded-xl overflow-x-auto max-h-40 text-slate-700">
                {this.state.errorStack}
              </pre>
            )}
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, errorMessage: '', errorStack: '' });
                if (typeof window !== 'undefined') {
                  window.location.reload();
                }
              }}
              className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold"
            >
              إعادة تحميل الصفحة
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

function AgendaPageContent() {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [isMounted, setIsMounted] = useState<boolean>(false);
  const [isIosDevice, setIsIosDevice] = useState<boolean>(false);
  
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [rawInputText, setRawInputText] = useState<string>('');
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const analyzeLockRef = useRef<boolean>(false);

  const [selectedTaskForNote, setSelectedTaskForNote] = useState<TaskItem | null>(null);
  const [noteText, setNoteText] = useState<string>('');
  const [isAddingNote, setIsAddingNote] = useState<boolean>(false);
  const noteLockRef = useRef<boolean>(false);

  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null);
  const deleteLockRef = useRef<boolean>(false);

  const [togglingTaskId, setTogglingTaskId] = useState<string | null>(null);
  const toggleLockRef = useRef<boolean>(false);

  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const { t, language } = useLanguage();

  const safeText = (val: unknown): string => {
    if (typeof val === 'string') return val;
    if (typeof val === 'number') return String(val);
    return '';
  };

  useEffect(() => {
    setIsMounted(true);
    setIsIosDevice(isIosAgendaDevice());
    let unsubscribeSnapshot: (() => void) | undefined;

    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      if (unsubscribeSnapshot) {
        unsubscribeSnapshot();
        unsubscribeSnapshot = undefined;
      }

      if (user) {
        setCurrentUserId(user.uid);
        try {
          const q = query(
            collection(db, 'users', user.uid, 'personal_tasks'),
            orderBy('createdAt', 'desc')
          );

          unsubscribeSnapshot = onSnapshot(
            q,
            (snapshot) => {
              try {
                const fetchedTasks: TaskItem[] = snapshot.docs.map((docSnap) => {
                  const data = docSnap.data() || {};
                  const safeHistory: TaskHistoryItem[] = Array.isArray(data.history)
                    ? data.history.map((item: any, idx: number): TaskHistoryItem => ({
                        id: safeText(item?.id) || `${docSnap.id}-hist-${idx}`,
                        note: safeText(item?.note),
                        createdAt: item?.createdAt ?? null,
                        type: (item?.type === 'schedule_update' ? 'schedule_update' : 'general_note') as 'general_note' | 'schedule_update'
                      }))
                    : [];

                  return {
                    id: docSnap.id,
                    title: safeText(data.title),
                    dueDate: safeText(data.dueDate) || new Date().toISOString(),
                    status: (data.status === 'completed' ? 'completed' : 'pending') as 'pending' | 'completed',
                    lawyerId: safeText(data.lawyerId) || user.uid,
                    history: safeHistory,
                    createdAt: data.createdAt ?? null
                  };
                });
                setTasks(fetchedTasks);
              } catch (mapError) {
                console.error("Error parsing tasks snapshot:", mapError);
                setTasks([]);
              } finally {
                setLoading(false);
              }
            },
            (error) => {
              console.error("Error fetching tasks:", error);
              setLoading(false);
            }
          );
        } catch (queryError) {
          console.error("Error initializing tasks query:", queryError);
          setLoading(false);
        }
      } else {
        setCurrentUserId(null);
        setTasks([]);
        setLoading(false);
      }
    }, (authError) => {
      console.error("Auth state error:", authError);
      setLoading(false);
    });

    return () => {
      if (unsubscribeSnapshot) {
        unsubscribeSnapshot();
      }
      unsubscribeAuth();
    };
  }, []);

  const parseSmartDateTime = (text: string) => {
    let targetDate = new Date();
    const lowerText = text.toLowerCase();
    
    const setDayOfWeek = (date: Date, targetDay: number) => {
        const currentDay = date.getDay();
        let daysToAdd = targetDay - currentDay;
        if (daysToAdd <= 0) {
            daysToAdd += 7;
        }
        date.setDate(date.getDate() + daysToAdd);
    };

    const relativeMinutesMatch = text.match(/بعد\s*(\d+)\s*(دقيقة|دقائق|دقايق)/) || lowerText.match(/(?:in|after)\s*(\d+)\s*(min|mins|minute|minutes)/);
    const relativeHoursMatch = text.match(/بعد\s*(\d+)\s*(ساعة|ساعات)/) || lowerText.match(/(?:in|after)\s*(\d+)\s*(hour|hours|hr|hrs)/);
    const relativeDaysMatch = text.match(/بعد\s*(\d+)\s*(يوم|أيام)/) || lowerText.match(/(?:in|after)\s*(\d+)\s*(day|days)/);
    
    if (lowerText.includes('next week') || text.includes('الأسبوع الجاي') || text.includes('الأسبوع القادم')) {
        targetDate.setDate(targetDate.getDate() + 7);
        return { title: text, dueDate: targetDate.toISOString() };
    }

    if (relativeMinutesMatch) {
        const mins = parseInt(relativeMinutesMatch[1], 10);
        targetDate.setMinutes(targetDate.getMinutes() + mins);
        return { title: text, dueDate: targetDate.toISOString() };
    }
    if (relativeHoursMatch) {
        const hours = parseInt(relativeHoursMatch[1], 10);
        targetDate.setHours(targetDate.getHours() + hours);
        return { title: text, dueDate: targetDate.toISOString() };
    }
    if (relativeDaysMatch) {
        const days = parseInt(relativeDaysMatch[1], 10);
        targetDate.setDate(targetDate.getDate() + days);
        return { title: text, dueDate: targetDate.toISOString() };
    }

    if (text.includes('بكرة') || text.includes('غداً') || lowerText.includes('tomorrow')) {
        targetDate.setDate(targetDate.getDate() + 1);
    } else if (text.includes('بعد بكرة') || text.includes('بعد بكره')) {
        targetDate.setDate(targetDate.getDate() + 2);
    } else if (text.includes('السبت') || lowerText.includes('saturday')) {
        setDayOfWeek(targetDate, 6);
    } else if (text.includes('الأحد') || text.includes('حد') || lowerText.includes('sunday')) {
        setDayOfWeek(targetDate, 0);
    } else if (text.includes('الإثنين') || text.includes('اتنين') || text.includes('الاثنين') || lowerText.includes('monday')) {
        setDayOfWeek(targetDate, 1);
    } else if (text.includes('الثلاثاء') || text.includes('تلاثاء') || text.includes('تلات') || lowerText.includes('tuesday')) {
        setDayOfWeek(targetDate, 2);
    } else if (text.includes('الأربعاء') || text.includes('اربعاء') || lowerText.includes('wednesday')) {
        setDayOfWeek(targetDate, 3);
    } else if (text.includes('الخميس') || text.includes('thursday')) {
        setDayOfWeek(targetDate, 4);
    } else if (text.includes('الجمعة') || text.includes('جمعة') || lowerText.includes('friday')) {
        setDayOfWeek(targetDate, 5);
    }

    let hours = targetDate.getHours();
    let minutes = targetDate.getMinutes();
    let isTimeExplicitlySet = false;

    const timeMatch = text.match(/(?:الساعة|at)\s*(\d{1,2})(?::(\d{2}))?/i) || lowerText.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
    
    if (timeMatch) {
        hours = parseInt(timeMatch[1], 10);
        if (timeMatch[2]) minutes = parseInt(timeMatch[2], 10);
        isTimeExplicitlySet = true;
    }

    const isPM = text.includes('الظهر') || text.includes('العصر') || text.includes('المغرب') || 
                 text.includes('بالليل') || text.includes('مساءً') || text.includes('مساء') || lowerText.includes('pm');
    const isAM = text.includes('صباحاً') || text.includes('الصبح') || text.includes('صباح') || lowerText.includes('am');

    if (isTimeExplicitlySet) {
        if (isPM && hours < 12) {
            hours += 12;
        } else if (!isAM && !isPM && hours >= 1 && hours <= 6) {
            hours += 12;
        } else if (isAM && hours === 12) {
            hours = 0;
        }
        targetDate.setHours(hours, minutes, 0, 0);
    }

    return {
        title: text,
        dueDate: targetDate.toISOString()
    };
  };

  // جدولة صامتة عبر أمين سر لضبط الموعد بدقة دون إظهار أي رد نصي للمستخدم، مع مسار احتياطي تلقائي إذا كان أمين سر غير متاح
  const resolveScheduleViaAmeenOrFallback = async (rawText: string) => {
    const fallback = parseSmartDateTime(rawText);
    try {
      const plan = await extractStructuredSchedulePlan(rawText, new Date().toISOString());
      if (plan && plan.scheduledIso && !Number.isNaN(Date.parse(plan.scheduledIso))) {
        return {
          title: plan.title.trim() || fallback.title,
          dueDate: new Date(plan.scheduledIso).toISOString(),
        };
      }
    } catch {
      // في حال عدم توفر أمين سر أو حدوث خطأ، تتولى الأجندة الجدولة محلياً دون تعطيل المستخدم
    }
    return fallback;
  };

  const handleSmartTaskCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (analyzeLockRef.current || isAnalyzing) return;
    const uid = currentUserId || auth.currentUser?.uid;
    if (!rawInputText.trim() || !uid) return;

    analyzeLockRef.current = true;
    setIsAnalyzing(true);
    try {
      const trimmedInput = rawInputText.trim();
      const parsed = await resolveScheduleViaAmeenOrFallback(trimmedInput);

      await addDoc(collection(db, 'users', uid, 'personal_tasks'), {
        title: parsed.title,
        dueDate: parsed.dueDate,
        status: 'pending',
        lawyerId: uid,
        isAIGenerated: true,
        history: [{
          id: Math.random().toString(36).substring(7),
          note: `${safeText(t('تم إنشاء المفكرة'))} "${trimmedInput}"`,
          createdAt: new Date(),
          type: 'schedule_update'
        }],
        createdAt: serverTimestamp()
      });

      try {
        await addDoc(collection(db, 'notifications'), {
          userId: uid,
          targetUserId: uid,
          title: '📌 موعد جديد في الأجندة',
          message: parsed.title,
          type: 'new_reminder',
          scheduledFor: parsed.dueDate,
          isRead: false,
          createdAt: serverTimestamp()
        });
      } catch (notifError) {
        console.error("Error creating agenda notification:", notifError);
      }

      setRawInputText('');
      setIsModalOpen(false);
      toast({
        title: safeText(t("📌 تم إضافة الموعد ")),
        description: trimmedInput
      });
    } catch (error) {
      console.error("Error creating task:", error);
    } finally {
      analyzeLockRef.current = false;
      setIsAnalyzing(false);
    }
  };

  const handleAddNoteToTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (noteLockRef.current || isAddingNote) return;
    const uid = currentUserId || auth.currentUser?.uid;
    if (!selectedTaskForNote || !noteText.trim() || !uid) return;

    noteLockRef.current = true;
    setIsAddingNote(true);
    try {
      const newHistoryItem: TaskHistoryItem = {
        id: Math.random().toString(36).substring(7),
        note: noteText,
        createdAt: new Date(),
        type: 'general_note'
      };

      const updatedHistory = [...(selectedTaskForNote.history || []), newHistoryItem];
      const taskRef = doc(db, 'users', uid, 'personal_tasks', selectedTaskForNote.id);
      await updateDoc(taskRef, { history: updatedHistory });
      
      setNoteText('');
      setSelectedTaskForNote(null);
    } catch (error) {
      console.error("Error adding note to task:", error);
    } finally {
      noteLockRef.current = false;
      setIsAddingNote(false);
    }
  };

  const toggleTaskStatus = async (task: TaskItem) => {
    if (toggleLockRef.current || togglingTaskId === task.id) return;
    const uid = currentUserId || auth.currentUser?.uid;
    if (!uid) return;

    toggleLockRef.current = true;
    setTogglingTaskId(task.id);
    try {
      const taskRef = doc(db, 'users', uid, 'personal_tasks', task.id);
      const newStatus = task.status === 'pending' ? 'completed' : 'pending';
      await updateDoc(taskRef, { status: newStatus });
    } catch (error) {
      console.error("Error toggling task status:", error);
    } finally {
      toggleLockRef.current = false;
      setTogglingTaskId(null);
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    if (deleteLockRef.current || deletingTaskId === taskId) return;
    const uid = currentUserId || auth.currentUser?.uid;
    if (!uid) return;

    deleteLockRef.current = true;
    setDeletingTaskId(taskId);
    try {
      await deleteDoc(doc(db, 'users', uid, 'personal_tasks', taskId));
      setDeleteConfirmId(null);
    } catch (error) {
      console.error("Error deleting document:", error);
    } finally {
      deleteLockRef.current = false;
      setDeletingTaskId(null);
    }
  };

  if (!isMounted) return null;

  const isNative = (() => {
    try {
      return typeof window !== 'undefined' && Capacitor.isNativePlatform();
    } catch {
      return true;
    }
  })();

  return (
    <div
      className={
        isIosDevice
          ? "h-dvh w-screen fixed inset-0 box-border bg-slate-50 text-slate-800 flex flex-col overflow-hidden px-3.5 pb-5 font-sans z-10"
          : "h-screen w-screen fixed inset-0 bg-slate-50 text-slate-800 flex flex-col overflow-hidden px-4 sm:px-6 lg:px-8 pt-16 pb-4 font-sans z-10"
      }
      style={
        isIosDevice
          ? { paddingTop: 'calc(env(safe-area-inset-top, 0px) + 84px)' }
          : undefined
      }
      dir={language === 'ar' ? 'rtl' : 'ltr'}
    >
      {!isNative && currentUserId && (
        <NotificationErrorBoundary>
          <FirebaseNotifications userId={currentUserId} />
        </NotificationErrorBoundary>
      )}

      <div className="w-full max-w-4xl mx-auto flex flex-col h-full min-h-0 overflow-hidden">
        
        <div
          className={
            isIosDevice
              ? "flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-white p-3.5 rounded-[1.8rem] shadow-sm border border-slate-100 flex-shrink-0 mb-2 mt-0"
              : "flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-4 sm:p-5 rounded-[2.2rem] shadow-sm border border-slate-100 flex-shrink-0 mb-4 mt-0"
          }
        >
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl overflow-hidden shadow-md bg-black border border-slate-900 p-0 flex items-center justify-center flex-shrink-0">
              <img 
                src="/logo.jpg" 
                alt="LawyerLiveAI Logo" 
                className="w-full h-full object-contain" 
              />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-bold flex items-center gap-2 text-slate-900">
                <span className="text-blue-600 font-bold">{safeText(t('الأجندة الذكية'))}</span>
              </h1>
              <p className="text-slate-500 text-xs mt-0.5">{safeText(t('إدارة جلساتك، مهامك، ومواعيدك بذكاء'))}</p>
            </div>
          </div>
        </div>

        <div
          className={
            isIosDevice
              ? "space-y-3 w-full flex-1 min-h-0 overflow-y-auto pr-1 pl-1 custom-scrollbar pb-24"
              : "space-y-3 w-full flex-1 overflow-y-auto pr-1 pl-1 custom-scrollbar pb-10"
          }
        >
          {loading ? (
            <div className="flex justify-center items-center py-20 text-amber-600">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-amber-600"></div>
            </div>
          ) : tasks.length === 0 ? (
            <div className="text-center py-20 bg-white rounded-2xl border border-slate-200 shadow-sm p-8">
              <Sparkles className="w-12 h-12 text-amber-500 mx-auto mb-3 opacity-80" />
              <h3 className="text-lg font-medium text-slate-900">{safeText(t('لا توجد مهام أو مواعيد مسجلة'))}</h3>
              <p className="text-slate-500 text-sm mt-1">{safeText(t('اضغط على زر (+) واكتب ميعادك وسيتم جدولته بدقة'))}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5">
              {tasks.map((task) => {
                let formattedDate = task.dueDate;
                try {
                  const parsedDue = new Date(task.dueDate);
                  if (!isNaN(parsedDue.getTime())) {
                    formattedDate = parsedDue.toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' });
                  }
                } catch {
                  formattedDate = task.dueDate;
                }

                const isTogglingThis = togglingTaskId === task.id;
                const isDeletingThis = deletingTaskId === task.id;

                return (
                  <div 
                    key={task.id} 
                    className={`p-4 sm:p-5 rounded-2xl border transition-all bg-white shadow-sm flex flex-col gap-3 ${
                      task.status === 'completed' 
                        ? 'border-slate-200 opacity-60 bg-slate-100/50' 
                        : 'border-slate-200 hover:border-amber-400'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 flex-1">
                        <button 
                          type="button"
                          disabled={isTogglingThis || isDeletingThis}
                          onClick={() => toggleTaskStatus(task)}
                          className={`mt-1 text-slate-400 hover:text-amber-600 transition-colors disabled:opacity-50 ${task.status === 'completed' ? 'text-emerald-600' : ''}`}
                        >
                          <CheckCircle2 className={`w-6 h-6 ${task.status === 'completed' ? 'fill-emerald-100 text-emerald-600' : ''}`} />
                        </button>
                        <div>
                          <h2 className={`font-semibold text-base sm:text-lg ${task.status === 'completed' ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                            {safeText(task.title)}
                          </h2>
                          <div className="flex items-center gap-2 text-xs text-amber-700 mt-1 font-medium">
                            <Clock className="w-3.5 h-3.5" />
                            <span>{formattedDate}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        <button 
                          type="button"
                          disabled={isDeletingThis || isAddingNote}
                          onClick={() => {
                            setNoteText('');
                            setSelectedTaskForNote(task);
                          }}
                          className="p-2 text-slate-500 hover:text-amber-600 hover:bg-slate-100 rounded-lg transition disabled:opacity-50"
                          title={safeText(t("إضافة ملاحظة"))}
                        >
                          <MessageSquare className="w-4 h-4" />
                        </button>
                        <button 
                          type="button"
                          disabled={isDeletingThis}
                          onClick={() => setDeleteConfirmId(task.id)}
                          className="p-2 text-slate-500 hover:text-rose-600 hover:bg-slate-100 rounded-lg transition disabled:opacity-50"
                          title={safeText(t("حذف الوثيقة"))}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {Array.isArray(task.history) && task.history.length > 0 && (
                      <div className="mt-2 pt-3 border-t border-slate-100 flex flex-col gap-1.5">
                        <span className="text-[11px] font-medium text-slate-400">{safeText(t('تعليقات'))}</span>
                        {task.history.map((hist) => {
                          let formattedHistDate = '';
                          try {
                            const rawCreated = hist?.createdAt;
                            const histDateObj = rawCreated?.seconds
                              ? new Date(rawCreated.seconds * 1000)
                              : rawCreated
                              ? new Date(rawCreated)
                              : null;
                            if (histDateObj && !isNaN(histDateObj.getTime())) {
                              formattedHistDate = histDateObj.toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'short' });
                            }
                          } catch {
                            formattedHistDate = '';
                          }

                          return (
                            <div key={hist.id} className="text-xs bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200/60 text-slate-700 flex justify-between items-center gap-2">
                              <span>{safeText(hist.note)}</span>
                              <span className="text-[10px] text-slate-400 whitespace-nowrap">{formattedHistDate}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {deleteConfirmId === task.id && (
                      <div className="mt-3 p-3.5 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between gap-3 animate-fadeIn">
                        <p className="text-xs text-rose-800 font-medium">
                          {safeText(t('هل أنت متأكد من حذف هذه المفكرة نهائياً؟'))}
                        </p>
                        
                        <div className="flex items-center gap-2">
                          <button 
                            type="button"
                            disabled={isDeletingThis}
                            onClick={() => setDeleteConfirmId(null)}
                            className="bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50 text-slate-700 text-xs px-3 py-2 rounded-lg transition"
                          >
                            {safeText(t('إلغاء'))}
                          </button>
                          <button 
                            type="button"
                            disabled={isDeletingThis}
                            onClick={() => handleDeleteTask(task.id)}
                            className="bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs px-4 py-2 rounded-lg font-medium transition shadow-sm cursor-pointer"
                          >
                            {safeText(t('تأكيد'))}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className={isIosDevice ? "fixed bottom-10 left-6 z-40" : "fixed bottom-6 left-6 z-40"}>
        <button 
          type="button"
          disabled={isAnalyzing}
          onClick={() => setIsModalOpen(true)}
          className="bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 disabled:opacity-60 text-white p-4 rounded-full shadow-xl flex items-center justify-center transition-transform hover:scale-110 active:scale-95 group"
          title={safeText(t("إضافة مفكرة جديدة"))}
        >
          <Plus className="w-7 h-7 font-bold transition-transform group-hover:rotate-90" />
        </button>
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 transition-all">
          <div className="bg-white border-t sm:border border-slate-200 w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl p-6 shadow-2xl animate-slideUp">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-amber-500" />
                {safeText(t('إضافة مفكرة ذكية'))}
              </h2>
              <button 
                type="button"
                disabled={isAnalyzing}
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 disabled:opacity-50 p-1 rounded-lg hover:bg-slate-100 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSmartTaskCreate} className="mt-4 flex flex-col gap-4">
              <div>
                <textarea 
                  rows={3}
                  disabled={isAnalyzing}
                  value={rawInputText}
                  onChange={(e) => setRawInputText(e.target.value)}
                  placeholder={safeText(t("اكتب تفاصيل الموعد هنا"))}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-3 text-sm text-slate-900 focus:outline-none focus:border-amber-500 resize-none disabled:opacity-60"
                  autoFocus
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button 
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs sm:text-sm text-slate-600 hover:text-slate-900 disabled:opacity-50 bg-slate-100"
                >
                  {safeText(t('إلغاء'))}
                </button>
                <button 
                  type="submit"
                  disabled={isAnalyzing || !rawInputText.trim()}
                  className="bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-white px-5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 transition shadow-sm"
                >
                  {isAnalyzing ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                      <span>{safeText(t('جاري الحفظ'))}</span>
                    </>
                  ) : (
                    <span>{safeText(t('حفظ'))}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {selectedTaskForNote && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 w-full sm:max-w-md rounded-2xl p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-semibold text-slate-900 text-base">{safeText(t('إضافة تعليق'))}</h3>
              <button
                type="button"
                disabled={isAddingNote}
                onClick={() => {
                  setNoteText('');
                  setSelectedTaskForNote(null);
                }}
                className="text-slate-400 hover:text-slate-600 disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddNoteToTask} className="mt-4 flex flex-col gap-4">
              <textarea 
                rows={3}
                disabled={isAddingNote}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder={safeText(t("اكتب التعليق أو الملاحظة هنا"))}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl p-3 text-sm text-slate-900 focus:outline-none focus:border-amber-500 resize-none disabled:opacity-60"
                autoFocus
              />
              <div className="flex justify-end gap-2">
                <button 
                  type="button"
                  disabled={isAddingNote}
                  onClick={() => {
                    setNoteText('');
                    setSelectedTaskForNote(null);
                  }}
                  className="px-4 py-2 text-xs text-slate-600 bg-slate-100 rounded-xl disabled:opacity-50"
                >
                  {safeText(t('إلغاء'))}
                </button>
                <button 
                  type="submit"
                  disabled={isAddingNote || !noteText.trim()}
                  className="px-4 py-2 text-xs font-semibold bg-amber-500 text-white rounded-xl hover:bg-amber-400 disabled:opacity-50 shadow-sm"
                >
                  {safeText(t('إضافة'))}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AgendaPage() {
  return (
    <AgendaErrorBoundary>
      <AgendaPageContent />
    </AgendaErrorBoundary>
  );
}