'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useLanguage } from '@/components/language-switcher';
import { useRouter, usePathname } from 'next/navigation';
import { User, LogOut, CreditCard, LayoutDashboard, Bell, Mail, X, ChevronDown, ChevronUp } from 'lucide-react';
import { signOut } from 'firebase/auth';
import { doc, onSnapshot, updateDoc, setDoc, getDocs, deleteField, collection, query, where, or, addDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { Button } from '../ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '../ui/avatar';
import { Badge } from '../ui/badge';
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuItem,
    DropdownMenuSeparator, DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { Dialog, DialogContent, DialogTrigger, DialogTitle, DialogDescription } from '../ui/dialog';
import ChatDialog from '../assistant/ChatDialog';
import { useUser, useAuth, useFirestore } from '@/app/firebase/provider';
import { Capacitor } from '@capacitor/core';

interface NotificationItem {
    id: string;
    title: string;
    message: string;
    isRead?: boolean | Record<string, any>;
    read?: boolean;
    createdAt: any;
    scheduledFor?: any;
    userId?: string;
    targetUserId?: string;
    recipientId?: string;
    requestId?: string;
    type?: string;
    link?: string;
    requestStatus?: string;
    requestDate?: string;
    location?: { lat: number; lng: number };
    senderId?: string;
    imageUrl?: string;
}

const isScheduledDue = (notif: NotificationItem) => {
    if (!notif?.scheduledFor) return true;
    const scheduledTime = notif.scheduledFor?.toMillis
        ? notif.scheduledFor.toMillis()
        : new Date(notif.scheduledFor).getTime();
    if (isNaN(scheduledTime)) return true;
    return scheduledTime <= Date.now();
};

function NotificationAvatar({ userId, notificationPhoto }: { userId?: string; notificationPhoto?: string }) {
    const firestore = useFirestore();
    const [senderData, setSenderData] = useState<any>(null);

    useEffect(() => {
        if (userId && firestore && !notificationPhoto) {
            const unsubscribe = onSnapshot(doc(firestore, 'users', userId), (snap) => {
                if (snap.exists()) {
                    setSenderData(snap.data());
                }
            });
            return () => unsubscribe();
        }
    }, [userId, firestore, notificationPhoto]);

    const imageSrc = notificationPhoto || senderData?.imageUrl;

    return (
        <Avatar className="h-9 w-9 border flex-shrink-0">
            <AvatarImage src={imageSrc} />
            <AvatarFallback>
                <User className="h-4 w-4" />
            </AvatarFallback>
        </Avatar>
    );
}

function NotificationDropdownItem({
    n,
    t,
    language,
    userData,
    user,
    firestore,
    router
}: {
    n: NotificationItem;
    t: any;
    language: string;
    userData: any;
    user: any;
    firestore: any;
    router: any;
}) {
    const [isExpanded, setIsExpanded] = useState(false);
    const [isJelly, setIsJelly] = useState(false);
    const isAdmin = userData?.userType === 'admin';

    const handleItemClick = async () => {
        if (userData?.accountStatus === 'blocked' || userData?.accountStatus === 'suspended') return;

        setIsJelly(true);

        try {
            const currentIsRead = typeof n.isRead === 'object' && n.isRead !== null ? n.isRead : {};

            // 1. تحديد نوع الرول أو الـ userType بتاع المستخدم الحالي
            const role = userData?.userType || userData?.role || (user.uid === 'XHRJQedcrcVNpSHGCwUWiCwlQdq2' ? 'admin' : 'lawyer');

            // 2. بناء الكائن بناءً على رول المستخدم (أدمن، محامي، أو عميل)
            let readPayload: any = {
                read: true,
                readAt: new Date().toISOString()
            };

            if (role === 'admin' || user.uid === 'XHRJQedcrcVNpSHGCwUWiCwlQdq2') {
                readPayload.adminId = user.uid;
                readPayload.adminName = userData?.firstName || userData?.name || 'مشرف';
            } else if (role === 'lawyer') {
                readPayload.lawyerId = user.uid;
                readPayload.lawyerName = userData?.firstName || userData?.name || 'محامي';
            } else {
                readPayload.clientId = user.uid;
                readPayload.clientName = userData?.firstName || userData?.name || 'عميل';
            }

            // 3. الحفظ المدمج في قاعدة البيانات
            await setDoc(doc(firestore!, 'notifications', n.id), {
                isRead: {
                    ...currentIsRead,
                    [user.uid]: readPayload
                }
            }, { merge: true });

        } catch (err) {
            console.error("Error marking read:", err);
        }

        setTimeout(async () => {
            setIsJelly(false);
            try {
                const currentRole = userData?.userType || localStorage.getItem('userType') || 'مستخدم';

                if (n.type === 'issue_report' || n.title?.includes(t('بلاغ جديد من '))) {
                    if (currentRole === 'admin' || currentRole === 'owner') {
                        router.push('/messages');
                        return;
                    }
                }
                if (n.type === 'new_user_alert' || n.title?.includes(t('تسجيل مستخدم جديد'))) {
                    if (currentRole === 'admin' || currentRole === 'owner') {
                        router.push('/legal-consultant/users');
                        return;
                    }
                }

                if (n.type === 'admin_signup_request' || n.title?.includes(t('طلب تسجيل حساب مدير'))) {
                    if (currentRole === 'admin' || currentRole === 'owner') {
                        router.push('/legal-consultant/admin-accounts-review');
                        return;
                    }
                }

                if (n.type === 'direct_admin_message' || n.type === 'new_message' || n.type === 'issue_report' || n.type === 'owner_issue_report' || n.title?.includes(t('رسالة جديدة')) || n.title?.includes(t('رسالة مباشرة من الإدارة')) || n.title?.includes(t('بلاغ'))) {
                    router.push('/messages');
                    return;
                }

                if (n.type === 'schedule_update' || n.type === 'new_reminder' || n.title?.includes('الأجندة')) {
                    router.push('/lawyer/agenda');
                    return;
                }

                if (n.type === 'wallet_credited' || n.type === 'payout_rejected' || n.type === 'payout_approved') {
                    if (currentRole === 'lawyer' || currentRole === 'admin' || currentRole === 'owner') {
                        router.push('/payments');
                        return;
                    }
                }

                if (n.requestId) {
                    if (currentRole === 'lawyer') {
                        if (n.type === 'colleague_request' || n.type === 'new_offer_from_colleague' || n.title === t('طلب خدمة من زميل') || n.title?.includes(t('عرض جديد على مهمتك'))) {
                            router.push(`/lawyer/colleagues?requestId=${n.requestId}`);
                        } else if (n.type === 'new_comment' || n.title?.includes(t('تعليق جديد'))) {
                            router.push(`/lawyer/colleagues?requestId=${n.requestId}`);
                        } else if (n.type === 'unread_chat_message' || n.type === 'chat_opened' || n.title?.includes(t('محادثة'))) {
                            router.push(`/chat/${n.requestId}`);
                        } else if (n.type === 'emergency_offer_accepted' || n.type === 'emergency_request' || n.type === 'emergency_update') {
                            router.push(`/lawyer/emergency?openId=${n.requestId}`);
                        } else if (n.type === 'new_consultation' || n.title?.includes(t('استشارة'))) {
                            router.push('/lawyer/tasks');
                        } else {
                            return;
                        }
                    } else if (currentRole === 'admin' || currentRole === 'owner') {
                        router.push('/admin/dashboard');
                    } else if (currentRole === 'client') {
                        if (n.type === 'emergency_offer_received') {
                            router.push(`/client/emergency-lawyer?openId=${n.requestId}`);
                        } else if (n.type === 'consultation_new_offer' || n.title?.includes('عرض سعر من')) {
                            router.push(`/client/tasks/${n.requestId}`);
                        } else {
                            router.push('/client/dashboard');
                        }
                    }
                } else {
                    return;
                }
            } catch (err) {
                console.error("Error handling notification click:", err);
            }
        }, 150);
    };

    return (
        <div
            className="border-b border-slate-100 hover:bg-slate-50 w-full relative bg-white block select-none last:border-none overflow-hidden"
        >
            <div
                dir={language === 'ar' ? 'rtl' : 'ltr'}
                style={{
                    transform: isJelly ? 'scale3d(0.88, 1.15, 1) translateY(-2px)' : 'scale3d(1, 1, 1) translateY(0px)',
                    transition: 'transform 0.25s cubic-bezier(0.25, 1.56, 0.6, 1)'
                }}
                className="p-2.5 w-full relative"
            >
                {/* زر الخروج (X) */}
                <button
                    type="button"
                    disabled={isAdmin}
                    onClick={async (e) => {
                        e.stopPropagation();
                        if (userData?.accountStatus === 'blocked' || userData?.accountStatus === 'suspended') return;
                        try {
                            const currentIsRead = typeof n.isRead === 'object' && n.isRead !== null ? n.isRead : {};
                            await setDoc(doc(firestore!, 'notifications', n.id), {
                                isRead: {
                                    ...currentIsRead,
                                    [user.uid]: {
                                        read: true,
                                        readAt: new Date().toISOString()
                                    }
                                }
                            }, { merge: true });
                        } catch (err) {
                            console.error("Error marking read:", err);
                        }
                    }}
                    className={`absolute top-2.5 ${language === 'ar' ? 'left-2' : 'right-2'} transition-colors p-1 shrink-0 z-20 rounded-full ${
                        isAdmin
                            ? 'opacity-20 cursor-not-allowed text-gray-300'
                            : 'text-gray-400 hover:text-rose-500 hover:bg-slate-100'
                    }`}
                >
                    <X className="h-3.5 w-3.5" />
                </button>

                <div className="flex items-start gap-2 w-full px-1">
                    {/* غلاف الأفاتار مع زر التوسيع الموسع */}
                    <div className="relative shrink-0 flex flex-col items-center">
                        <NotificationAvatar userId={n.userId} notificationPhoto={n.imageUrl} />

                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                setIsExpanded(prev => !prev);
                            }}
                            className="p-1.5 -mx-1 rounded-full text-sky-400 hover:text-sky-600 hover:bg-sky-50 transition-colors shrink-0 z-20 mt-0.5 bg-white shadow-xs border border-slate-100 flex items-center justify-center min-w-[26px] min-h-[26px]"
                            title="توسيع / تصغير"
                        >
                            {isExpanded ? (
                                <ChevronUp className="h-4 w-4 text-sky-500" />
                            ) : (
                                <ChevronDown className="h-4 w-4 text-sky-400" />
                            )}
                        </button>
                    </div>

                    {/* الحاوية النصية القابلة للنقر */}
                    <div
                        onPointerDown={() => setIsJelly(true)}
                        onPointerUp={() => handleItemClick()}
                        onPointerCancel={() => setIsJelly(false)}
                        style={{
                            transform: isJelly ? 'scale3d(0.88, 1.15, 1) translateY(-2px)' : 'scale3d(1, 1, 1) translateY(0px)',
                            transition: 'transform 0.25s cubic-bezier(0.25, 1.56, 0.6, 1)'
                        }}
                        className={`flex flex-col items-start gap-0.5 flex-grow min-w-0 cursor-pointer select-none ${language === 'ar' ? 'pl-6' : 'pr-6'}`}
                    >
                        <span className={`font-bold text-xs text-slate-800 w-full ${language === 'ar' ? 'text-right' : 'text-left'}`}>
                            {n.title || t('إشعار')}
                        </span>

                        <div className={`text-[11px] text-gray-500 leading-relaxed w-full ${language === 'ar' ? 'text-right' : 'text-left'}`}>
                            {isExpanded ? (
                                <p className="whitespace-normal break-words w-full block">{n.message}</p>
                            ) : (
                                <p className="truncate w-full block">{n.message}</p>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

export function Header() {
    const { user } = useUser();
    const auth = useAuth();
    const firestore = useFirestore();
    const router = useRouter();
    const pathname = usePathname();
    const [userData, setUserData] = useState<any>(null);
    const [isBlocked, setIsBlocked] = useState<boolean>(false);
    const [notifications, setNotifications] = useState<NotificationItem[]>([]);
    const [totalEnvelopeCount, setTotalEnvelopeCount] = useState(0);

    const isManagerOrAdmin = userData?.userType === 'admin' || user?.email === 'mostafanagi1987@gmail.com';
    const isLawyer = userData?.userType === 'lawyer';

    const audioRef = useRef<HTMLAudioElement | null>(null);
    const lastChimeAtRef = useRef<number>(0);
    const bellReadyRef = useRef(false);
    const envelopeReadyRef = useRef(false);
    const prevBellCountRef = useRef<number>(0);
    const prevEnvelopeCountRef = useRef<number>(0);
    const isInitialLoadRef = useRef(true);
    const headerRef = useRef<HTMLElement | null>(null);

    const { t, language, setLanguage } = useLanguage();
    const [isNativeApp, setIsNativeApp] = useState(false);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const audio = new Audio('/notification-chime.mp3');
        audio.preload = 'auto';
        audioRef.current = audio;
        return () => {
            audio.pause();
            audioRef.current = null;
        };
    }, []);

    const playNotificationChime = useCallback(() => {
        if (typeof window === 'undefined' || typeof document === 'undefined') return;
        if (document.visibilityState !== 'visible') return;
        const now = Date.now();
        if (now - lastChimeAtRef.current < 500) return;
        lastChimeAtRef.current = now;

        const audio = audioRef.current || new Audio('/notification-chime.mp3');
        audio.preload = 'auto';
        audio.currentTime = 0;
        void audio.play().catch(() => {
            // المتصفح يمنع التشغيل التلقائي قبل التفاعل
        });
    }, []);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        // تفعيل وضع التطبيق الأصلي (Android & iOS) فقط لتطبيق safe-area وشريط اللوجو العلوي دون التأثير على متصفح الويب
        setIsNativeApp(Capacitor.isNativePlatform());
    }, []);

    // تحديث متغير --header-height تلقائياً مع تغيّر ارتفاع الهيدر أو Safe Area أو حجم الشاشة
    useEffect(() => {
        if (typeof window === 'undefined' || typeof document === 'undefined') return;

        const isHiddenRoute =
            pathname === '/' ||
            isBlocked ||
            userData?.accountStatus === 'blocked' ||
            userData?.accountStatus === 'suspended';

        if (isHiddenRoute || !headerRef.current) {
            document.documentElement.style.setProperty('--header-height', '0px');
            return;
        }

        const el = headerRef.current;
        const syncHeaderHeight = () => {
            const rect = el.getBoundingClientRect();
            const measuredHeight = Math.ceil(rect.height);
            if (measuredHeight > 0) {
                document.documentElement.style.setProperty('--header-height', `${measuredHeight}px`);
            }
        };

        syncHeaderHeight();
        const rafId = window.requestAnimationFrame(syncHeaderHeight);

        const observer = typeof ResizeObserver !== 'undefined'
            ? new ResizeObserver(() => {
                syncHeaderHeight();
            })
            : null;

        if (observer) {
            observer.observe(el);
        }

        window.addEventListener('resize', syncHeaderHeight);
        window.addEventListener('orientationchange', syncHeaderHeight);

        return () => {
            window.cancelAnimationFrame(rafId);
            if (observer) {
                observer.disconnect();
            }
            window.removeEventListener('resize', syncHeaderHeight);
            window.removeEventListener('orientationchange', syncHeaderHeight);
        };
    }, [isNativeApp, pathname, user, userData?.firstName, userData?.accountStatus, isBlocked, language]);

    useEffect(() => {
        if (user && firestore) {
            const unsubscribe = onSnapshot(doc(firestore, 'users', user.uid), (snap) => {
                if (snap.exists()) {
                    const data = snap.data();
                    const status = data.accountStatus;

                    if (status === 'blocked') {
                        setIsBlocked(true);
                        signOut(auth).then(() => {
                            window.location.replace('/login');
                        });
                        return;
                    }
                    setUserData(data);
                }
            });
            return () => unsubscribe();
        }
    }, [user, firestore, auth]);

    const isWithinGeoRange = (notif: NotificationItem) => {
        // 1. التنبيهات الإدارية والنظامية المحضّة (مبتعتمدش على المسافة)
        const isSystemOrAdminNotif =
            notif.type === 'new_user_alert' ||
            notif.type === 'direct_admin_message' ||
            notif.type === 'wallet_credited' ||
            notif.type === 'issue_report' ||
            notif.type === 'owner_issue_report';

        if (isSystemOrAdminNotif) return true;

        // 2. التنبيهات الموجهة لشخص بعينه بالـ ID مباشرة ومش ليها موقع جغرافي
        const notifLoc = (notif as any).locationCoords || notif.location;
        if (!notifLoc && (notif.targetUserId === user?.uid || notif.userId === user?.uid || notif.recipientId === user?.uid)) {
            return true;
        }

        // 3. التنبيهات الجغرافية (خدمات الزملاء + الاستشارات new_consultation + الطوارئ)
        // دي لازم يطبق عليها شرط المسافة الجغرافية بالمللي
        const isGeoRequirement =
            notif.type === 'colleague_request' ||
            notif.type === 'new_consultation' ||
            notif.type === 'emergency_request' ||
            notif.title === 'طلب خدمة من زميل' ||
            notif.title === 'طلب استشارة جديد';

        if (isGeoRequirement || notifLoc) {
            if (!notifLoc) return false; // لو إشعار مكاني وملوش إحداثيات ما يظهرش

            const isColleagueRequest = notif.type === 'colleague_request' || notif.title === 'طلب خدمة من زميل';

            if (isColleagueRequest) {
                const targetDateStr = notif.requestDate;
                const tomorrowStr = new Date(Date.now() + 86400000).toISOString().split('T')[0];
                const targetLoc = (targetDateStr === tomorrowStr) ? userData?.tomorrowsLocation : userData?.currentLocation;

                if (!targetLoc) return false;

                const latDiff = Math.abs(targetLoc.lat - notifLoc.lat);
                const lngDiff = Math.abs(targetLoc.lng - notifLoc.lng);
                return latDiff <= 0.05 && lngDiff <= 0.05;
            } else {
                // الاستشارات الجديدة (new_consultation) وطلبات الطوارئ
                const currentLoc = userData?.currentLocation;
                if (!currentLoc) return false;

                const latDiff = Math.abs(currentLoc.lat - notifLoc.lat);
                const lngDiff = Math.abs(currentLoc.lng - notifLoc.lng);
                return latDiff <= 0.05 && lngDiff <= 0.05;
            }
        }

        return true;
    };

    useEffect(() => {
        if (!user || !firestore || !userData || isBlocked || userData?.accountStatus === 'blocked' || userData?.accountStatus === 'suspended') return;

        bellReadyRef.current = false;

        // تحديد الأطراف المستهدفة: المستخدم نفسه أو كل المحامين إذا كان الإشعار عاماً
        const targetIds = isLawyer ? [user.uid, 'all_lawyers'] : [user.uid];

        // استعلام شامل ومباشر من جدول notifications يتأكد من مطابقة المستهدف أو صاحب العلاقة
        const qNotifs = query(
            collection(firestore, 'notifications'),
            or(
                where('userId', 'in', targetIds),
                where('targetUserId', '==', user.uid),
                where('recipientId', '==', user.uid)
            )
        );

        const unsubscribe = onSnapshot(qNotifs, { includeMetadataChanges: true }, (snapshot) => {
            const allData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) as NotificationItem[];

            const unreadForThisUser = allData.filter(n => {
                // احترام موعد الجدولة scheduledFor قبل إظهار الإشعار في الجرس
                if (!isScheduledDue(n)) return false;

                if (n.type === 'new_offer_from_colleague' && n.userId === user?.uid) {
                    return false;
                }

                // 1. حساب الـ isReadVal الأول عشان الكود يشوفه ومتظهرش مشكلة التعريف
                let isReadVal = false;
                if (n.isRead !== undefined) {
                    if (typeof n.isRead === 'boolean') isReadVal = n.isRead;
                    else if (typeof n.isRead === 'object' && n.isRead !== null) {
                        const st = n.isRead[user.uid];
                        isReadVal = (st === true || (typeof st === 'object' && st?.read));
                    }
                } else if ((n as any).read !== undefined) {
                    isReadVal = (n as any).read === true || (n as any).read === 'true';
                }

                // 2. الشرط بتاعنا يتحط هنا (بعد تعريف المتغيرات بأمان وبدون ما يمس الحالتين)
                if (
                    (n.type === 'new_consultation' || n.type === 'colleague_request' ||
                        n.title === 'طلب خدمة من زميل' || n.title === 'Service from a colleague' || n.title === 'خدمة من زميل' ||
                        n.title?.includes('طلب استشارة جديد')) &&
                    (n.requestStatus === 'assigned' || n.requestStatus === 'completed' ||
                        (n as any).status === 'assigned' || (n as any).status === 'completed')
                ) {
                    return false;
                }

                // 3. باقي الشروط الأصلية زي ما هي بدون مساس
                if (isReadVal) return false;
                return isWithinGeoRange(n);
            });

            // ترتيب الإشعارات حسب الأحدث
            unreadForThisUser.sort((a, b) => {
                const timeA = a.createdAt?.toMillis ? a.createdAt.toMillis() : new Date(a.createdAt || 0).getTime();
                const timeB = b.createdAt?.toMillis ? b.createdAt.toMillis() : new Date(b.createdAt || 0).getTime();
                return timeB - timeA;
            });

            const nextBellCount = unreadForThisUser.filter((n) => {
                if (n.type !== 'colleague_request' && n.title !== 'طلب خدمة من زميل') return true;
                if (n.requestStatus && n.requestStatus !== 'pending') return false;
                return isWithinGeoRange(n);
            }).length;

            setNotifications(unreadForThisUser);

            if (!bellReadyRef.current) {
                bellReadyRef.current = true;
                prevBellCountRef.current = nextBellCount;
                isInitialLoadRef.current = false;
                return;
            }

            const hasRemoteAddedNotif = snapshot.docChanges().some((change) => {
                if (change.type !== 'added' || change.doc.metadata.hasPendingWrites) return false;
                const newNotif = change.doc.data() as NotificationItem;
                if (newNotif.senderId === user.uid) return false;
                if (!isScheduledDue(newNotif)) return false;
                if (!isWithinGeoRange(newNotif)) return false;
                if ((newNotif.type === 'colleague_request' || newNotif.title === 'طلب خدمة من زميل') && newNotif.requestStatus && newNotif.requestStatus !== 'pending') {
                    return false;
                }
                return true;
            });

            if (nextBellCount > prevBellCountRef.current || hasRemoteAddedNotif) {
                playNotificationChime();
            }
            prevBellCountRef.current = nextBellCount;
            isInitialLoadRef.current = false;
        }, (error) => {
            console.error("Error fetching notifications:", error);
        });

        return () => unsubscribe();
    }, [user, firestore, userData, isLawyer, isBlocked, playNotificationChime]);

    useEffect(() => {
        if (!user || !firestore || isBlocked || userData?.accountStatus === 'blocked' || userData?.accountStatus === 'suspended') return;

        envelopeReadyRef.current = false;

        const qMessages = isManagerOrAdmin
            ? query(collection(firestore, 'messages'), where('senderId', '==', user.uid))
            : query(collection(firestore, 'messages'), where('receiverId', '==', user.uid), where('isRead', '==', false));

        const qAdminIssues = isManagerOrAdmin
            ? query(collection(firestore, 'admin_issues'), where('isRead', '==', false))
            : query(collection(firestore, 'admin_issues'), where('senderId', '==', user.uid));

        const qOwnerIssues = isManagerOrAdmin
            ? query(collection(firestore, 'Owner_issues'), where('isRead', '==', false))
            : query(collection(firestore, 'Owner_issues'), where('senderId', '==', user.uid));

        let unreadMsgsCount = 0;
        let activeAdminIssuesCount = 0;
        let activeOwnerIssuesCount = 0;
        let readySources = 0;

        const updateEnvelopeTotal = (fromRemoteWrite = false) => {
            const total = unreadMsgsCount + activeAdminIssuesCount + activeOwnerIssuesCount;
            setTotalEnvelopeCount(total);

            if (!envelopeReadyRef.current) {
                if (readySources >= 3) {
                    envelopeReadyRef.current = true;
                    prevEnvelopeCountRef.current = total;
                }
                return;
            }

            if (total > prevEnvelopeCountRef.current && fromRemoteWrite) {
                playNotificationChime();
            }
            prevEnvelopeCountRef.current = total;
        };

        const unsubMsgs = onSnapshot(qMessages, { includeMetadataChanges: true }, (snap) => {
            const msgsList = snap.docs.map(d => ({ id: d.id, ...d.data() as any }));

            // فلترة دقيقة لعداد الظرف للمستخدم والعادي والأدمن
            const validUnreadMsgs = msgsList.filter(msg => {
                const replies = msg.replies || [];
                if (replies.length > 0) {
                    const lastReply = replies[replies.length - 1];
                    // لو آخر رد من شخص آخر (الأدمن) والمستخدم لسه مقراهوش، عدّ الظرف!
                    const isFromOther = lastReply.senderId !== user.uid;
                    const isReadByMe = Array.isArray(lastReply.readBy) && lastReply.readBy.includes(user.uid);
                    return isFromOther && !isReadByMe;
                }
                // لو مفيش ردود والرسالة أساسية وغير مقروءة وموجهة للمستخدم
                return msg.isRead === false && msg.receiverId === user.uid;
            });

            unreadMsgsCount = validUnreadMsgs.length;
            if (readySources < 3) readySources += 1;
            const hasRemoteChange = snap.docChanges().some((c) => c.type === 'added' && !c.doc.metadata.hasPendingWrites);
            updateEnvelopeTotal(hasRemoteChange);

            snap.docChanges().forEach(async (change) => {
                if (change.type === 'added' && !isInitialLoadRef.current) {
                    const msgData = change.doc.data();
                    // تعريف senderOfAction بشكل صحيح هنا بناءً على الردود أو المرسل الأصلي
                    const replies = msgData.replies || [];
                    const lastReply = replies.length > 0 ? replies[replies.length - 1] : null;
                    const senderOfAction = lastReply ? lastReply.senderId : msgData.senderId;
                    if (senderOfAction === user.uid) {
                        return; // اخرج فوراً ولا تنشئ إشعاراً للمستخدم على فعله هو!
                    }
                    if (msgData.senderId !== user.uid) {
                        try {
                            await addDoc(collection(firestore, 'notifications'), {
                                title: `📩 ${t('رسالة جديدة من')} ${msgData.senderName || t('مستخدم')}`,
                                message: msgData.subject || msgData.message || msgData.text || t('وصلت رسالة جديدة تتطلب مراجعتك'),
                                senderName: msgData.senderName || t('مستخدم'),
                                senderId: msgData.senderId || '',
                                targetUserId: user.uid,
                                isRead: false,
                                createdAt: serverTimestamp(),
                                type: 'direct_admin_message'
                            });
                        } catch (err) {
                            console.error("Error creating notification for message:", err);
                        }
                    }
                }
            });
        });

        const unsubAdminIssues = onSnapshot(qAdminIssues, { includeMetadataChanges: true }, (snap) => {
            const issuesList = snap.docs.map(d => ({ id: d.id, ...d.data() as any }));

            const validIssues = issuesList.filter(item => {
                if (isManagerOrAdmin) {
                    if (item.senderId === user.uid && (!item.replies || item.replies.length === 0)) return false;
                    const replies = item.replies || [];
                    if (replies.length > 0) {
                        const lastReply = replies[replies.length - 1];
                        return lastReply.senderId !== user.uid;
                    }
                    const isUnassigned = item.status === 'unassigned' || !item.status || item.status === 'pending';
                    return isUnassigned && item.senderId !== user.uid;
                } else {
                    // للمستخدم العادي: صاحب البلاغ لا يجب أن يعد له الظرف أبداً إلا إذا كان هناك رد أخير حقيقي من الأدمن ولم يقرأه المستخدم
                    const replies = item.replies || [];
                    if (replies.length > 0) {
                        const lastReply = replies[replies.length - 1];
                        const isFromOther = lastReply.senderId !== user.uid;
                        const isReadByMe = Array.isArray(lastReply.readBy) && lastReply.readBy.includes(user.uid);
                        return isFromOther && !isReadByMe;
                    }
                    // لو البلاغ لسه ملوش ردود وصاحبه هو اللي باعت البلاغ، ممنوع يعد عليه نهائياً
                    return false;
                }
            });

            activeAdminIssuesCount = validIssues.length;
            if (readySources < 3) readySources += 1;
            const hasRemoteChange = snap.docChanges().some((c) => (c.type === 'added' || c.type === 'modified') && !c.doc.metadata.hasPendingWrites);
            updateEnvelopeTotal(hasRemoteChange);

            if (isManagerOrAdmin) {
                if (isInitialLoadRef.current) return;

                snap.docChanges().forEach(async (change) => {
                    if (change.type === 'added' || change.type === 'modified') {
                        const issueData = change.doc.data();
                        const issueId = change.doc.id;
                        const replies = issueData.replies || [];
                        const lastReply = replies.length > 0 ? replies[replies.length - 1] : null;

                        const currentSenderId = lastReply ? lastReply.senderId : issueData.senderId;
                        const currentMessage = lastReply ? (lastReply.text || t('رد جديد على البلاغ')) : (issueData.subject || issueData.text || t('وصل بلاغ جديد يتطلب مراجعتك'));

                        if (currentSenderId && currentSenderId !== user.uid) {
                            try {
                                const uniqueReplyKey = lastReply ? `${issueId}_reply_${replies.length}` : `${issueId}_init`;

                                const existingNotifQuery = query(
                                    collection(firestore, 'notifications'),
                                    where('requestId', '==', issueId),
                                    where('replyKey', '==', uniqueReplyKey)
                                );

                                const existingSnap = await getDocs(existingNotifQuery);

                                if (existingSnap.empty) {
                                    await addDoc(collection(firestore, 'notifications'), {
                                        title: lastReply ? `💬 ${t('رد جديد من')} ${lastReply.senderName || t('مستخدم')}` : `🚨 ${t('بلاغ جديد من')} ${issueData.senderName || t('مستخدم')}`,
                                        message: currentMessage,
                                        senderName: lastReply ? lastReply.senderName : (issueData.senderName || t('مستخدم')),
                                        senderId: currentSenderId,
                                        targetUserId: user.uid,
                                        requestId: issueId,
                                        replyKey: uniqueReplyKey,
                                        isRead: {},
                                        createdAt: serverTimestamp(),
                                        type: 'issue_report'
                                    });
                                }
                            } catch (err) {
                                console.error("Error creating notification for issue:", err);
                            }
                        }
                    }
                });
            }
        });

        const unsubOwnerIssues = onSnapshot(qOwnerIssues, { includeMetadataChanges: true }, (snap) => {
            const ownerList = snap.docs.map(d => ({ id: d.id, ...d.data() as any }));

            const validOwnerIssues = ownerList.filter(item => {
                if (isManagerOrAdmin) {
                    if (item.senderId === user.uid && (!item.replies || item.replies.length === 0)) return false;

                    const replies = item.replies || [];
                    if (replies.length > 0) {
                        const lastReply = replies[replies.length - 1];
                        return lastReply.senderId !== user.uid;
                    }

                    const isUnassigned = item.status === 'unassigned' || !item.status || item.status === 'pending';
                    return isUnassigned && item.senderId !== user.uid;
                } else {
                    // للمستخدم العادي في مشاكل الملاك
                    const replies = item.replies || [];
                    if (replies.length > 0) {
                        const lastReply = replies[replies.length - 1];
                        return lastReply.senderId !== user.uid;
                    }
                    return false;
                }
            });

            activeOwnerIssuesCount = validOwnerIssues.length;
            if (readySources < 3) readySources += 1;
            const hasRemoteChange = snap.docChanges().some((c) => (c.type === 'added' || c.type === 'modified') && !c.doc.metadata.hasPendingWrites);
            updateEnvelopeTotal(hasRemoteChange);
        });

        return () => {
            unsubMsgs();
            unsubAdminIssues();
            unsubOwnerIssues();
        };
    }, [user, firestore, isManagerOrAdmin, isBlocked, userData?.accountStatus, playNotificationChime]);

    const filteredNotifications = notifications.filter((n) => {
        if (!isScheduledDue(n)) return false;
        if (n.type !== 'colleague_request' && n.title !== 'طلب خدمة من زميل') return true;
        if (n.requestStatus && n.requestStatus !== 'pending') return false;
        return isWithinGeoRange(n);
    });

    const handleLogout = async () => {
        try {
            if (typeof window !== 'undefined') {
                localStorage.removeItem('pending_fcm_token');
            }

            if (user && firestore) {
                await updateDoc(doc(firestore, 'users', user.uid), {
                    activeDeviceId: deleteField(),
                    fcmToken: deleteField()
                });
            }

            await signOut(auth);

            window.location.href = '/';
        } catch (e) {
            console.error("Error during logout:", e);
        }
    };

    if (pathname === '/' || isBlocked || userData?.accountStatus === 'blocked' || userData?.accountStatus === 'suspended') return null;

    return (
        <header
            ref={headerRef}
            style={
                isNativeApp
                    ? { paddingTop: 'env(safe-area-inset-top, 0px)' }
                    : undefined
            }
            className="fixed top-0 left-0 right-0 z-50 w-full border-b border-border/40 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/85 shadow-sm overflow-visible box-border"
        >
            {/* شريط اللوجو العلوي في التطبيق الأصلي (Android & iOS) يتكيف تلقائياً مع كل النوتشات */}
            {isNativeApp && (
                <div className="w-full pt-1.5 pb-0.5 flex items-center justify-center select-none pointer-events-none px-4">
                    <img
                        src="/Attorney-Developer-logo-black&white.png"
                        alt="Attorney Developer Logo"
                        className="h-6 sm:h-7 w-auto max-w-[150px] object-contain shrink-0"
                    />
                </div>
            )}

            <div className="container flex h-14 max-w-7xl items-center px-2 sm:px-4 justify-between gap-1 sm:gap-2 min-w-0">
                {user && userData?.accountStatus !== 'blocked' && userData?.accountStatus !== 'suspended' ? (
                    <>
                        <div className="flex items-center gap-1 sm:gap-2 min-w-0 flex-1">
                            {/* قائمة البروفايل */}
                            <DropdownMenu dir={language === 'ar' ? 'rtl' : 'ltr'}>
                                <DropdownMenuTrigger asChild>
                                    <Button
                                        dir={language === 'ar' ? 'rtl' : 'ltr'}
                                        className="flex items-center gap-1 px-1.5 hover:bg-slate-100 max-w-[130px] sm:max-w-[170px] min-w-0 rounded-xl shrink-0"
                                        variant="ghost"
                                    >
                                        {language === 'ar' ? (
                                            <>
                                                <div className="text-right overflow-hidden min-w-0">
                                                    <p className="text-[11px] sm:text-xs font-bold text-slate-700 truncate max-w-[76px] sm:max-w-[110px]">
                                                        {t('أهلاً')} {userData?.firstName ? userData.firstName.split(' ')[0] : t('مستخدم')}
                                                    </p>
                                                </div>
                                                <Avatar className="h-7 w-7 sm:h-8 sm:w-8 border flex-shrink-0">
                                                    <AvatarImage src={userData?.photoURL} />
                                                    <AvatarFallback><User className="h-4 w-4" /></AvatarFallback>
                                                </Avatar>
                                            </>
                                        ) : (
                                            <>
                                                <Avatar className="h-7 w-7 sm:h-8 sm:w-8 border flex-shrink-0">
                                                    <AvatarImage src={userData?.photoURL} />
                                                    <AvatarFallback><User className="h-4 w-4" /></AvatarFallback>
                                                </Avatar>
                                                <div className="text-left overflow-hidden min-w-0">
                                                    <p className="text-[11px] sm:text-xs font-bold text-slate-700 truncate max-w-[76px] sm:max-w-[110px]">
                                                        {t('أهلاً')} {userData?.firstName ? userData.firstName.split(' ')[0] : t('مستخدم')}
                                                    </p>
                                                </div>
                                            </>
                                        )}
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent
                                    align="end"
                                    sideOffset={8}
                                    className="w-56 max-w-[calc(100vw-2rem)] rounded-2xl p-2 shadow-2xl border border-slate-100 bg-white z-50"
                                >
                                    <DropdownMenuItem
                                        dir={language === 'ar' ? 'rtl' : 'ltr'}
                                        className="flex items-center gap-2.5 cursor-pointer p-2.5 rounded-xl hover:bg-slate-50 transition-colors"
                                        onClick={() => {
                                            if (userData?.accountStatus === 'blocked' || userData?.accountStatus === 'suspended') return;
                                            let dashboardPath = '/client/dashboard';
                                            if (userData?.userType === 'lawyer') {
                                                dashboardPath = '/lawyer/dashboard';
                                            } else if (userData?.userType === 'admin' || isManagerOrAdmin) {
                                                dashboardPath = '/admin/dashboard';
                                            }
                                            router.push(dashboardPath);
                                        }}
                                    >
                                        <LayoutDashboard className="h-4 w-4 text-slate-600 flex-shrink-0" />
                                        <span className="text-xs font-bold text-slate-800">{t('لوحة التحكم')}</span>
                                    </DropdownMenuItem>

                                    <DropdownMenuItem
                                        dir={language === 'ar' ? 'rtl' : 'ltr'}
                                        className="flex items-center gap-2.5 cursor-pointer p-2.5 rounded-xl hover:bg-slate-50 transition-colors"
                                        onClick={() => { if (userData?.accountStatus !== 'blocked' && userData?.accountStatus !== 'suspended') router.push('/profile'); }}
                                    >
                                        <User className="h-4 w-4 text-slate-600 flex-shrink-0" />
                                        <span className="text-xs font-bold text-slate-800">{t('الملف الشخصي')}</span>
                                    </DropdownMenuItem>

                                    <DropdownMenuItem
                                        dir={language === 'ar' ? 'rtl' : 'ltr'}
                                        className="flex items-center gap-2.5 cursor-pointer p-2.5 rounded-xl hover:bg-slate-50 transition-colors"
                                        onClick={() => { if (userData?.accountStatus !== 'blocked' && userData?.accountStatus !== 'suspended') router.push('/payments'); }}
                                    >
                                        <CreditCard className="h-4 w-4 text-slate-600 flex-shrink-0" />
                                        <span className="text-xs font-bold text-slate-800">{t('المدفوعات')}</span>
                                    </DropdownMenuItem>

                                    <DropdownMenuSeparator className="my-1 border-slate-100" />

                                    <DropdownMenuItem
                                        dir={language === 'ar' ? 'rtl' : 'ltr'}
                                        className="text-rose-500 font-bold flex items-center gap-2.5 cursor-pointer p-2.5 rounded-xl hover:bg-rose-50 transition-colors"
                                        onClick={handleLogout}
                                    >
                                        <LogOut className="h-4 w-4 text-rose-500 flex-shrink-0" />
                                        <span className="text-xs font-bold">{t('تسجيل خروج')}</span>
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>

                            <Dialog>
                                <DialogTrigger asChild>
                                    <Button className="px-2 text-xs font-bold text-slate-700 hover:bg-slate-100 flex-shrink-0 rounded-xl" variant="ghost">AI</Button>
                                </DialogTrigger>
                                <DialogContent onPointerDownOutside={(e) => e.preventDefault()} className="p-0 max-w-2xl h-[90dvh] sm:h-[80vh] flex flex-col overflow-hidden border-none shadow-2xl rounded-2xl">
                                    <div className="sr-only">
                                        <DialogTitle>{t('المساعد الذكي')}</DialogTitle>
                                        <DialogDescription>{t('مساعد محامي لايڤ AI')}</DialogDescription>
                                    </div>
                                    <ChatDialog userType={userData?.userType || 'client'} userName={userData?.firstName || 'مستخدم'} userId={user.uid} />
                                </DialogContent>
                            </Dialog>

                            <button
                                onClick={() => setLanguage(language === 'ar' ? 'en' : 'ar')}
                                className="flex items-center gap-1 px-2 py-1 text-[11px] sm:text-sm font-bold rounded-xl border border-slate-200 bg-background hover:bg-slate-50 transition-colors text-slate-700 flex-shrink-0 shadow-sm"
                                title="تغيير اللغة / Change Language"
                            >
                                <span>🌐</span>
                                <span>{language === 'ar' ? t('English') : t('العربية')}</span>
                            </button>
                        </div>

                        <div className="flex items-center gap-0.5 sm:gap-2 flex-shrink-0">
                            {/* زر البريد/الرسائل */}
                            <Button
                                className="relative flex-shrink-0 rounded-xl h-8 w-8 sm:h-9 sm:w-9"
                                onClick={() => { if (userData?.accountStatus !== 'blocked' && userData?.accountStatus !== 'suspended') router.push('/messages'); }}
                                size="icon"
                                variant="ghost"
                                title="البلاغات والرسائل"
                            >
                                <Mail className="h-4 w-4 sm:h-5 sm:w-5 text-slate-600" />
                                {totalEnvelopeCount > 0 && (
                                    <Badge className="absolute -top-1 -right-1 h-4 w-4 justify-center p-0 bg-red-600 text-white text-[10px]">
                                        {totalEnvelopeCount}
                                    </Badge>
                                )}
                            </Button>

                            {/* قائمة التنبيهات */}
                            <DropdownMenu dir={language === 'ar' ? 'rtl' : 'ltr'}>
                                <DropdownMenuTrigger asChild>
                                    <Button className="relative flex-shrink-0 rounded-xl h-8 w-8 sm:h-9 sm:w-9" size="icon" variant="ghost">
                                        <Bell className="h-4 w-4 sm:h-5 sm:w-5 text-slate-600" />
                                        {filteredNotifications.length > 0 && (
                                            <Badge className="absolute -top-1 -right-1 h-4 w-4 justify-center p-0 bg-red-600 text-white text-[10px]">
                                                {filteredNotifications.length}
                                            </Badge>
                                        )}
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent
                                    align="end"
                                    sideOffset={8}
                                    className="w-80 max-w-[calc(100vw-2rem)] rounded-2xl p-2 shadow-2xl border border-slate-100 bg-white z-50 max-h-[400px] overflow-y-auto"
                                >
                                    <div className="px-3 py-2.5 font-bold text-xs border-b border-slate-100 text-center text-indigo-600">
                                        {t('التنبيهات')}
                                    </div>
                                    <div className="py-1 space-y-1">
                                        {filteredNotifications.length > 0 ? (
                                            filteredNotifications.map((n) => (
                                                <NotificationDropdownItem
                                                    key={n.id}
                                                    n={n}
                                                    t={t}
                                                    language={language}
                                                    userData={userData}
                                                    user={user}
                                                    firestore={firestore}
                                                    router={router}
                                                />
                                            ))
                                        ) : (
                                            <div className="p-6 text-center text-xs font-bold text-slate-400">
                                                {t('لا توجد تنبيهات')}
                                            </div>
                                        )}
                                    </div>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </div>
                    </>
                ) : null}
            </div>
        </header>
    );
}