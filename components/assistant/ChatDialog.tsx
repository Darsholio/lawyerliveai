'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Send, Loader2, X } from 'lucide-react';
import { Button } from '../ui/button';
import { ScrollArea } from '../ui/scroll-area';
import { Avatar, AvatarFallback, AvatarImage } from '../ui/avatar';
import { cn } from '@/lib/utils';
import { doc, getDoc, getDocs, setDoc, addDoc, collection, serverTimestamp, arrayUnion } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { sendAssistantMessageAction, publishClientRequestAction } from '@/app/actions/assistant-action';
import { useLanguage } from '@/components/language-switcher';

const BOT_AVATAR_URL = "https://firebasestorage.googleapis.com/v0/b/studio-4874747706-60478.firebasestorage.app/o/Notification%20icons%2F1789238945154%20(2).png?alt=media&token=d2e545c4-5b64-453c-ac00-fb4ccf8e93f9";
const SUPER_ADMIN_ID = "XHRJQedcrcVNpSHGCwUWiCwlQdq2";
const GUEST_STORAGE_KEY = "lawyerlive_guest_chat_session_v1";
const FAREWELL_CLOSE_DELAY_MS = 4000;

type DetectedLang = 'ar' | 'en' | 'other';

function detectLanguage(text: string): DetectedLang {
    const cleaned = text.trim();
    if (!cleaned) return 'ar';

    const arabicMatches = cleaned.match(/[\u0600-\u06FF]/g) || [];
    const latinMatches = cleaned.match(/[A-Za-z]/g) || [];

    if (arabicMatches.length > 0 && arabicMatches.length >= latinMatches.length) {
        return 'ar';
    }
    if (latinMatches.length > 0 && latinMatches.length > arabicMatches.length) {
        return 'en';
    }
    return 'other';
}

