'use client';

import React, { useState, useRef, useEffect, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Loader2, Send, Sparkles, ShieldCheck, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { useToast } from '@/app/hooks/use-toast';
import { consultantAssistantFlow } from '@/ai/flows/consultant-assistant-flow';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';
import Markdown from 'react-markdown';
import { useUser, useFirestore } from '@/app/firebase/provider';
import { doc, getDoc } from 'firebase/firestore';
import { useLanguage } from '@/components/language-switcher';

type Message = {
    role: 'user' | 'assistant';
    content: string;
};

const SUPER_ADMIN_UID = 'XHRJQedcrcVNpSHGCwUWiCwlQdq2';
const AMEEN_AVATAR_SRC = '/ameen-secret-keeper.jpg';

function extractLastEntityHint(messages: Message[]): string {
    for (let i = messages.length - 1; i >= 0; i--) {
        const text = messages[i]?.content || '';
        const uidMatch = text.match(/\b[A-Za-z0-9]{20,36}\b/);
        const emailMatch = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
        if (uidMatch || emailMatch) {
            const parts: string[] = [];
            if (uidMatch) parts.push(`docId=${uidMatch[0]}`);
            if (emailMatch) parts.push(`email=${emailMatch[0]}`);
            return parts.join(', ');
        }
    }
    return '';
}

export default function AssistantPage() {
    const router = useRouter();
    const { user } = useUser();
    const firestore = useFirestore();
    const { toast } = useToast();
    const { t, language } = useLanguage();
    const [conversation, setConversation] = useState<Message[]>([]);
    const [input, setInput] = useState('');
    const [userPhotoUrl, setUserPhotoUrl] = useState<string>('');
    const [isPending, startTransition] = useTransition();
    const [isClosing, setIsClosing] = useState(false);
    const submitLockRef = useRef(false);
    const navLockRef = useRef(false);
    const chatContainerRef = useRef<HTMLDivElement>(null);

    const isSuperAdmin = user?.uid === SUPER_ADMIN_UID;
    const isRtl = language === 'ar';
    const cacheStorageKey = `lawyerlive_admin_chat_${user?.uid || 'guest'}`;

    useEffect(() => {
        if (user?.photoURL) {
            setUserPhotoUrl(user.photoURL);
        }
    }, [user?.photoURL]);

    useEffect(() => {
        let isMounted = true;
        const loadUserPhotoFromFirestore = async () => {
            if (!firestore || !user?.uid) return;
            try {
                const snap = await getDoc(doc(firestore, 'users', user.uid));
                if (isMounted && snap.exists()) {
                    const data = snap.data() as { photoURL?: string; avatarUrl?: string } | undefined;
                    const dbPhoto = data?.photoURL || data?.avatarUrl || '';
                    if (dbPhoto) {
                        setUserPhotoUrl(dbPhoto);
                    }
                }
            } catch {
                // تجاهل خطأ قراءة الصورة من المستند والاعتماد على المتاح
            }
        };
        loadUserPhotoFromFirestore();
        return () => {
            isMounted = false;
        };
    }, [firestore, user?.uid]);

    useEffect(() => {
        try {
            const cached = window.sessionStorage.getItem(cacheStorageKey);
            if (cached) {
                const parsed = JSON.parse(cached);
                if (Array.isArray(parsed)) {
                    setConversation(parsed);
                }
            }
        } catch {
            // تجاهل خطأ القراءة من الكاش
        }
    }, [cacheStorageKey]);

    useEffect(() => {
        try {
            window.sessionStorage.setItem(cacheStorageKey, JSON.stringify(conversation));
        } catch {
            // تجاهل خطأ الكتابة في الكاش
        }
        if (chatContainerRef.current) {
            chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
        }
    }, [conversation, cacheStorageKey]);

    const handleClearChat = () => {
        if (submitLockRef.current || isPending || isClosing) return;
        setConversation([]);
        setInput('');
        try {
            window.sessionStorage.removeItem(cacheStorageKey);
        } catch {
            // تجاهل
        }
        toast({
            title: t('تم مسح الشات'),
            description: t('تم تفريغ المحادثة والذاكرة المؤقتة للبدء من جديد.'),
        });
    };

    const handleClose = () => {
        if (navLockRef.current || isClosing) return;
        navLockRef.current = true;
        setIsClosing(true);
        router.back();
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (submitLockRef.current || isPending || isClosing) return;
        if (!input.trim() || !user?.uid) return;

        if (!isSuperAdmin) {
            toast({
                variant: 'destructive',
                title: t('غير مصرح'),
                description: t('هذه الواجهة مخصصة للسوبر أدمن فقط.'),
            });
            return;
        }

        submitLockRef.current = true;

        const userMessage: Message = { role: 'user', content: input };
        const updatedConversation = [...conversation, userMessage];
        const historyPayload = updatedConversation.slice(-14).map((m) => ({
            role: m.role === 'assistant' ? 'model' : 'user',
            content: m.content,
        }));

        const lastEntityHint = extractLastEntityHint(updatedConversation);

        setConversation(updatedConversation);
        const currentInput = input;
        setInput('');

        startTransition(async () => {
            try {
                const entityContext = lastEntityHint
                    ? `[LAST_FOCUSED_ENTITY_FROM_CACHE: ${lastEntityHint}] `
                    : '';

                const response = await consultantAssistantFlow({
                    prompt: `${entityContext}${currentInput}`,
                    userId: user.uid,
                    userName: user.displayName || 'Mostafa Nagi',
                    history: historyPayload,
                    language: language === 'en' ? 'en' : 'ar',
                });

                const assistantMessage: Message = { role: 'assistant', content: response };
                setConversation(prev => [...prev, assistantMessage]);

            } catch (error) {
                console.error("Consultant Assistant Error:", error);
                const errorMessage: Message = {
                    role: 'assistant',
                    content: t("عذراً يا سيادة المستشار، حدث خطأ فني أثناء استدعاء الصلاحيات الإدارية. يرجى مراجعة سجلات النظام.")
                };
                setConversation(prev => [...prev, errorMessage]);
                toast({
                    variant: 'destructive',
                    title: t('خطأ في المصادقة'),
                    description: t('لم يتمكن المساعد من التعرف على صلاحياتك الإدارية.'),
                });
            } finally {
                submitLockRef.current = false;
            }
        });
    };

    const activeUserAvatarSrc = userPhotoUrl || user?.photoURL || AMEEN_AVATAR_SRC;

    return (
        <div
            className="relative z-10 w-full flex flex-col pt-3 sm:pt-4 pb-3 px-1.5 sm:px-5 bg-[#f8fafc]"
            dir={isRtl ? 'rtl' : 'ltr'}
        >
            <Card className="w-full max-w-6xl mx-auto flex flex-col rounded-2xl sm:rounded-3xl border border-slate-200/80 shadow-lg overflow-hidden bg-white">

                <CardHeader className="bg-slate-900 text-white px-3.5 py-3 sm:px-6 sm:py-4 shrink-0">
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                            <div className="p-1.5 sm:p-2 bg-indigo-500 rounded-lg shadow-inner shrink-0">
                                <ShieldCheck className="w-4 h-4 sm:w-5 sm:h-5 text-white"/>
                            </div>
                            <div className="min-w-0">
                                <CardTitle className="font-black text-sm sm:text-lg tracking-tight leading-snug">
                                    {t('أمين سر')}
                                </CardTitle>
                            </div>
                        </div>

                        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                            <Button
                                type="button"
                                variant="destructive"
                                onClick={handleClearChat}
                                disabled={(conversation.length === 0 && !input) || isPending || isClosing}
                                className="h-8 sm:h-9 px-2 sm:px-3 rounded-xl text-[11px] sm:text-xs font-bold gap-1"
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>{t('مسح الشات')}</span>
                            </Button>

                            <Button
                                type="button"
                                variant="secondary"
                                onClick={handleClose}
                                disabled={isClosing}
                                className="h-8 sm:h-9 px-2.5 sm:px-3 rounded-xl text-[11px] sm:text-xs font-bold"
                            >
                                {t('إغلاق')}
                            </Button>
                        </div>

                        <div className="sr-only">{t('لوحة تحكم المستشار القانوني المعتمدة')}</div>
                    </div>
                </CardHeader>

                <CardContent ref={chatContainerRef} className="min-h-[68dvh] sm:min-h-[72dvh] max-h-[72dvh] sm:max-h-[76dvh] space-y-4 overflow-y-auto p-3 sm:p-5 bg-[#f8fafc]">
                    {conversation.length === 0 ? (
                        <div className="h-full min-h-[380px] flex flex-col items-center justify-center text-slate-400 space-y-3 sm:space-y-4 px-2">
                            <div className="relative">
                                <Avatar className="w-24 h-24 sm:w-28 sm:h-28 border-4 border-indigo-100 shadow-md">
                                    <AvatarImage src={AMEEN_AVATAR_SRC} alt={t('أمين سر المحامي')} className="object-cover object-top" />
                                    <AvatarFallback className="bg-slate-100 text-indigo-600 font-bold text-base">AI</AvatarFallback>
                                </Avatar>
                                <Sparkles className="absolute -top-1 -right-1 text-indigo-500 w-5 h-5 sm:w-6 sm:h-6 animate-pulse" />
                            </div>
                            <div className="text-center">
                                <p className="font-semibold text-base sm:text-lg text-slate-400/90 italic">
                                    {t('بانتظار أوامرك يا مستشار')}
                                </p>
                            </div>
                        </div>
                    ) : (
                        conversation.map((msg, index) => (
                            <div
                                key={index}
                                className={cn(
                                    "flex flex-row items-start gap-2.5 sm:gap-3.5",
                                    msg.role === 'user' ? 'justify-end' : 'justify-start'
                                )}
                            >
                                {msg.role === 'assistant' && (
                                    <Avatar className="w-12 h-12 sm:w-16 sm:h-16 border-2 border-indigo-200 ring-2 ring-white shadow-sm shrink-0">
                                        <AvatarImage
                                            src={AMEEN_AVATAR_SRC}
                                            alt={t('أمين سر المحامي')}
                                            className="object-cover object-top"
                                        />
                                        <AvatarFallback className="bg-slate-100 text-indigo-600 font-bold text-sm">AI</AvatarFallback>
                                    </Avatar>
                                )}
                                <div className={cn(
                                    "max-w-[78%] sm:max-w-[76%] rounded-2xl px-3.5 py-2.5 sm:px-5 sm:py-3.5 text-xs sm:text-sm shadow-sm transition-all",
                                    msg.role === 'user'
                                        ? 'bg-indigo-600 text-white font-bold rounded-tr-none'
                                        : 'bg-white text-slate-800 border border-slate-100 rounded-tl-none font-medium'
                                )}>
                                    <Markdown
                                        className="prose prose-sm max-w-none prose-slate leading-relaxed"
                                        components={{
                                            strong: ({ children }) => (
                                                <strong className="font-extrabold text-blue-600">
                                                    {children}
                                                </strong>
                                            ),
                                        }}
                                    >
                                        {msg.content}
                                    </Markdown>
                                </div>
                                {msg.role === 'user' && (
                                    <Avatar className="w-12 h-12 sm:w-16 sm:h-16 border-2 border-slate-800 ring-2 ring-white shadow-sm shrink-0">
                                        <AvatarImage
                                            src={activeUserAvatarSrc}
                                            alt={user?.displayName || t('المستشار')}
                                            className="object-cover object-top"
                                        />
                                        <AvatarFallback className="bg-slate-900 text-white font-bold text-sm">ME</AvatarFallback>
                                    </Avatar>
                                )}
                            </div>
                        ))
                    )}
                    {isPending && (
                        <div className="flex flex-row items-start gap-2.5 sm:gap-3 justify-start animate-in fade-in slide-in-from-bottom-2">
                            <Avatar className="w-12 h-12 sm:w-16 sm:h-16 border-2 border-indigo-200 shrink-0">
                                <AvatarImage src={AMEEN_AVATAR_SRC} alt={t('أمين سر المحامي')} className="object-cover object-top" />
                                <AvatarFallback className="bg-indigo-50 text-indigo-600 font-bold text-sm">AI</AvatarFallback>
                            </Avatar>
                            <div className="bg-indigo-50 rounded-2xl px-4 py-3 sm:px-5 sm:py-3.5 shadow-sm border border-indigo-100 flex items-center gap-2">
                                <Loader2 className="h-5 w-5 animate-spin text-indigo-600"/>
                                <span className="text-xs text-indigo-700 font-semibold">{t('جاري التفكير')}</span>
                            </div>
                        </div>
                    )}
                </CardContent>

                <div className="p-2.5 sm:p-4 bg-white border-t border-slate-100 shrink-0">
                    <form onSubmit={handleSubmit} className="flex items-center gap-2 sm:gap-3 max-w-5xl mx-auto">
                        <Input
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            placeholder={t('اكتب هنا')}
                            className="flex-1 h-11 sm:h-12 rounded-xl border-slate-200 focus:ring-2 focus:ring-indigo-500 text-xs sm:text-sm font-bold placeholder:font-medium transition-all"
                            disabled={isPending || isClosing || !user?.uid}
                        />
                        <Button
                            type="submit"
                            disabled={!input.trim() || isPending || isClosing || !user?.uid}
                            aria-label={t('إرسال')}
                            className="w-11 h-11 sm:w-12 sm:h-12 p-0 rounded-xl bg-slate-900 hover:bg-black text-white font-bold transition-all active:scale-95 flex items-center justify-center shrink-0"
                        >
                            {isPending ? <Loader2 className="h-4 w-4 sm:h-5 sm:w-5 animate-spin" /> : <Send className="h-4 w-4 sm:h-5 sm:w-5" />}
                        </Button>
                    </form>
                    <p className="text-[10px] text-center text-slate-400 mt-2 sm:mt-2.5 font-semibold tracking-wider uppercase">
                        {t('Secure super Admin Tunnel')}
                    </p>
                </div>
            </Card>
        </div>
    );
}