'use client';

import React, { useState, useRef, useEffect, useTransition } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Loader2, Bot, User, Send, Sparkles, ShieldCheck } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { useToast } from '@/app/hooks/use-toast';
import { consultantAssistantFlow } from '@/ai/flows/consultant-assistant-flow';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';
import Markdown from 'react-markdown';
import { useUser } from '@/app/firebase/provider';

type Message = {
    role: 'user' | 'assistant';
    content: string;
};

export default function AssistantPage() {
    const { user } = useUser();
    const { toast } = useToast();
    const [conversation, setConversation] = useState<Message[]>([]);
    const [input, setInput] = useState('');
    const [isPending, startTransition] = useTransition();
    const chatContainerRef = useRef<HTMLDivElement>(null);
    
    // التمرير التلقائي لأسفل الشات عند ظهور رسائل جديدة
    useEffect(() => {
        if (chatContainerRef.current) {
            chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
        }
    }, [conversation]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!input.trim() || isPending) return;

        // عرض رسالة المستخدم في الواجهة
        const userMessage: Message = { role: 'user', content: input };
        setConversation(prev => [...prev, userMessage]);
        const currentInput = input;
        setInput('');

        startTransition(async () => {
            try {
                /**
                 * حل مشكلة عدم التفرقة بين الأدوار:
                 * نقوم بإضافة وسم [ADMIN_CONTEXT] بشكل مخفي داخل الطلب ليعرف المساعد 
                 * أن هذه الرسالة قادمة من "لوحة تحكم المستشار" وليست من حساب محامي عادي.
                 */
                const response = await consultantAssistantFlow({ 
                    prompt: `[نظام الإدارة العليا - هويتي: مستشار قانوني]: ${currentInput}`, 
                    userId: user?.uid || 'anonymous_admin' 
                });

                const assistantMessage: Message = { role: 'assistant', content: response };
                setConversation(prev => [...prev, assistantMessage]);

            } catch (error) {
                console.error("Consultant Assistant Error:", error);
                const errorMessage: Message = { 
                    role: 'assistant', 
                    content: "عذراً يا سيادة المستشار، حدث خطأ فني أثناء استدعاء الصلاحيات الإدارية. يرجى مراجعة سجلات النظام." 
                };
                setConversation(prev => [...prev, errorMessage]);
                toast({
                    variant: 'destructive',
                    title: 'خطأ في المصادقة',
                    description: 'لم يتمكن المساعد من التعرف على صلاحياتك الإدارية.',
                });
            }
        });
    };

    return (
        <div className="container mx-auto p-4 pt-20 h-screen flex flex-col" dir="rtl">
            <Card className="max-w-4xl w-full mx-auto flex-1 flex flex-col rounded-[2.5rem] border-none shadow-2xl overflow-hidden bg-white">
                
                {/* هيدر الإدارة العليا - يعالج تحذيرات الكونسول */}
                <CardHeader className="bg-slate-900 text-white p-6">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                            <div className="p-2 bg-indigo-500 rounded-lg shadow-inner">
                                <ShieldCheck className="w-6 h-6 text-white"/>
                            </div>
                            <div>
                                <CardTitle className="font-black text-xl tracking-tight">مساعد Gemini 2 (وضع الإدارة)</CardTitle>
                                <CardDescription className="text-slate-400 font-medium">مرحباً سيادة المستشار. الصلاحيات الإدارية مفعلة الآن.</CardDescription>
                            </div>
                        </div>
                        {/* حل مشكلة الـ Accessibility في الكونسول */}
                        <div className="sr-only">لوحة تحكم المستشار القانوني المعتمدة</div>
                    </div>
                </CardHeader>

                {/* منطقة الدردشة */}
                <CardContent ref={chatContainerRef} className="flex-1 space-y-4 overflow-y-auto p-6 bg-[#f8fafc]">
                    {conversation.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-slate-400 space-y-4">
                            <div className="relative">
                                <Bot size={64} className="opacity-10" />
                                <Sparkles className="absolute -top-2 -right-2 text-indigo-400 w-6 h-6 animate-pulse" />
                            </div>
                            <div className="text-center">
                                <p className="font-black text-lg text-slate-600 italic">بانتظار أوامرك يا مستشار...</p>
                                <p className="text-xs max-w-xs mx-auto mt-2">يمكنك طلب إحصائيات المنصة، البحث عن ملفات المحامين، أو حظر الحسابات المخالفة فوراً.</p>
                            </div>
                        </div>
                    ) : (
                        conversation.map((msg, index) => (
                            <div key={index} className={cn("flex items-start gap-3", msg.role === 'user' ? 'justify-end' : 'justify-start')}>
                                {msg.role === 'assistant' && (
                                    <Avatar className="w-9 h-9 border-2 border-indigo-100 ring-2 ring-white">
                                        <AvatarFallback className="bg-slate-100 text-indigo-600 font-bold">AI</AvatarFallback>
                                    </Avatar>
                                )}
                                <div className={cn(
                                    "max-w-[85%] rounded-2xl px-5 py-3 text-sm shadow-sm transition-all",
                                    msg.role === 'user' 
                                        ? 'bg-indigo-600 text-white font-bold rounded-tr-none' 
                                        : 'bg-white text-slate-800 border border-slate-100 rounded-tl-none font-medium'
                                )}>
                                    <Markdown className="prose prose-sm max-w-none prose-slate leading-relaxed">
                                        {msg.content}
                                    </Markdown>
                                </div>
                                {msg.role === 'user' && (
                                    <Avatar className="w-9 h-9 border-2 border-slate-800">
                                        <AvatarFallback className="bg-slate-900 text-white font-bold">ME</AvatarFallback>
                                    </Avatar>
                                )}
                            </div>
                        ))
                    )}
                    {isPending && (
                        <div className="flex items-start gap-3 justify-start animate-in fade-in slide-in-from-bottom-2">
                            <div className="bg-indigo-50 rounded-2xl px-5 py-3 shadow-sm border border-indigo-100">
                                <Loader2 className="h-5 w-5 animate-spin text-indigo-600"/>
                            </div>
                        </div>
                    )}
                </CardContent>

                {/* منطقة الإدخال */}
                <div className="p-4 bg-white border-t border-slate-100">
                    <form onSubmit={handleSubmit} className="flex items-center gap-3 max-w-4xl mx-auto">
                        <Input
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            placeholder="مثال: كم عدد المحامين المسجلين الآن؟"
                            className="flex-1 h-12 rounded-xl border-slate-200 focus:ring-2 focus:ring-indigo-500 font-bold placeholder:font-medium transition-all"
                            disabled={isPending}
                        />
                        <Button type="submit" disabled={!input.trim() || isPending} className="h-12 px-6 rounded-xl bg-slate-900 hover:bg-black text-white font-bold transition-all active:scale-95 flex gap-2">
                            <Send className="h-5 w-5" />
                            <span>إرسال</span>
                        </Button>
                    </form>
                    <p className="text-[10px] text-center text-slate-400 mt-3 font-semibold tracking-widest uppercase">
                        Secure Admin Tunnel • محامي لايڤ AI 2026
                    </p>
                </div>
            </Card>
        </div>
    );
}
