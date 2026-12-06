'use server';
import { ai } from '@/ai/genkit';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';

// 1. أداة تحديث حالة المستخدم (تنفيذ حقيقي)
export const updateUserStatusTool = ai.defineTool(
    {
        name: 'updateUserStatusTool',
        description: 'تحديث حالة المستخدم (active, suspended) في قاعدة البيانات',
        inputSchema: z.object({
            userId: z.string(),
            newStatus: z.enum(['active', 'suspended']),
            reason: z.string(),
        }),
        outputSchema: z.string(),
    },
    async (input) => {
        const db = getAdminDb();
        await db.collection('users').doc(input.userId).update({
            status: input.newStatus,
            statusUpdateReason: input.reason,
            updatedAt: new Date().toISOString()
        });
        return `تم تحديث حالة المستخدم ${input.userId} إلى ${input.newStatus} بنجاح.`;
    }
);

// 2. أداة جلب بيانات وحالة المستخدم (تنفيذ حقيقي)
export const getUserStatus = ai.defineTool(
    {
        name: 'getUserStatus',
        description: 'جلب بيانات وحالة المستخدم التفصيلية من Firestore',
        inputSchema: z.object({ userId: z.string() }),
        outputSchema: z.any(),
    },
    async (input) => {
        const db = getAdminDb();
        const userDoc = await db.collection('users').doc(input.userId).get();
        if (!userDoc.exists) return "المستخدم غير موجود.";
        const data = userDoc.data();
        if (!data) return "لا توجد بيانات للمستخدم.";
        return `الاسم: ${data.displayName}, الحالة: ${data.status || 'نشط'}, النوع: ${data.userType}`;
    }
);

// 3. أداة إحصائيات المنصة (التي طلبتها يا سيادة المستشار)
export const countPlatformUsers = ai.defineTool(
    {
        name: 'countPlatformUsers',
        description: 'حساب عدد المستخدمين المسجلين وتصنيفهم (محامين، عملاء، مستشارين)',
        inputSchema: z.object({}),
        outputSchema: z.string(),
    },
    async () => {
        const db = getAdminDb();
        const snapshot = await db.collection('users').get();
        const users = snapshot.docs.map(d => d.data());
        
        const counts = {
            total: users.length,
            lawyers: users.filter(u => u.userType === 'lawyer').length,
            clients: users.filter(u => u.userType === 'client').length,
            consultants: users.filter(u => u.userType === 'consultant').length
        };

        return `إحصائيات المنصة: إجمالي المستخدمين ${counts.total} (المحامون: ${counts.lawyers}, العملاء: ${counts.clients}, المستشارون: ${counts.consultants})`;
    }
);

// 4. أداة الرقابة والحظر الفوري
export const monitorAndFlagUser = ai.defineTool(
    {
        name: 'monitorAndFlagUser',
        description: 'حظر المستخدم فوراً عند التجاوز الإداري أو الأخلاقي',
        inputSchema: z.object({ userId: z.string(), reason: z.string() }),
        outputSchema: z.string(),
    },
    async (input) => {
        const db = getAdminDb();
        await db.collection('users').doc(input.userId).update({
            status: 'suspended',
            flagged: true,
            flagReason: input.reason
        });
        return `تم حظر المستخدم ${input.userId} فوراً. السبب: ${input.reason}`;
    }
);
