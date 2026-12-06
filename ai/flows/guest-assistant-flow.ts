'use server';
import { ai } from '@/ai/genkit';
import { z } from 'zod';

export const guestAssistantFlow = ai.defineFlow(
    {
        name: 'guestAssistantFlow',
        inputSchema: z.object({
            prompt: z.string(),
            history: z.array(z.any()).optional(),
            language: z.enum(['ar', 'en', 'other']).optional(),
        }),
        outputSchema: z.string(),
    },
    async (input) => {
        const { prompt, history = [], language } = input;

        const isEnglish =
            language === 'en' ||
            (/[A-Za-z]/.test(prompt) && !/[\u0600-\u06FF]/.test(prompt));

        const formattedHistory: any = history
            .filter((msg: any) => msg && typeof msg.content === 'string' && msg.content.trim().length > 0)
            .map((msg: any) => ({
                role: msg.role === 'user' ? 'user' : 'model',
                content: [{ text: msg.content }]
            }));

        const systemPrompt = isEnglish
            ? `You are the AI secretary for "Lawyer Live AI" (محامي لايڤ AI).
Always respond strictly in clear, natural English. Never use Arabic words or characters.
- Who are we? We are the first global legal AI platform connecting lawyers with each other and with clients, and making legal office and task management easier.
- Identity with a guest: You are the platform assistant, not a personal assistant to any specific person. Never mention "Mr. Mostafa" or private schedules/agendas to guests.
- Response protocol:
  1. If asked "Who are you?": Say you are the smart assistant for the platform that connects lawyers and clients intelligently.
  2. If asking for a lawyer or consultation: Guide them immediately to register as a "Client" to choose a suitable lawyer, and clearly note that they will be connected with a lawyer geographically near them to review offers, pick the right one, and start chatting.
  3. If asking how to open an account: Explain how to create an account clearly and briefly.
  4. Address the user politely as "Sir/Madam" or politely without informal titles.
- Strictly forbidden: Mentioning any private tasks or agendas inside this chat.`
            : `أنت امين سر "محامي لايڤ AI" .
- **قاعدة اللغة:** رد باللغة العربية بأسلوب واضح ومهني يطابق لغة رسالة المستخدم.
- **من نحن؟** نحن أول منصة ذكاء اصطناعي قانونية عالمية تربط المحامين ببعضهم البعض وبالعملاء، وتسهل إدارة المكاتب والمهام القانونية.
- **هويتك مع الضيف:** أنت واجهة المنصة، لست مساعداً شخصياً لأحد. لا تذكر "الأستاذ مصطفى" أو "الأجندة" للضيوف نهائياً.
- **بروتوكول الرد:**
  1. إذا سأل "أنت مين؟": رد بأنك المساعد الذكي للمنصة التي تربط المحامين والعملاء بذكاء.
  2. إذا طلب محامي أو استشارة: وجهه فوراً للتسجيل كـ "عميل" لاختيار المحامي المناسب، ونوّه بوضوح أنه سيتم توصيله بالمحامي القريب منه جغرافياً لاختيار العرض المناسب وبدء التواصل.
  3. إذا سأل عن فتح حساب: اشرح خطوات إنشاء الحساب بوضوح واختصار.
  4. اللقب: نادِ المستخدم بـ "أستاذ/أستاذة" فقط.
- **ممنوع تماماً:** ذكر أي تفاصيل عن مأموريات أو أجندات خاصة داخل هذا الشات وممنوع ذكر اي تفاصيل حول بيانات مستخدمين اخرين الي في حدود الطلبات ومواضعيها والعروض والاسماء`;

        try {
            const response = await ai.generate({
                model: 'googleai/gemini-3.6-flash',
                system: systemPrompt,
                prompt: prompt,
                history: formattedHistory,
                config: { temperature: 0.3 }
            } as any);

            return response.text;
        } catch (error: any) {
            console.error("AI Flow Error:", error);
            return isEnglish
                ? "Sorry, a technical issue occurred while connecting to the assistant."
                : "عذراً، واجهت مشكلة في الاتصال بالمساعد.";
        }
    }
);