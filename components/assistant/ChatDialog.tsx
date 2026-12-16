'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { Send, Loader2, X, Trash2, ShieldCheck } from 'lucide-react';
import Markdown from 'react-markdown';
import { Button } from '../ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '../ui/avatar';
import { cn } from '@/lib/utils';
import { doc, getDoc, getDocs, setDoc, addDoc, collection, serverTimestamp, arrayUnion } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import {
    sendAssistantMessageAction,
    publishClientRequestAction,
    publishColleagueRequestAction,
} from '@/app/actions/assistant-action';
import { useLanguage } from '@/components/language-switcher';

const BOT_AVATAR_URL = "/ameen-secret-keeper.jpg";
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

    if (/[؟?]|فكرني|ذكرني|نبهني|ضيف|أضف|اضف|هات|اعرض|عندي|كام|امتى|إمتى|ليه|طلب|استشارة|طوارئ|جلسة|أجندة|اجندة|زميل/.test(clean)) {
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
    isSuperAdminRole: boolean,
    translate: (key: string) => string,
    hasClientDraft?: boolean,
    hasColleagueDraft?: boolean
): QuickAction[] {
    const actions: QuickAction[] = [];
    const lower = text.toLowerCase();

    if (roleType === 'client' && !isSuperAdminRole) {
        if (hasClientDraft) {
            actions.push({ label: translate('نعم ، انشر طلبي'), promptText: translate('نعم') });
        }
        if (text.includes('استشارة') || text.includes('عرض') || text.includes('دفع') || lower.includes('consultation')) {
            actions.push({ label: translate('طلب استشارة'), href: '/client/new-consultation' });
        }
        if (text.includes('طوارئ') || text.includes('طارئ') || lower.includes('emergency')) {
            actions.push({ label: translate('طلب محامي طوارئ'), href: '/client/emergency-lawyer' });
        }
    } else if (roleType === 'lawyer') {
        if (hasColleagueDraft) {
            actions.push({ label: translate('نعم ، انشر طلب الزميل'), promptText: translate('نعم') });
        }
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

export default function ChatDialog({
    userType = 'guest',
    userName: initialUserName,
    userId,
    userPhoto: initialUserPhoto,
    onClose,
}: ChatDialogProps) {
    const { t, language } = useLanguage();

    const isSuperAdmin = userId === SUPER_ADMIN_ID;
    const effectiveRole: 'guest' | 'lawyer' | 'consultant' | 'admin' | 'client' = isSuperAdmin
        ? 'consultant'
        : userType === 'consultant'
            ? 'lawyer'
            : userType;
    const isGuestSession = effectiveRole === 'guest' && !userId;
    const cacheStorageKey = isGuestSession
        ? GUEST_STORAGE_KEY
        : `lawyerlive_chat_cache_${effectiveRole}_${userId || 'anon'}`;

    const [messages, setMessages] = useState<Message[]>([]);
    const [input, setInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [isClosing, setIsClosing] = useState(false);
    const [activeLang, setActiveLang] = useState<DetectedLang>('ar');
    const [pendingDraft, setPendingDraft] = useState<{
        type: 'consultation' | 'emergency';
        subject: string;
        summary: string;
    } | null>(null);
    const [pendingColleagueDraft, setPendingColleagueDraft] = useState<{
        serviceType: 'session' | 'other';
        title: string;
        description: string;
    } | null>(null);

    const [fetchedPhoto, setFetchedPhoto] = useState<string | undefined>(initialUserPhoto);
    const [fetchedName, setFetchedName] = useState<string | undefined>(initialUserName);

    const dialogRootRef = useRef<HTMLDivElement>(null);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const farewellTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const isSendingRef = useRef(false);
    const isClosingRef = useRef(false);
    const initializedCacheKeyRef = useRef<string | null>(null);

    const clearFarewellTimer = useCallback(() => {
        if (farewellTimerRef.current) {
            clearTimeout(farewellTimerRef.current);
            farewellTimerRef.current = null;
        }
    }, []);

    const handleCloseClick = useCallback(() => {
        if (isClosingRef.current) return;
        isClosingRef.current = true;
        setIsClosing(true);
        isSendingRef.current = false;
        setIsLoading(false);
        clearFarewellTimer();
        onClose?.();
    }, [clearFarewellTimer, onClose]);

    const scheduleFarewellClose = useCallback((userText: string) => {
        clearFarewellTimer();
        if (!isFarewellMessage(userText)) return;

        farewellTimerRef.current = setTimeout(() => {
            handleCloseClick();
        }, FAREWELL_CLOSE_DELAY_MS);
    }, [clearFarewellTimer, handleCloseClick]);

    useEffect(() => {
        if (typeof document === 'undefined') return;
        const container = dialogRootRef.current?.closest('[role="dialog"]') || document.body;
        const strayCloses = container.querySelectorAll(
            '[data-radix-dialog-close]:not([data-chat-close="true"]), button.dialog-close:not([data-chat-close="true"]), [aria-label="Close"]:not([data-chat-close="true"])'
        );
        strayCloses.forEach((el) => {
            if (el instanceof HTMLElement) {
                el.style.display = 'none';
            }
        });
    }, []);

    useEffect(() => {
        return () => {
            clearFarewellTimer();
        };
    }, [clearFarewellTimer]);

    useEffect(() => {
        if (!userId) return;
        let isActive = true;

        (async () => {
            try {
                const userDocRef = doc(db, 'users', userId);
                const userSnap = await getDoc(userDocRef);
                if (!isActive || !userSnap.exists()) return;
                const data = userSnap.data();
                if (data.photoURL) {
                    setFetchedPhoto(data.photoURL);
                }
                if (data.name || data.fullName || data.displayName) {
                    setFetchedName(data.name || data.fullName || data.displayName);
                }
            } catch (error) {
                console.error("Error fetching user photo/name:", error);
            }
        })();

        return () => {
            isActive = false;
        };
    }, [userId]);

    const activePhoto = fetchedPhoto || initialUserPhoto;
    const activeName = fetchedName || initialUserName;
    const userFirstLetter = activeName ? activeName.trim().charAt(0) : t('U');

    useEffect(() => {
        if (initializedCacheKeyRef.current === cacheStorageKey) return;
        initializedCacheKeyRef.current = cacheStorageKey;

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
                        if (parsed.pendingColleagueDraft) setPendingColleagueDraft(parsed.pendingColleagueDraft);
                        return;
                    }
                }
            } catch (err) {
                console.warn("Chat cache restore skipped:", err);
            }
        }

        const welcome = isSuperAdmin
            ? `${t('أهلاً بك يا سيادة المستشار')} ${activeName || ''}، ${t('كيف يمكنني مساعدتك ؟')}`
            : effectiveRole === 'lawyer'
                ? `${t('أهلاً بك يا')} ${activeName || ''}، ${t('أساعدك ازاي ؟.')}`
                : t('أهلاً بك في منصة محامي لايڤ AI، كيف يمكنني مساعدتك ؟');
        setMessages([{ role: 'model', content: welcome, timestamp: new Date(), lang: 'ar' }]);
    }, [cacheStorageKey, isSuperAdmin, effectiveRole, activeName, t]);

    useEffect(() => {
        if (messages.length > 0 && typeof window !== 'undefined') {
            try {
                window.sessionStorage.setItem(
                    cacheStorageKey,
                    JSON.stringify({
                        activeLang,
                        pendingDraft,
                        pendingColleagueDraft,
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
        }

        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, [messages, activeLang, pendingDraft, pendingColleagueDraft, cacheStorageKey]);

    const handleClearChat = useCallback(() => {
        if (isSendingRef.current || isLoading || isClosingRef.current) return;
        clearFarewellTimer();
        setPendingDraft(null);
        setPendingColleagueDraft(null);
        setInput('');

        if (typeof window !== 'undefined') {
            try {
                window.sessionStorage.removeItem(cacheStorageKey);
            } catch {
                // تجاهل
            }
        }

        const welcome = isSuperAdmin
            ? `${t('أهلاً بك يا سيادة المستشار')} ${activeName || ''}، ${t('كيف يمكنني مساعدتك ؟')}`
            : effectiveRole === 'lawyer'
                ? `${t('أهلاً بك يا')} ${activeName || ''}، ${t('أساعدك ازاي ؟.')}`
                : t('أهلاً بك في منصة محامي لايڤ AI، كيف يمكنني مساعدتك ؟');
        setMessages([{ role: 'model', content: welcome, timestamp: new Date(), lang: 'ar' }]);
    }, [isLoading, clearFarewellTimer, cacheStorageKey, isSuperAdmin, effectiveRole, activeName, t]);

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
        if (!userMsg || isSendingRef.current || isLoading || isClosingRef.current) return;

        isSendingRef.current = true;
        clearFarewellTimer();

        const detected = detectLanguage(userMsg);
        const resolvedLang: DetectedLang = detected === 'other' ? activeLang : detected;
        setActiveLang(resolvedLang);

        setMessages(prev => [...prev, { role: 'user', content: userMsg, timestamp: new Date(), lang: resolvedLang }]);
        setIsLoading(true);

        try {
            if (effectiveRole === 'lawyer' && pendingColleagueDraft && isPublishConfirmation(userMsg)) {
                const pubRes = await publishColleagueRequestAction({
                    userId,
                    userName: activeName,
                    userType: effectiveRole,
                    serviceType: pendingColleagueDraft.serviceType,
                    title: pendingColleagueDraft.title,
                    description: pendingColleagueDraft.description,
                    language: resolvedLang,
                });

                setPendingColleagueDraft(null);
                setMessages(prev => [
                    ...prev,
                    { role: 'model', content: pubRes.message, timestamp: new Date(), lang: resolvedLang }
                ]);
                await persistConversationAndInsights(userId, activeName, effectiveRole, userMsg, pubRes.message);
                return;
            }

            if (effectiveRole === 'client' && !isSuperAdmin && pendingDraft && isPublishConfirmation(userMsg)) {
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

            const canPublishClientDraft = effectiveRole === 'client' && !isSuperAdmin;
            const looksLikePreparedDraft =
                canPublishClientDraft &&
                (replyText.includes('الموضوع:') ||
                    replyText.includes('التفاصيل:') ||
                    replyText.includes('أنشر طلبك') ||
                    replyText.includes('انشر طلبك') ||
                    replyText.includes('تضيف حاجة') ||
                    replyText.toLowerCase().includes('subject:') ||
                    replyText.toLowerCase().includes('publish your request') ||
                    replyText.toLowerCase().includes('add anything else'));

            const isColleagueDraftPrompt =
                effectiveRole === 'lawyer' &&
                !isSuperAdmin &&
                /(?:اطلب\s*خدمة|طلب\s*خدمة|خدمة\s*من\s*زميل|حضور\s*جلسة|مأمورية)/i.test(userMsg);

            const confirmPromptText = looksLikePreparedDraft
                ? resolvedLang === 'en'
                    ? 'Press yes to confirm publishing your request to nearby lawyers'
                    : 'اضغط نعم للتأكيد علي نشر طلبك للمحامين القريبين منك'
                : isColleagueDraftPrompt
                    ? resolvedLang === 'en'
                        ? 'Press yes to confirm publishing this colleague service request'
                        : 'اضغط نعم لتأكيد نشر طلب الخدمة للزملاء المحامين'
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
            } else if (isColleagueDraftPrompt) {
                const isSession = /جلسة|محكمة|رول|session|court/i.test(userMsg);
                setPendingColleagueDraft({
                    serviceType: isSession ? 'session' : 'other',
                    title: isSession ? 'حضور جلسة' : 'خدمة من زميل',
                    description: userMsg,
                });
            }

            const actions = extractQuickActions(
                cleanedBody,
                effectiveRole,
                isSuperAdmin,
                t,
                looksLikePreparedDraft,
                isColleagueDraftPrompt
            );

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
            isSendingRef.current = false;
        }
    };

    const handleSend = async () => {
        if (!input.trim() || isSendingRef.current || isLoading || isClosingRef.current) return;
        const textToSend = input.trim();
        setInput('');
        await sendMessageText(textToSend);
    };

    const handleActionClick = async (action: QuickAction) => {
        if (isSendingRef.current || isLoading || isClosingRef.current) return;
        clearFarewellTimer();
        if (action.href) {
            onClose?.();
            window.location.href = action.href;
            return;
        }
        if (action.promptText) {
            await sendMessageText(action.promptText);
        }
    };

    const isRtl = language === 'ar';

    return (
        <div
            ref={dialogRootRef}
            className="flex flex-col w-full h-[100dvh] sm:h-full max-h-none sm:max-h-[750px] bg-white overflow-hidden rounded-none sm:rounded-3xl shadow-2xl border-0 sm:border sm:border-slate-200/80"
            dir={isRtl ? 'rtl' : 'ltr'}
        >
            <div className="py-3 px-3 sm:px-5 bg-slate-900 text-white flex items-center justify-between gap-2 shrink-0 shadow-sm">
                <div className="flex items-center gap-2 min-w-0">
                    <div className="p-1.5 bg-indigo-500 rounded-lg shadow-inner shrink-0">
                        <ShieldCheck className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
                    </div>
                    <Avatar className="w-9 h-9 sm:w-10 sm:h-10 border-2 border-indigo-300/80 ring-2 ring-indigo-500/30 shadow-sm shrink-0 bg-white">
                        <AvatarImage src={BOT_AVATAR_URL} alt={t('AI Assistant')} className="object-cover object-top" />
                        <AvatarFallback className="bg-white text-slate-900 text-xs font-bold">{t('AI')}</AvatarFallback>
                    </Avatar>
                    <h3 className="font-black text-xs sm:text-base tracking-tight truncate text-white">
                        {t('أمين سر المحامي')}
                    </h3>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                        type="button"
                        variant="destructive"
                        onClick={handleClearChat}
                        disabled={(messages.length <= 1 && !input) || isLoading || isClosing}
                        className="h-8 px-2.5 rounded-xl text-[11px] sm:text-xs font-bold gap-1"
                    >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{t('مسح الشات')}</span>
                    </Button>

                    <button
                        type="button"
                        data-chat-close="true"
                        onClick={handleCloseClick}
                        disabled={isClosing}
                        aria-label={t('إغلاق')}
                        className="w-8 h-8 rounded-xl bg-transparent border border-white/70 hover:bg-white/15 text-white disabled:opacity-50 inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                    >
                        <X className="w-4 h-4 stroke-[2.75] text-white" />
                    </button>
                </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 bg-[#f8fafc] space-y-4">
                {messages.map((msg, i) => (
                    <div
                        key={i}
                        className={cn(
                            "flex flex-row items-start gap-2.5 sm:gap-3.5",
                            msg.role === 'user' ? "justify-end" : "justify-start"
                        )}
                    >
                        {msg.role === 'model' && (
                            <Avatar className="w-10 h-10 sm:w-12 sm:h-12 border-2 border-indigo-200 ring-2 ring-white shadow-sm shrink-0 bg-white">
                                <AvatarImage src={BOT_AVATAR_URL} alt={t('AI')} className="object-cover object-top" />
                                <AvatarFallback className="bg-white text-slate-900 text-xs font-bold">{t('AI')}</AvatarFallback>
                            </Avatar>
                        )}

                        <div className="max-w-[82%] sm:max-w-[76%] flex flex-col gap-2">
                            <div
                                dir={msg.lang === 'en' ? 'ltr' : 'rtl'}
                                className={cn(
                                    "px-3.5 py-2.5 sm:px-5 sm:py-3.5 rounded-2xl text-xs sm:text-sm leading-relaxed shadow-sm transition-all",
                                    msg.lang === 'en' ? "text-left" : "text-right",
                                    msg.role === 'user'
                                        ? "bg-indigo-600 text-white font-bold rounded-tr-none"
                                        : "bg-white text-slate-800 border border-slate-100 rounded-tl-none font-medium"
                                )}
                            >
                                <Markdown
                                    className="prose prose-sm max-w-none prose-slate leading-relaxed"
                                    components={{
                                        strong: ({ children }) => (
                                            <strong
                                                className={cn(
                                                    "font-extrabold",
                                                    msg.role === 'user' ? "text-white" : "text-blue-600"
                                                )}
                                            >
                                                {children}
                                            </strong>
                                        ),
                                    }}
                                >
                                    {msg.content}
                                </Markdown>

                                {msg.role === 'model' && msg.confirmPrompt && (
                                    <p className="mt-3 pt-2 border-t border-blue-100 text-blue-700 font-extrabold text-xs sm:text-sm">
                                        {msg.confirmPrompt}
                                    </p>
                                )}
                            </div>

                            {msg.role === 'model' && msg.actions && msg.actions.length > 0 && (
                                <div className="flex flex-wrap gap-2">
                                    {msg.actions.map((act, idx) => (
                                        <button
                                            key={idx}
                                            type="button"
                                            disabled={isLoading || isClosing}
                                            onClick={() => handleActionClick(act)}
                                            className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 disabled:opacity-50 text-blue-700 border border-blue-200 text-xs font-bold transition-colors"
                                        >
                                            {act.label}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        {msg.role === 'user' && (
                            <Avatar className="w-10 h-10 sm:w-12 sm:h-12 border-2 border-slate-800 ring-2 ring-white shadow-sm shrink-0">
                                <AvatarImage src={activePhoto || ''} alt={activeName || t('User')} className="object-cover object-top" />
                                <AvatarFallback className="bg-slate-900 text-white font-bold text-xs">
                                    {userFirstLetter}
                                </AvatarFallback>
                            </Avatar>
                        )}
                    </div>
                ))}

                {isLoading && (
                    <div className="flex flex-row items-start gap-2.5 sm:gap-3 justify-start animate-in fade-in slide-in-from-bottom-2">
                        <Avatar className="w-10 h-10 sm:w-12 sm:h-12 border-2 border-indigo-200 shrink-0 bg-white">
                            <AvatarImage src={BOT_AVATAR_URL} alt={t('AI')} className="object-cover object-top" />
                            <AvatarFallback className="bg-white text-slate-900 text-xs font-bold">{t('AI')}</AvatarFallback>
                        </Avatar>
                        <div className="bg-indigo-50 rounded-2xl px-4 py-3 sm:px-5 sm:py-3.5 shadow-sm border border-indigo-100 flex items-center gap-2">
                            <Loader2 className="h-4 w-4 sm:h-5 sm:w-5 animate-spin text-indigo-600" />
                            <span className="text-xs text-indigo-700 font-semibold">{t('جاري التفكير')}</span>
                        </div>
                    </div>
                )}

                <div ref={messagesEndRef} />
            </div>

            <div className="p-2.5 sm:p-4 bg-white border-t border-slate-100 shrink-0">
                <div
                    dir={language === 'en' ? 'ltr' : 'rtl'}
                    className="flex items-center gap-2 sm:gap-3 max-w-5xl mx-auto"
                >
                    <input
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                void handleSend();
                            }
                        }}
                        disabled={isLoading || isClosing}
                        className={cn(
                            "flex-1 h-11 sm:h-12 rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500 outline-none px-3.5 text-xs sm:text-sm font-bold text-slate-800 placeholder:text-slate-400 placeholder:font-medium transition-all disabled:opacity-60",
                            language === 'en' ? "text-left" : "text-right"
                        )}
                        placeholder={t('اكتب هنا')}
                    />
                    <Button
                        type="button"
                        onClick={() => void handleSend()}
                        disabled={!input.trim() || isLoading || isClosing}
                        aria-label={t('إرسال')}
                        className="w-11 h-11 sm:w-12 sm:h-12 p-0 rounded-xl bg-slate-900 hover:bg-black text-white font-bold transition-all active:scale-95 flex items-center justify-center shrink-0"
                    >
                        {isLoading ? <Loader2 className="h-4 w-4 sm:h-5 sm:w-5 animate-spin" /> : <Send className="h-4 w-4 sm:h-5 sm:w-5" />}
                    </Button>
                </div>
            </div>
        </div>
    );
}