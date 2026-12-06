'use server';
/**
 * @fileOverview تحويل صوت المستخدم لنص وتمريره للمساعد الذكي الرئيسي.
 */

import { ai } from '@/ai/genkit';
import { z } from 'zod';
// استدعاء المساعد باسمه الحالي عندك في المشروع
import { intelligentAssistantFlow } from './assistant-flow'; 

export const transcribeAudioFlow = ai.defineFlow(
    {
        name: 'transcribeAudioFlow',
        inputSchema: z.object({
            audioUri: z.string().describe('رابط ملف الصوت المسجل'),
            userId: z.string().optional(),
            userType: z.enum(['guest', 'lawyer', 'consultant', 'admin', 'client']),
            userName: z.string().optional(),
        }),
        outputSchema: z.string(),
    },
    async (input) => {
        // 1. تحويل الصوت المسجل إلى نص باستخدام Gemini 1.5 Flash
        const response = await ai.generate({
            model: 'googleai/gemini-1.5-flash-latest',
            prompt: [
                { text: "أنت خبير في تفريغ النصوص القانونية العربية. قم بتحويل هذا التسجيل الصوتي لنص مكتوب بدقة عالية." },
                { media: { url: input.audioUri, contentType: 'audio/mp3' } },
            ],
        });

        const transcribedText = response.text;

        // 2. تمرير النص الناتج إلى المساعد الذكي الرئيسي لتنفيذ الأوامر (حظر، جدولة، إلخ)
        const result = await intelligentAssistantFlow({
            prompt: transcribedText,
            userType: input.userType,
            userId: input.userId,
            userName: input.userName,
        });

        return result;
    }
);
