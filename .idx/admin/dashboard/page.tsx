'use client';

import { useUser, useFirestore } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Users, Briefcase, FileText, BarChart2, Timer, Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { cn } from '@/lib/utils';
import { doc, getDoc } from 'firebase/firestore';

const formatDuration = (seconds: number) => {
    const h = Math.floor(seconds / 3600).toString().padStart(2, '0');
    const m = Math.floor((seconds % 3600) / 60).toString().padStart(2, '0');
    const s = Math.floor(seconds % 60).toString().padStart(2, '0');
    return `${h}:${m}:${s}`;
};

interface TimerState {
    sessionStartTime: number;
    elapsedTime: number;
    isPaused: boolean;
    lastInteractionTime: number;
    timePaused: number;
}


export default function AdminDashboardPage() {
  const { user, isUserLoading } = useUser();
  const firestore = useFirestore();
  const router = useRouter();
  const [currentTime, setCurrentTime] = useState<Date | null>(null);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);

  // Timer state combined into one object
  const [timerState, setTimerState] = useState<TimerState>({
    sessionStartTime: 0,
    elapsedTime: 0,
    isPaused: true,
    lastInteractionTime: 0,
    timePaused: 0,
  });
  
  const [isMounted, setIsMounted] = useState(false);
  const pauseStartTimeRef = useRef<number | null>(null);

  useEffect(() => {
    if (isUserLoading) return;
    if (!user) {
        router.push('/login');
        return;
    }

    const checkAdminStatus = async () => {
        setIsCheckingAuth(true);
        const userDocRef = doc(firestore, 'users', user.uid);
        const userDocSnap = await getDoc(userDocRef);

        if (userDocSnap.exists() && userDocSnap.data().userType === 'admin') {
            setIsAuthorized(true);
        } else {
            router.push('/'); // Redirect non-admins to home page
        }
        setIsCheckingAuth(false);
    };

    checkAdminStatus();
  }, [user, isUserLoading, firestore, router]);


  // Effect to load state from localStorage after mounting on the client
  useEffect(() => {
    const now = Date.now();
    const storedSessionStart = localStorage.getItem('sessionStartTime');
    const storedIsPaused = localStorage.getItem('isPaused');
    const storedLastInteraction = localStorage.getItem('lastInteractionTime');
    const storedTimePaused = localStorage.getItem('timePaused');

    setTimerState({
        sessionStartTime: storedSessionStart ? parseInt(storedSessionStart, 10) : now,
        isPaused: storedIsPaused === null ? true : storedIsPaused === 'true',
        lastInteractionTime: storedLastInteraction ? parseInt(storedLastInteraction, 10) : now,
        timePaused: storedTimePaused ? parseInt(storedTimePaused, 10) : 0,
        elapsedTime: 0, // Initial elapsed time
    });
    
    setIsMounted(true);
  }, []);


  // Store state in localStorage whenever it changes
  useEffect(() => {
    if (isMounted) {
      localStorage.setItem('sessionStartTime', timerState.sessionStartTime.toString());
      localStorage.setItem('isPaused', timerState.isPaused.toString());
      localStorage.setItem('lastInteractionTime', timerState.lastInteractionTime.toString());
      localStorage.setItem('timePaused', timerState.timePaused.toString());
    }
  }, [timerState.sessionStartTime, timerState.isPaused, timerState.lastInteractionTime, timerState.timePaused, isMounted]);


  const handleTimerClick = useCallback(() => {
    if (timerState.isPaused) {
      const now = Date.now();
      let newTimePaused = timerState.timePaused;
      if (pauseStartTimeRef.current) {
        newTimePaused += (now - pauseStartTimeRef.current);
        pauseStartTimeRef.current = null;
      }
      setTimerState(prev => ({
          ...prev,
          isPaused: false,
          lastInteractionTime: now,
          timePaused: newTimePaused
      }));
    }
  }, [timerState.isPaused, timerState.timePaused]);

  useEffect(() => {
    if (!isMounted) return; // Don't run timer logic until state is loaded from localStorage

    setCurrentTime(new Date());
    const timeTimer = setInterval(() => setCurrentTime(new Date()), 60000);
    
    const sessionTimer = setInterval(() => {
      if (timerState.isPaused) {
          if (pauseStartTimeRef.current === null) {
              pauseStartTimeRef.current = Date.now();
          }
          return;
      }
      
      const now = Date.now();
      if (now - timerState.lastInteractionTime > 3600000) { // 1 hour
          setTimerState(prev => ({ ...prev, isPaused: true }));
      } else {
          setTimerState(prev => ({ ...prev, elapsedTime: Math.floor((now - prev.sessionStartTime - prev.timePaused) / 1000) }));
      }
    }, 1000);

    return () => {
        clearInterval(timeTimer);
        clearInterval(sessionTimer);
    };
  }, [isMounted, timerState.isPaused, timerState.lastInteractionTime, timerState.sessionStartTime, timerState.timePaused]);

  const dashboardItems = [
    {
        title: 'إدارة المستخدمين',
        icon: <Users className="ml-2 h-5 w-5" />,
        action: () => router.push('/admin/manage-users'),
    },
    {
        title: 'بلاغات المستخدمين',
        icon: <FileText className="ml-2 h-5 w-5" />,
        action: () => router.push('/admin/reports'),
    },
    {
        title: 'تقارير وإحصائيات',
        icon: <BarChart2 className="ml-2 h-5 w-5" />,
        action: () => router.push('/admin/statistics'),
    },
];

  if (isCheckingAuth || !isAuthorized || !isMounted) {
    return (
        <div className="flex items-center justify-center min-h-screen bg-muted">
            <Loader2 className="h-8 w-8 animate-spin" />
        </div>
    );
  }

  return (
    <>
      <div className="flex items-center justify-center min-h-screen bg-muted p-4 pt-20">
        <Card className="w-full max-w-2xl">
          <CardHeader>
            <div className="flex justify-between items-center w-full">
              <div className="text-right text-xs text-muted-foreground">
                  {currentTime && (
                  <>
                      <div>{currentTime.toLocaleDateString('ar-EG', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</div>
                      <div>{currentTime.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</div>
                  </>
                  )}
              </div>
              <div 
                className="text-left w-auto cursor-pointer" 
                title={timerState.isPaused ? "انقر لاستئناف العداد" : "مدة الجلسة الحالية"}
                onClick={handleTimerClick}
              >
                 <div className={cn(
                    "flex items-center gap-1",
                    timerState.isPaused ? "text-yellow-500 animate-pulse" : "text-primary"
                  )}>
                    <Timer className="h-5 w-5" />
                    <span className="text-lg font-semibold">{formatDuration(timerState.elapsedTime)}</span>
                </div>
              </div>
            </div>
            <CardTitle className="text-2xl text-center">لوحة تحكم المدير</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-center mb-6">
              <p className="text-lg">أهلاً بك، {user ? user.displayName : 'أيها المدير'}!</p>
              <p className="text-muted-foreground">اختر أحد الخيارات التالية للبدء.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 gap-4">
              {dashboardItems.map((item) => (
                  <Button key={item.title} variant="outline" size="lg" className="flex items-center justify-start p-6 text-base" onClick={item.action}>
                      {item.icon}
                      <span>{item.title}</span>
                  </Button>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
