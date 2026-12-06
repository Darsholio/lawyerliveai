'use server';

import { ai } from '@/ai/genkit';
import { z } from 'zod';
import { lawyerAssistantFlow } from './lawyer-assistant-flow';
import { consultantAssistantFlow } from './consultant-assistant-flow';
import { guestAssistantFlow } from './guest-assistant-flow';
import { clientAssistantFlow } from './client-assistant-flow';

const SUPER_ADMIN_ID = "XHRJQedcrcVNpSHGCwUWiCwlQdq2";

export const intelligentAssistantFlow = ai.defineFlow(
    {
        name: 'intelligentAssistantFlow',
        inputSchema: z.any(),
        outputSchema: z.string(),
    },
    async (input) => {
        const safeInput = input || {};
        const userId = safeInput.userId || safeInput.uid || '';
        const userName = safeInput.userName || '';
        const userType = safeInput.userType || 'guest';
        const prompt = typeof safeInput.prompt === 'string' ? safeInput.prompt : '';
        const history = Array.isArray(safeInput.history) ? safeInput.history : [];

        try {
            // 1. مسار السوبر أدمن / المستشار القانوني (يعتمد على الـ ID الأساسي)
            if (userId === SUPER_ADMIN_ID || userType === 'consultant') {
                return await consultantAssistantFlow({
                    prompt,
                    userId
                });
            }

            // 2. مسار المحامي
            if (userType === 'lawyer') {
                return await lawyerAssistantFlow({
                    prompt,
                    userId,
                    userName
                });
            }

            // 3. مسار العميل
            if (userType === 'client') {
                return await clientAssistantFlow({
                    prompt,
                    userId,
                    history
                });
            }

            // 4. مسار الضيف / الأدمن (توجيه لـ guestAssistantFlow مع تمرير السياق بأمان)
            return await guestAssistantFlow({
                prompt,
                history
            } as any);
        } catch (error: any) {
            console.error("intelligentAssistantFlow error:", error);
            return "عذراً، واجهت مشكلة في الاتصال بالمساعد.";
        }
    }
);