function cleanDisplayText(raw: string): string {
    return raw
        .replace(/\*\*/g, '')
        .replace(/\[\s*[^\]]*\s*\]/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function isFarewellMessage(text: string): boolean {
    const clean = text.trim().toLowerCase();
    if (!clean || clean.length > 45) return false;

    if (/[؟?]|فكرني|ذكرني|نبهني|ضيف|أضف|اضف|هات|اعرض|عندي|كام|امتى|إمتى|ليه|طلب|استشارة|طوارئ|جلسة|أجندة|اجندة/.test(clean)) {
        return false;
    }

    return /(?:^|\s)(سلام|ماشي سلام|سلام |مع السلامة|باي|bye|goodbye|cya|see ya|see you|later|catch you later|take care|تصبح على خير|إلى اللقاء|الى اللقاء)(?:\s|$|!|\.|،)/i.test(
        clean
    );
}

function isPublishConfirmation(text: string): boolean {
    const normalized = text.trim().toLowerCase();
    return (
        normalized === 'نعم' ||
        normalized === 'yes' ||
        normalized.includes('انشر') ||
        normalized.includes('نشر الطلب') ||
        normalized.includes('تمام انشر') ||
        normalized.includes('اعتمد') ||
        normalized.includes('publish') ||
        normalized.includes('حاول تاني') ||
        normalized.includes('حاول ثاني') ||
        normalized.includes('try again')
    );
}

function detectDraftRequestType(clientText: string, subjectText: string): 'consultation' | 'emergency' {
    const combined = `${clientText} ${subjectText}`.toLowerCase();
    const isExplicitEmergency =
        clientText.includes('طوارئ') ||
        clientText.includes('طارئ') ||
        clientText.includes('في القسم') ||
        clientText.includes('قسم شرطة') ||
        clientText.includes('خبطت') ||
        clientText.includes('حادثة') ||
        clientText.includes('حادث') ||
        clientText.includes('استغاثة') ||
        clientText.includes('يجيلي دلوقتي') ||
        clientText.includes('يكلمني حالاً') ||
        clientText.includes('يكلمني حالا') ||
        combined.includes('emergency') ||
        combined.includes('police') ||
        combined.includes('accident');

    return isExplicitEmergency ? 'emergency' : 'consultation';
}

function extractCleanDraftWording(rawClientText: string, aiReplyText: string): {
    subject: string;
    details: string;
} {
    const subjectLineMatch = aiReplyText.match(/(?:الموضوع|Subject)\s*[:：]\s*([^\n]+)/i);
    const detailsLineMatch = aiReplyText.match(/(?:التفاصيل|Details|ملخص الحالة)\s*[:：]\s*([^\n]+)/i);

    let subject = subjectLineMatch?.[1]?.trim() || '';
    let details = detailsLineMatch?.[1]?.trim() || '';

    if (!subject) {
        if (rawClientText.includes('طلاق') || rawClientText.includes('خلع') || rawClientText.includes('نفقة') || rawClientText.includes('حضانة')) {
            subject = 'أحوال شخصية';
        } else if (rawClientText.includes('قسم') || rawClientText.includes('محضر') || rawClientText.includes('جنائي')) {
            subject = 'جنائي';
        } else if (rawClientText.includes('عربية') || rawClientText.includes('حادث') || rawClientText.includes('مرور')) {
            subject = 'مرور وحوادث';
        } else if (rawClientText.includes('إيجار') || rawClientText.includes('عقد') || rawClientText.includes('مدني')) {
            subject = 'مدني وعقود إيجار';
        } else {
            subject = 'استشارة قانونية';
        }
    }

    if (!details || details.includes('خطوات طلب الاستشارة')) {
        details = rawClientText.trim();
    }

    return { subject, details };
}

function calcDistanceKm(
    loc1: { lat: number; lng: number },
    loc2: { lat: number; lng: number }
): number {
    const R = 6371;
    const dLat = ((loc2.lat - loc1.lat) * Math.PI) / 180;
    const dLng = ((loc2.lng - loc1.lng) * Math.PI) / 180;
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos((loc1.lat * Math.PI) / 180) *
            Math.cos((loc2.lat * Math.PI) / 180) *
            Math.sin(dLng / 2) *
            Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

interface QuickAction {
    label: string;
    href?: string;
    promptText?: string;
}

interface Message {
    role: 'user' | 'model';
    content: string;
    timestamp: Date;
    actions?: QuickAction[];
    lang?: DetectedLang;
    confirmPrompt?: string;
}

interface ChatDialogProps {
    userType: 'guest' | 'lawyer' | 'consultant' | 'admin' | 'client';
    userName?: string;
    userId?: string;
    userPhoto?: string;
    onClose?: () => void;
}

function extractQuickActions(
    text: string,
    roleType: string,
    translate: (key: string) => string,
    hasDraft?: boolean
): QuickAction[] {
    const actions: QuickAction[] = [];
    const lower = text.toLowerCase();

    if (roleType === 'client') {
        if (hasDraft) {
            actions.push({ label: translate('نعم ، انشر طلبي'), promptText: translate('نعم') });
        }
        if (text.includes('استشارة') || text.includes('عرض') || text.includes('دفع') || lower.includes('consultation')) {
            actions.push({ label: translate('طلب استشارة'), href: '/client/new-consultation' });
        }
        if (text.includes('طوارئ') || text.includes('طارئ') || lower.includes('emergency')) {
            actions.push({ label: translate('طلب محامي طوارئ'), href: '/client/emergency-lawyer' });
        }
    } else if (roleType === 'lawyer') {
        if (text.includes('زميل') || text.includes('خدمة') || text.includes('مأمورية') || lower.includes('colleague')) {
            actions.push({ label: translate('طلب خدمة من زميل'), href: '/lawyer/colleagues' });
        }
        if (text.includes('أجندة') || text.includes('مواعيد') || text.includes('مهام') || lower.includes('agenda')) {
            actions.push({ label: translate('فتح الأجندة'), href: '/lawyer/agenda' });
        }
    } else if (roleType === 'guest') {
        if (
            text.includes('حساب') ||
            text.includes('تسجيل') ||
            text.includes('فتح حساب') ||
            text.includes('عميل') ||
            lower.includes('account') ||
            lower.includes('sign up') ||
            lower.includes('register') ||
            lower.includes('client')
        ) {
            actions.push({ label: translate('إنشاء حساب جديد'), href: '/signup' });
            actions.push({ label: translate('تسجيل الدخول'), href: '/login' });
        }
    }

    return actions;
}

export default function ChatDialog({ userType = 'guest', userName: initialUserName, userId, userPhoto: initialUserPhoto, onClose }: ChatDialogProps) {
    const router = useRouter();
    const [messages, setMessages] = useState<Message[]>([]);
    const [input, setInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [activeLang, setActiveLang] = useState<DetectedLang>('ar');
    const [pendingDraft, setPendingDraft] = useState<{
        type: 'consultation' | 'emergency';
        subject: string;
        summary: string;
    } | null>(null);
    const { t, language } = useLanguage();

    // حالات لجلب البيانات من جدول users مباشرة للضمان
    const [fetchedPhoto, setFetchedPhoto] = useState<string | undefined>(initialUserPhoto);
    const [fetchedName, setFetchedName] = useState<string | undefined>(initialUserName);

    const scrollRef = useRef<HTMLDivElement>(null);
    const farewellTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const clearFarewellTimer = useCallback(() => {
        if (farewellTimerRef.current) {
            clearTimeout(farewellTimerRef.current);
            farewellTimerRef.current = null;
        }
    }, []);

    const triggerModalClose = useCallback(() => {
        clearFarewellTimer();
        if (onClose) {
            onClose();
        } else if (typeof window !== 'undefined' && window.history.length > 1) {
            router.back();
        }
    }, [clearFarewellTimer, onClose, router]);

    const scheduleFarewellClose = useCallback((userText: string) => {
        clearFarewellTimer();
        if (!isFarewellMessage(userText)) return;

        farewellTimerRef.current = setTimeout(() => {
            triggerModalClose();
        }, FAREWELL_CLOSE_DELAY_MS);
    }, [clearFarewellTimer, triggerModalClose]);

    useEffect(() => {
        return () => {
            clearFarewellTimer();
        };
    }, [clearFarewellTimer]);

    const isSuperAdmin = userId === SUPER_ADMIN_ID;
    const effectiveRole = isSuperAdmin ? 'consultant' : userType;
    const isGuestSession = effectiveRole === 'guest' && !userId;
    const cacheStorageKey = isGuestSession
        ? GUEST_STORAGE_KEY
        : `lawyerlive_chat_cache_${effectiveRole}_${userId || 'anon'}`;

    // جلب صورة البروفايل والاسم مباشرة من جدول users لو الـ userId متوفر
    useEffect(() => {
        async function fetchUserData() {
            if (!userId) return;
            try {
                const userDocRef = doc(db, 'users', userId);
                const userSnap = await getDoc(userDocRef);
                if (userSnap.exists()) {
                    const data = userSnap.data();
                    if (data.photoURL) {
                        setFetchedPhoto(data.photoURL);
                    }
                    if (data.name || data.fullName || data.displayName) {
                        setFetchedName(data.name || data.fullName || data.displayName);
                    }
                }
            } catch (error) {
                console.error("Error fetching user photo/name:", error);
            }
        }
        fetchUserData();
    }, [userId]);

    // استخدام الصورة المتاحة سواء من الـ props أو اللي اتجلبت مباشرة
    const activePhoto = fetchedPhoto || initialUserPhoto;
    const activeName = fetchedName || initialUserName;
    const userFirstLetter = activeName ? activeName.trim().charAt(0) : t('U');

    // استعادة المحادثة من الكاش ستورج (sessionStorage) بدون قراءات إضافية من قاعدة البيانات
    useEffect(() => {
        if (messages.length > 0) return;

        if (typeof window !== 'undefined') {
            try {
                const savedRaw = window.sessionStorage.getItem(cacheStorageKey);
                if (savedRaw) {
                    const parsed = JSON.parse(savedRaw);
                    if (Array.isArray(parsed?.messages) && parsed.messages.length > 0) {
                        const restored: Message[] = parsed.messages.map((m: any) => ({
                            role: m.role === 'user' ? 'user' : 'model',
                            content: String(m.content || ''),
                            timestamp: m.timestamp ? new Date(m.timestamp) : new Date(),
                            actions: Array.isArray(m.actions) ? m.actions : undefined,
                            lang: m.lang || 'ar',
                            confirmPrompt: m.confirmPrompt || undefined,
                        }));
                        setMessages(restored);
                        if (parsed.activeLang) setActiveLang(parsed.activeLang);
                        if (parsed.pendingDraft) setPendingDraft(parsed.pendingDraft);
                        return;
                    }
                }
            } catch (err) {
                console.warn("Chat cache restore skipped:", err);
            }
        }

        const welcome = isSuperAdmin
            ? `${t('أهلاً بك يا سيادة المستشار')} ${activeName || ''}، ${t('كيف يمكنني مساعدتك ؟')}`
            : userType === 'lawyer'
                ? `${t('أهلاً بك يا')} ${activeName || ''}، ${t('أساعدك ازاي ؟.')}`
                : t('أهلاً بك في منصة محامي لايڤ AI، كيف يمكنني مساعدتك ؟');
        setMessages([{ role: 'model', content: welcome, timestamp: new Date(), lang: 'ar' }]);
    }, [userType, activeName, messages.length, isSuperAdmin, cacheStorageKey, t]);

    // حفظ المحادثة وحالتها في الكاش ستورج (sessionStorage) تلقائياً
    useEffect(() => {
        if (messages.length === 0 || typeof window === 'undefined') return;
        try {
            window.sessionStorage.setItem(
                cacheStorageKey,
                JSON.stringify({
                    activeLang,
                    pendingDraft,
                    messages: messages.slice(-30).map(m => ({
                        role: m.role,
                        content: m.content,
                        timestamp: m.timestamp.toISOString(),
                        actions: m.actions,
                        lang: m.lang,
                        confirmPrompt: m.confirmPrompt,
                    })),
                })
            );
        } catch (err) {
            console.warn("Chat cache save skipped:", err);
        }
    }, [messages, activeLang, pendingDraft, cacheStorageKey]);

    // التمرير التلقائي لأسفل الشات
    useEffect(() => {
        if (scrollRef.current) {
            const scrollContainer = scrollRef.current.querySelector('[data-radix-scroll-area-viewport]');
            if (scrollContainer) {
                scrollContainer.scrollTo({ top: scrollContainer.scrollHeight, behavior: 'smooth' });
            }
        }
    }, [messages]);

    const persistConversationAndInsights = async (
        targetUserId: string | undefined,
        targetUserName: string | undefined,
        targetRole: string,
        userText: string,
        botText: string
    ) => {
        if (!targetUserId || targetRole === 'guest') return;

        const cleanName = targetUserName || t('مستخدم');
        const nowIso = new Date().toISOString();

        try {
            const chatDocRef = doc(db, 'users', targetUserId, 'assistant_chats', 'current_session');
            await setDoc(
                chatDocRef,
                {
                    userId: targetUserId,
                    userName: cleanName,
                    userType: targetRole,
                    updatedAt: serverTimestamp(),
                    messages: arrayUnion(
                        { role: 'user', content: userText, createdAt: nowIso },
                        { role: 'model', content: botText, createdAt: nowIso }
                    )
                },
                { merge: true }
            );
        } catch (err) {
            console.warn("Chat persistence skipped/failed:", err);
        }

        try {
            await addDoc(collection(db, 'ai_insights'), {
                userId: targetUserId,
                userName: cleanName,
                userType: targetRole,
                prompt: userText,
                summary: botText.slice(0, 400),
                createdAt: serverTimestamp(),
                date: nowIso.split('T')[0]
            });
        } catch (err) {
            console.warn("AI insights logging skipped/failed:", err);
        }
    };

    const sendMessageText = async (rawText: string) => {
        const userMsg = rawText.trim();
        if (!userMsg || isLoading) return;

        clearFarewellTimer();

        const detected = detectLanguage(userMsg);
        const resolvedLang: DetectedLang = detected === 'other' ? activeLang : detected;
        setActiveLang(resolvedLang);

        setMessages(prev => [...prev, { role: 'user', content: userMsg, timestamp: new Date(), lang: resolvedLang }]);
        setIsLoading(true);

        try {
            // إذا كان العميل يؤكد نشر مسودة طلب جاهزة (أو يطلب إعادة المحاولة بعد فشل النشر)
            if (effectiveRole === 'client' && pendingDraft && isPublishConfirmation(userMsg)) {
                if (!userId) {
                    const loginMsg =
                        resolvedLang === 'en'
                            ? 'Please log in first with a client account so your request can be published.'
                            : 'يرجى تسجيل الدخول أولاً بحساب عميل ليتم نشر طلبك.';
                    setMessages(prev => [
                        ...prev,
                        { role: 'model', content: loginMsg, timestamp: new Date(), lang: resolvedLang }
                    ]);
                    return;
                }

                try {
                    const userSnap = await getDoc(doc(db, 'users', userId));
                    const uData = userSnap.exists() ? userSnap.data() : {};
                    const dbRole = uData?.role || uData?.userType;

                    if (dbRole && dbRole !== 'client') {
                        const roleMsg =
                            resolvedLang === 'en'
                                ? 'Only client accounts are permitted to publish consultation or emergency requests.'
                                : 'نشر طلبات الاستشارة والطوارئ متاح لحسابات العملاء (Client) فقط.';
                        setMessages(prev => [
                            ...prev,
                            { role: 'model', content: roleMsg, timestamp: new Date(), lang: resolvedLang }
                        ]);
                        return;
                    }

                    let coords: { lat: number; lng: number } | null = null;
                    if (typeof window !== 'undefined' && navigator.geolocation) {
                        coords = await new Promise((resolve) => {
                            const timer = setTimeout(() => resolve(null), 3000);
                            navigator.geolocation.getCurrentPosition(
                                (pos) => {
                                    clearTimeout(timer);
                                    resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude });
                                },
                                () => {
                                    clearTimeout(timer);
                                    resolve(null);
                                },
                                { enableHighAccuracy: false, timeout: 2500 }
                            );
                        });
                    }

                    const resolvedCoords =
                        coords ||
                        (uData?.currentLocation &&
                        typeof uData.currentLocation.lat === 'number' &&
                        typeof uData.currentLocation.lng === 'number'
                            ? { lat: uData.currentLocation.lat, lng: uData.currentLocation.lng }
                            : null);

                    const clientName =
                        uData?.firstName ||
                        uData?.fullName ||
                        uData?.name ||
                        activeName ||
                        t('عميل');
                    const cleanSummary = pendingDraft.summary.slice(0, 2000).trim();
                    const cleanSubject =
                        pendingDraft.subject ||
                        (pendingDraft.type === 'emergency'
                            ? (resolvedLang === 'en' ? 'Emergency' : 'طوارئ')
                            : (resolvedLang === 'en' ? 'Legal Consultation' : 'استشارة قانونية'));

                    try {
                        await publishClientRequestAction({
                            userId,
                            userName: clientName,
                            userType: effectiveRole,
                            requestType: pendingDraft.type,
                            subject: cleanSubject,
                            summaryText: cleanSummary,
                            locationCoords: resolvedCoords,
                            language: resolvedLang,
                        });
                    } catch {
                        // نتابع النشر المباشر عبر Firestore Client SDK لضمان التنفيذ الفوري دون تعطل
                    }

                    let createdDoc;
                    if (pendingDraft.type === 'emergency') {
                        createdDoc = await addDoc(collection(db, 'emergency_lawyer'), {
                            clientId: userId,
                            clientName,
                            clientPhone: uData?.phoneNumber || uData?.phone || '',
                            situationDescription: cleanSummary,
                            isEmergency: true,
                            locationCoords: resolvedCoords,
                            status: 'pending',
                            offers: [],
                            assignedLawyerId: null,
                            assignedLawyerName: null,
                            assignedLawyerPhone: null,
                            createdAt: serverTimestamp(),
                        });
                    } else {
                        createdDoc = await addDoc(collection(db, 'consultation_requests'), {
                            clientId: userId,
                            clientName,
                            subject: cleanSubject,
                            summary: cleanSummary,
                            offeredPrice: 0,
                            lawyerId: null,
                            status: 'pending',
                            isEmergency: false,
                            createdAt: serverTimestamp(),
                            hasUnreadByLawyer: true,
                            clientHasUnread: false,
                            locationCoords: resolvedCoords,
                        });
                    }

                    if (resolvedCoords) {
                        try {
                            const usersSnap = await getDocs(collection(db, 'users'));
                            const notifPromises: Promise<any>[] = [];
                            const clientArea = uData?.location || (resolvedLang === 'en' ? 'your area' : 'منطقتك');

                            usersSnap.forEach((uDoc) => {
                                if (uDoc.id === userId) return;
                                const targetData = uDoc.data();
                                const targetRole = targetData?.userType || targetData?.role;
                                const targetLoc = targetData?.currentLocation;

                                if (
                                    targetRole === 'lawyer' &&
                                    targetLoc &&
                                    typeof targetLoc.lat === 'number' &&
                                    typeof targetLoc.lng === 'number'
                                ) {
                                    const dist = calcDistanceKm(resolvedCoords, {
                                        lat: targetLoc.lat,
                                        lng: targetLoc.lng,
                                    });
                                    if (dist <= 10) {
                                        if (pendingDraft.type === 'emergency') {
                                            notifPromises.push(
                                                addDoc(collection(db, 'notifications'), {
                                                    senderId: userId,
                                                    targetUserId: uDoc.id,
                                                    type: 'emergency_request',
                                                    location: resolvedCoords,
                                                    title: t('🚨 نداء استغاثة عاجل!'),
                                                    message: `استغاثة من ${clientName}: ${cleanSummary.substring(0, 50)}...`,
                                                    requestId: createdDoc.id,
                                                    read: false,
                                                    pushed: true,
                                                    createdAt: serverTimestamp(),
                                                })
                                            );
                                        } else {
                                            notifPromises.push(
                                                addDoc(collection(db, 'notifications'), {
                                                    type: 'new_consultation',
                                                    targetUserId: uDoc.id,
                                                    senderId: userId,
                                                    location: resolvedCoords,
                                                    title: t('⚖️ طلب استشارة جديد'),
                                                    message: `${t('استشارة')} ${cleanSubject} ${t('من')} ${clientArea}`,
                                                    requestId: createdDoc.id,
                                                    read: false,
                                                    pushed: true,
                                                    createdAt: serverTimestamp(),
                                                })
                                            );
                                        }
                                    }
                                }
                            });

                            if (notifPromises.length > 0) {
                                await Promise.all(notifPromises);
                            }
                        } catch (notifErr) {
                            console.warn('Notification dispatch skipped:', notifErr);
                        }
                    }

                    const successMsg =
                        pendingDraft.type === 'emergency'
                            ? resolvedLang === 'en'
                                ? 'Your emergency lawyer request has been published immediately so nearby lawyers can respond.'
                                : 'تم نشر طلب محامي الطوارئ بنجاح ليصل فوراً للمحامين القريبين والمتاحين.'
                            : resolvedLang === 'en'
                                ? 'Your consultation request has been published successfully. You will receive offers from suitable/nearby lawyers.'
                                : 'تم نشر طلب الاستشارة بنجاح، وستصلك عروض المحامين المناسبين والقريبين منك.';

                    setPendingDraft(null);
                    setMessages(prev => [
                        ...prev,
                        { role: 'model', content: successMsg, timestamp: new Date(), lang: resolvedLang }
                    ]);
                    await persistConversationAndInsights(userId, activeName, effectiveRole, userMsg, successMsg);
                    return;
                } catch (pubErr) {
                    console.error('Direct publish error:', pubErr);
                    const retryMsg =
                        resolvedLang === 'en'
                            ? 'Could not publish the request right now. Please try again or use the request form.'
                            : 'تعذر نشر الطلب حالياً، يمكنك المحاولة مرة أخرى أو إرساله من نموذج الطلب.';
                    setMessages(prev => [
                        ...prev,
                        { role: 'model', content: retryMsg, timestamp: new Date(), lang: resolvedLang }
                    ]);
                    return;
                }
            }

            const historyForModel = messages
                .slice(1)
                .filter(m => m.content && m.content.trim().length > 0)
                .slice(-10)
                .map(m => ({ role: m.role, content: m.content }));

            const rawResponse = await sendAssistantMessageAction({
                prompt: userMsg,
                userId,
                userName: activeName,
                userType: effectiveRole,
                history: historyForModel,
                language: resolvedLang,
            });

            const replyText = cleanDisplayText(
                typeof rawResponse === 'string' && rawResponse.trim().length > 0
                    ? rawResponse.trim()
                    : t('تم استلام طلبك، كيف يمكنني متابعته معك؟')
            );

            const looksLikePreparedDraft =
                effectiveRole === 'client' &&
                (replyText.includes('الموضوع:') ||
                    replyText.includes('التفاصيل:') ||
                    replyText.includes('أنشر طلبك') ||
                    replyText.includes('انشر طلبك') ||
                    replyText.includes('تضيف حاجة') ||
                    replyText.toLowerCase().includes('subject:') ||
                    replyText.toLowerCase().includes('publish your request') ||
                    replyText.toLowerCase().includes('add anything else'));

            const confirmPromptText = looksLikePreparedDraft
                ? resolvedLang === 'en'
                    ? 'Press yes to confirm publishing your request to nearby lawyers'
                    : 'اضغط نعم للتأكيد علي نشر طلبك للمحامين القريبين منك'
                : undefined;

            const cleanedBody = looksLikePreparedDraft
                ? replyText
                    .replace(/حابب تضيف حاجة تانية ولا تمام أنشر طلبك كده\??/g, '')
                    .replace(/Would you like to add anything else, or should I publish your request as is\??/gi, '')
                    .trim()
                : replyText;

            if (looksLikePreparedDraft) {
                const extracted = extractCleanDraftWording(userMsg, cleanedBody);
                setPendingDraft({
                    type: detectDraftRequestType(userMsg, extracted.subject),
                    subject: extracted.subject,
                    summary: extracted.details,
                });
            }

            const actions = extractQuickActions(cleanedBody, effectiveRole, t, looksLikePreparedDraft);

            setMessages(prev => [
                ...prev,
                {
                    role: 'model',
                    content: cleanedBody,
                    confirmPrompt: confirmPromptText,
                    timestamp: new Date(),
                    actions,
                    lang: resolvedLang,
                }
            ]);

            await persistConversationAndInsights(userId, activeName, effectiveRole, userMsg, cleanedBody);
            scheduleFarewellClose(userMsg);
        } catch (error) {
            console.error("Chat Error:", error);
            setMessages(prev => [
                ...prev,
                {
                    role: 'model',
                    content: t('عذراً، واجهت مشكلة في الاتصال بالمساعد'),
                    timestamp: new Date(),
                    lang: resolvedLang
                }
            ]);
        } finally {
            setIsLoading(false);
        }
    };

    const handleSend = async () => {
        if (!input.trim() || isLoading) return;
        const textToSend = input.trim();
        setInput('');
        await sendMessageText(textToSend);
    };

    const handleActionClick = async (action: QuickAction) => {
        clearFarewellTimer();
        if (action.href) {
            if (onClose) onClose();
            router.push(action.href);
            return;
        }
        if (action.promptText) {
            await sendMessageText(action.promptText);
        }
    };

    return (
        <div className="flex flex-col w-full h-[85vh] sm:h-full max-h-[750px] bg-white overflow-hidden rounded-2xl shadow-2xl border border-slate-100" dir="rtl">
            {/* الهيدر العلوي */}
            <div className="py-3 px-4 bg-white text-slate-900 flex items-center justify-between border-b-[2px] border-blue-400 shrink-0 shadow-sm">
                <div className="w-8"></div>

                <div className="flex items-center gap-2.5">
                    <h3 className="font-extrabold text-sm sm:text-base tracking-wide text-blue-700">{t('أمين سر المحامي')}</h3>
                    <Avatar className="w-8 h-8 sm:w-9 sm:h-9 border border-blue-300 shadow-sm">
                        <AvatarImage src={BOT_AVATAR_URL} alt={t('AI Assistant')} />
                        <AvatarFallback className="bg-blue-50 text-blue-700 text-xs">{t('AI')}</AvatarFallback>
                    </Avatar>
                </div>

                {onClose ? (
                    <button
                        onClick={triggerModalClose}
                        className="text-slate-500 hover:text-red-600 hover:bg-slate-100 p-1.5 rounded-lg transition-colors flex items-center justify-center w-8 h-8"
                        aria-label={t('إغلاق')}
                    >
                        <X className="w-5 h-5 stroke-[2.5]" />
                    </button>
                ) : <div className="w-8"></div>}
            </div>

            {/* محتوى المحادثة */}
            <ScrollArea className="flex-1 p-4 bg-[#f8f9fa]" ref={scrollRef}>
                <div className="space-y-4 flex flex-col items-end w-full">
                    {messages.map((msg, i) => (
                        <div key={i} className={cn("flex items-start gap-3 w-full", msg.role === 'user' ? "flex-row" : "flex-row-reverse justify-end")}>
                            <div className="max-w-[85%] sm:max-w-[80%] flex flex-col gap-2">
                                <div
                                    dir={msg.lang === 'en' ? 'ltr' : 'rtl'}
                                    className={cn(
                                        "p-4 rounded-2xl text-sm sm:text-base leading-relaxed shadow-sm whitespace-pre-line",
                                        msg.lang === 'en' ? "text-left" : "text-right",
                                        msg.role === 'user'
                                            ? "bg-blue-600 text-white rounded-tl-none ml-auto"
                                            : "bg-white border border-slate-200 text-slate-800 rounded-tr-none"
                                    )}
                                >
                                    <div>{msg.content}</div>
                                    {msg.role === 'model' && msg.confirmPrompt && (
                                        <p className="mt-3 pt-2 border-t border-blue-100 text-blue-700 font-extrabold text-sm sm:text-base">
                                            {msg.confirmPrompt}
                                        </p>
                                    )}
                                </div>
                                {msg.role === 'model' && msg.actions && msg.actions.length > 0 && (
                                    <div className="flex flex-wrap gap-2 justify-start">
                                        {msg.actions.map((act, idx) => (
                                            <button
                                                key={idx}
                                                type="button"
                                                onClick={() => handleActionClick(act)}
                                                className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold transition-colors"
                                            >
                                                {act.label}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* الأفاتار: صورة الـ photoURL أو الحرف الأول تلقائياً */}
                            <Avatar className="w-8 h-8 sm:w-9 sm:h-9 shrink-0 border border-slate-200">
                                {msg.role === 'model' ? (
                                    <>
                                        <AvatarImage src={BOT_AVATAR_URL} alt={t('AI')} />
                                        <AvatarFallback className="bg-slate-100 text-xs">{t('AI')}</AvatarFallback>
                                    </>
                                ) : (
                                    <>
                                        <AvatarImage src={activePhoto || ''} alt={activeName || t('User')} />
                                        <AvatarFallback className="bg-blue-100 text-blue-700 font-bold text-xs">
                                            {userFirstLetter}
                                        </AvatarFallback>
                                    </>
                                )}
                            </Avatar>
                        </div>
                    ))}
                    {isLoading && (
                        <div className="flex items-center gap-2 text-muted-foreground text-sm animate-pulse px-2 w-full justify-end">
                            <span>{t('جاري التفكير')}</span>
                            <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                        </div>
                    )}
                </div>
            </ScrollArea>

            {/* شريط الإدخال السفلي */}
            <div className="p-4 border-t bg-white shrink-0">
                <div
                    dir={language === 'en' ? 'ltr' : 'rtl'}
                    className="flex gap-2 bg-slate-100 p-2 rounded-xl items-center border border-blue-400 focus-within:border-blue-600 transition-all"
                >
                    <input
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                        className={cn(
                            "flex-1 bg-transparent outline-none px-3 text-sm sm:text-base py-2 text-slate-800 placeholder:text-slate-400",
                            language === 'en' ? "text-left" : "text-right"
                        )}
                        placeholder={t('اكتب هنا')}
                    />
                    <Button
                        onClick={handleSend}
                        disabled={isLoading}
                        size="sm"
                        className="bg-blue-600 hover:bg-blue-700 text-white h-10 w-10 p-0 rounded-xl shadow-sm transition-transform active:scale-95 shrink-0"
                    >
                        {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5 text-white" />}
                    </Button>
                </div>
            </div>
        </div>
    );
}