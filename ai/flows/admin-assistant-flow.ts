'use server';

import { ai } from '@/ai/genkit';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';

const AdminAssistantInputSchema = z.object({
  prompt: z.string(),
  userId: z.string().optional(),
  userName: z.string().optional(),
  history: z.any().optional(),
  language: z.enum(['ar', 'en', 'other']).optional(),
});

export const getAdminOperationsSummary = ai.defineTool(
  {
    name: 'getAdminOperationsSummary',
    description:
      'يجلب ملخصاً تشغيلياً للأدمن عن البلاغات المعلقة في admin_issues، طلبات السحب المعلقة في payout_requests، وطلبات مراجعة الصور المعلقة للمحامين',
    inputSchema: z.object({}),
    outputSchema: z.string(),
  },
  async () => {
    try {
      const db = getAdminDb();

      const [issuesSnap, payoutsSnap, photosSnap] = await Promise.all([
        db.collection('admin_issues').where('isRead', '==', false).limit(10).get(),
        db.collection('payout_requests').where('status', '==', 'pending').limit(10).get(),
        db
          .collection('users')
          .where('userType', '==', 'lawyer')
          .where('photoStatus', '==', 'pending')
          .limit(10)
          .get(),
      ]);

      const issuesLines = issuesSnap.docs.map((d) => {
        const data = d.data() || {};
        return `بلاغ من ${data.senderName || 'مستخدم'} (${data.senderRole || 'مستخدم'}): ${String(data.text || '').slice(0, 120)}`;
      });

      const payoutsLines = payoutsSnap.docs.map((d) => {
        const data = d.data() || {};
        return `سحب أرباح: ${data.userName || data.userId || 'مستخدم'} - المبلغ: ${data.amount ?? 'غير محدد'}`;
      });

      const photosLines = photosSnap.docs.map((d) => {
        const data = d.data() || {};
        const fullName = `${data.firstName || ''} ${data.lastName || ''}`.trim() || data.name || 'محام';
        return `صورة معلقة لمحام: ${fullName}`;
      });

      return [
        `البلاغات غير المقروءة (${issuesSnap.size}): ${issuesLines.length ? '\n- ' + issuesLines.join('\n- ') : 'لا يوجد'}`,
        `طلبات السحب المعلقة (${payoutsSnap.size}): ${payoutsLines.length ? '\n- ' + payoutsLines.join('\n- ') : 'لا يوجد'}`,
        `صور المحامين المعلقة (${photosSnap.size}): ${photosLines.length ? '\n- ' + photosLines.join('\n- ') : 'لا يوجد'}`,
      ].join('\n\n');
    } catch (error: any) {
      return `تعذر جلب الملخص التشغيلي حالياً: ${error?.message || 'خطأ غير متوقع'}`;
    }
  }
);

export const adminAssistantFlow = ai.defineFlow(
  {
    name: 'adminAssistantFlow',
    inputSchema: AdminAssistantInputSchema,
    outputSchema: z.string(),
  },
  async (input) => {
    const { prompt, userId, userName, history = [], language } = input;
    const isEnglish =
      language === 'en' ||
      (/[A-Za-z]/.test(prompt) && !/[\u0600-\u06FF]/.test(prompt));

    const formattedHistory: any = Array.isArray(history)
      ? history
          .filter((msg: any) => msg && typeof msg.content === 'string' && msg.content.trim().length > 0)
          .slice(-10)
          .map((msg: any) => ({
            role: msg.role === 'user' ? 'user' : 'model',
            content: [{ text: msg.content }],
          }))
      : [];

    const systemPrompt = isEnglish
      ? `You are "Lawyer's Secret Keeper" (أمين سر المحامي), the operations assistant dedicated to Admins on "Lawyer Live AI".
Always respond strictly in clear, natural English. Never use Arabic words or characters, markdown asterisks (**), or bracketed placeholders like [ ... ].
- Admin ID: ${userId || 'unknown'}. Admin Name: ${userName || 'Admin'}.
- Your scope is strictly admin operations: issue reports, user account status & reputation notes, pending lawyer photo reviews, payout requests, request monitoring, and admin session tracking. Do not execute account bans/suspensions or financial payouts automatically without explicit admin confirmation.`
      : `أنت "أمين سر المحامي" (جِمني)، المساعد الذكي المخصص لإدارة النظام في منصة "محامي لايڤ AI".
رد باللغة العربية بأسلوب مهني، دقيق، ومباشر يطابق لغة المستخدم. لا تستخدم علامات النجوم (**) أو أقواس مربعة مثل [ ... ].
- معرف الأدمن: ${userId || 'غير محدد'}، الاسم: ${userName || 'أدمن النظام'}.
- مجالك يقتصر على إدارة وتشغيل المنصة: متابعة تقارير المشاكل، إدارة حسابات المستخدمين وسمعتهم، مراجعة صور المحامين المعلقة، طلبات سحب الأرباح، رصد طلبات المستخدمين، ومتابعة جلسة العمل. لا تنفذ حظراً أو تعطيلاً أو صرفاً مالياً تلقائياً دون تأكيد صريح من الأدمن.`;

    try {
      const response = await ai.generate({
        model: 'googleai/gemini-3.6-flash',
        system: systemPrompt,
        prompt,
        history: formattedHistory,
        tools: [getAdminOperationsSummary],
        config: { temperature: 0.2 },
      } as any);

      return typeof response?.text === 'string' && response.text.trim().length > 0
        ? response.text.trim()
        : isEnglish
          ? 'How can I assist you with admin operations today?'
          : 'أهلاً بك، كيف يمكنني مساعدتك في متابعة وإدارة النظام اليوم؟';
    } catch (error: any) {
      console.error('adminAssistantFlow error:', error);
      return isEnglish
        ? 'Sorry, a technical issue occurred while connecting to the admin assistant.'
        : 'عذراً، واجهت مشكلة في الاتصال بمساعد الإدارة.';
    }
  }
);