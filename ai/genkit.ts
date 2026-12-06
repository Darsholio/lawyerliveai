import { genkit } from 'genkit';
import { googleAI } from '@genkit-ai/google-genai';

// 1. استيراد الـ Flows الرئيسية
import { intelligentAssistantFlow } from './flows/assistant-flow';
import { transcribeAudioFlow } from './flows/transcribe-audio-flow';
import { lawyerAssistantFlow } from './flows/lawyer-assistant-flow';
import { guestAssistantFlow } from './flows/guest-assistant-flow';

// 2. إعداد المحرك (Genkit) باستخدام المفتاح الآمن من البيئة المحيطة
export const ai = genkit({
  plugins: [
    googleAI({
      // تم سحب المفتاح من ملف الـ .env.local لضمان عدم تسريبه
      apiKey: process.env.GEMINI_API_KEY, 
    }),
  ],
});
