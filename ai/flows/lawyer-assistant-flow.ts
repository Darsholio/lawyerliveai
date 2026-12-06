'use server';

import { ai } from '@/ai/genkit';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import * as admin from 'firebase-admin';

const SUPER_ADMIN_ID = 'XHRJQedcrcVNpSHGCwUWiCwlQdq2';

function getServiceAccountEnvDiag(): string {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) return 'env=MISSING';
  const trimmed = raw.trim();
  const firstChar = trimmed.length > 0 ? trimmed[0] : 'EMPTY';
  return `env=PRESENT(len=${trimmed.length}, firstChar=${JSON.stringify(firstChar)})`;
}

function resolveTargetDateTime(rawText: string): string {
  const now = new Date();
  const target = new Date(now.getTime());
  const lower = rawText.toLowerCase();

  const relMin =
    rawText.match(/بعد\s*(\d+)\s*(دقيقة|دقائق|دقايق)/) ||
    lower.match(/(?:in|after)\s*(\d+)\s*(min|mins|minute|minutes)/);
  if (relMin) {
    target.setMinutes(target.getMinutes() + parseInt(relMin[1], 10));
    return target.toISOString();
  }

  const relHour =
    rawText.match(/بعد\s*(\d+)\s*(ساعة|ساعات)/) ||
    lower.match(/(?:in|after)\s*(\d+)\s*(hour|hours|hr|hrs)/);
  if (relHour) {
    target.setHours(target.getHours() + parseInt(relHour[1], 10));
    return target.toISOString();
  }

  const relDay =
    rawText.match(/بعد\s*(\d+)\s*(يوم|أيام)/) ||
    lower.match(/(?:in|after)\s*(\d+)\s*(day|days)/);
  if (relDay) {
    target.setDate(target.getDate() + parseInt(relDay[1], 10));
    return target.toISOString();
  }

  if (rawText.includes('بكرة') || rawText.includes('غداً') || lower.includes('tomorrow')) {
    target.setDate(target.getDate() + 1);
  } else if (rawText.includes('بعد بكرة') || rawText.includes('بعد بكره')) {
    target.setDate(target.getDate() + 2);
  } else {
    const dayMap: Record<string, number> = {
      'الأحد': 0, 'حد': 0, 'sunday': 0,
      'الإثنين': 1, 'الاثنين': 1, 'اتنين': 1, 'monday': 1,
      'الثلاثاء': 2, 'تلاثاء': 2, 'تلات': 2, 'tuesday': 2,
      'الأربعاء': 3, 'اربعاء': 3, 'wednesday': 3,
      'الخميس': 4, 'thursday': 4,
      'الجمعة': 5, 'جمعة': 5, 'friday': 5,
      'السبت': 6, 'saturday': 6,
    };
    for (const [key, dayIdx] of Object.entries(dayMap)) {
      if (rawText.includes(key) || lower.includes(key)) {
        const diff = (dayIdx - target.getDay() + 7) % 7 || 7;
        target.setDate(target.getDate() + diff);
        break;
      }
    }
  }

  const timeMatch =
    rawText.match(/(?:الساعة|ساعة|at)\s*(\d{1,2})(?::(\d{2}))?/i) ||
    lower.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);

  if (timeMatch) {
    let hours = parseInt(timeMatch[1], 10);
    const minutes = timeMatch[2] ? parseInt(timeMatch[2], 10) : 0;
    const isPM =
      rawText.includes('الظهر') ||
      rawText.includes('العصر') ||
      rawText.includes('المغرب') ||
      rawText.includes('بالليل') ||
      rawText.includes('مساءً') ||
      rawText.includes('مساء') ||
      lower.includes('pm');
    const isAM =
      rawText.includes('صباحاً') ||
      rawText.includes('الصبح') ||
      rawText.includes('صباح') ||
      lower.includes('am');

    if (isPM && hours < 12) hours += 12;
    else if (!isAM && !isPM && hours >= 1 && hours <= 6) hours += 12;
    else if (isAM && hours === 12) hours = 0;

    target.setHours(hours, minutes, 0, 0);
  } else if (rawText.includes('بكرة') || rawText.includes('غداً') || lower.includes('tomorrow')) {
    target.setHours(9, 0, 0, 0);
  }

  return target.toISOString();
}

const findPersonalTaskByTitle = async (userId: string, titlePart: string) => {
  const db = getAdminDb();
  const snap = await db.collection('users').doc(userId).collection('personal_tasks').get();
  const normalized = titlePart.trim().toLowerCase();
  return snap.docs.find((d) => String(d.data()?.title || '').toLowerCase().includes(normalized)) || null;
};

function getSortableTimestamp(data: any): number {
  const raw = data?.createdAt || data?.dueDate;
  if (!raw) return 0;
  if (typeof raw?.toMillis === 'function') return raw.toMillis();
  if (typeof raw?._seconds === 'number') return raw._seconds * 1000;
  const parsed = Date.parse(String(raw));
  return Number.isNaN(parsed) ? 0 : parsed;
}

async function fetchLawyerTasksText(userId: string): Promise<string> {
  if (!userId) return 'معرف المستخدم غير متاح.';
  try {
    const db = getAdminDb();
    const snap = await db
      .collection('users')
      .doc(userId)
      .collection('personal_tasks')
      .limit(50)
      .get();

    const docs = [...snap.docs].sort(
      (a, b) => getSortableTimestamp(b.data()) - getSortableTimestamp(a.data())
    );

    if (docs.length === 0) {
      return 'الأجندة الذكية فارغة حالياً (لا توجد مواعيد أو مهام مسجلة).';
    }

    return docs
      .slice(0, 25)
      .map((docSnap) => {
        const data = docSnap.data() || {};
        const history = Array.isArray(data.history) ? data.history : [];
        const notes = history.map((h: any) => `- ${h?.note || ''}`).filter(Boolean).join('\n');
        return `الموعد أو المهمة: ${data.title || 'بدون عنوان'}\nالتوقيت: ${data.dueDate || 'غير محدد'}\nالحالة: ${data.status || 'pending'}\n${notes ? `الملاحظات:\n${notes}` : ''}`.trim();
      })
      .join('\n---\n');
  } catch (error: any) {
    return `خطأ فعلي في جلب الأجندة [${getServiceAccountEnvDiag()}]: ${error?.message || String(error)}`;
  }
}

async function fetchLawyerRequestsText(
  userId: string,
  filterType: 'all' | 'consultation' | 'emergency' | 'colleague' = 'all'
): Promise<string> {
  try {
    const db = getAdminDb();
    const lines: string[] = [];

    const notBiddedByMe = (data: any) => {
      if (!Array.isArray(data?.bidders)) return true;
      return !data.bidders.some((b: any) =>
        typeof b === 'string' ? b === userId : b?.bidderId === userId || b?.lawyerId === userId
      );
    };

    if (filterType === 'all' || filterType === 'emergency') {
      const emSnap = await db.collection('emergency_lawyer').limit(25).get();
      emSnap.docs.forEach((d) => {
        const data = d.data() || {};
        const isOpen = !data.status || data.status === 'pending' || data.status === 'open';
        if (isOpen && data.clientId !== userId && !data.assignedLawyerId && notBiddedByMe(data)) {
          lines.push(
            `طوارئ - العميل: ${data.clientName || 'عميل'} - الحالة: ${data.situationDescription || 'بلاغ طوارئ عاجل'}`
          );
        }
      });
    }

    if (filterType === 'all' || filterType === 'consultation') {
      const conSnap = await db.collection('consultation_requests').limit(25).get();
      conSnap.docs.forEach((d) => {
        const data = d.data() || {};
        const isOpen = !data.status || data.status === 'pending' || data.status === 'open';
        if (isOpen && data.clientId !== userId && notBiddedByMe(data)) {
          lines.push(
            `استشارة - العميل: ${data.clientName || 'عميل'} - الموضوع: ${data.subject || 'استشارة قانونية'} - الملخص: ${data.summary || data.description || ''}`
          );
        }
      });
    }

    if (filterType === 'all' || filterType === 'colleague') {
      const colSnap = await db.collection('colleague_requests').limit(30).get();
      colSnap.docs.forEach((d) => {
        const data = d.data() || {};
        const declined = Array.isArray(data.declinedLawyers) && data.declinedLawyers.includes(userId);
        if (!declined && notBiddedByMe(data)) {
          const typeLabel = data.type === 'session' ? 'حضور جلسة' : data.title || data.serviceType || 'خدمة أخرى';
          const placeLabel = data.court || data.location?.address || data.address || '';
          const statusLabel = data.status || 'مفتوح';
          lines.push(
            `خدمة زميل - الحالة: ${statusLabel} - الزميل: ${data.requesterName || 'زميل'} - النوع: ${typeLabel} - المكان: ${placeLabel} - الوصف: ${data.description || ''}`
          );
        }
      });
    }

    if (lines.length === 0) {
      return 'لا توجد طلبات مسجلة في هذا القسم حالياً.';
    }

    return lines.join('\n---\n');
  } catch (error: any) {
    return `خطأ فعلي في جلب الطلبات وخدمات الزملاء [${getServiceAccountEnvDiag()}]: ${error?.message || String(error)}`;
  }
}

async function createAgendaTaskDirect(
  userId: string,
  title: string,
  dueDateTextOrIso?: string,
  noteText?: string
): Promise<string> {
  const db = getAdminDb();
  const dueDateIso =
    dueDateTextOrIso && !Number.isNaN(Date.parse(dueDateTextOrIso))
      ? new Date(dueDateTextOrIso).toISOString()
      : resolveTargetDateTime(`${title} ${dueDateTextOrIso || ''}`);

  await db
    .collection('users')
    .doc(userId)
    .collection('personal_tasks')
    .add({
      title: title.trim(),
      dueDate: dueDateIso,
      status: 'pending',
      lawyerId: userId,
      isAIGenerated: true,
      history: [
        {
          id: Math.random().toString(36).substring(7),
          note: noteText ? noteText.trim() : `تمت الإضافة عبر المساعد: ${title.trim()}`,
          createdAt: new Date().toISOString(),
          type: 'schedule_update',
        },
      ],
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

  return dueDateIso;
}

async function createReminderDirect(
  userId: string,
  reminderNote: string,
  scheduledTimeText?: string
): Promise<string> {
  const db = getAdminDb();
  const isoTime =
    scheduledTimeText && !Number.isNaN(Date.parse(scheduledTimeText))
      ? new Date(scheduledTimeText).toISOString()
      : resolveTargetDateTime(scheduledTimeText || reminderNote);

  await db.collection('scheduled_reminders').add({
    userId,
    title: 'تذكير أمين سر المحامي ✨',
    message: reminderNote.trim(),
    scheduledTime: isoTime,
    icon: 'gemini_sparkle.png',
    sound: 'lawyerliveaiTone.mp3',
    status: 'pending',
    createdAt: new Date().toISOString(),
  });

  await createAgendaTaskDirect(
    userId,
    reminderNote.trim(),
    isoTime,
    `تذكير مجدول عبر المساعد: ${reminderNote.trim()}`
  );

  return isoTime;
}

function extractReminderSubject(text: string): string {
  const cleaned = text
    .replace(/اه\s*/g, '')
    .replace(/(?:فكرني|ذكرني|نبهني|تذكير|remind\s*me)\s*(?:بعد\s*\d+\s*(?:دقيقة|دقائق|دقايق|ساعة|ساعات|يوم|أيام|min|mins|minute|minutes|hour|hours|day|days))?\s*(?:بـ?|عن|to)?\s*/gi, '')
    .trim();
  return cleaned || text.trim();
}

async function extractStructuredSchedulePlan(
  rawText: string,
  currentIsoNow: string
): Promise<{
  kind: 'reminder' | 'task';
  title: string;
  scheduledIso: string;
  secondaryTaskTitle?: string;
  secondaryTaskIso?: string;
} | null> {
  try {
    const res = await ai.generate({
      model: 'googleai/gemini-3.6-flash',
      prompt: `Current server time (ISO): ${currentIsoNow}.
Analyze this user request and return ONLY valid JSON with no markdown:
Request: "${rawText}"

Rules:
- If the user asks to be reminded ("فكرني / ذكرني / نبهني"), kind is "reminder" and title is a concise, clean Arabic title for what to be reminded about (not the whole conversational sentence).
- Otherwise kind is "task" and title is a concise, clean Arabic title for the session/task/appointment (e.g. "جلسة الغردقة").
- scheduledIso must be a valid ISO timestamp calculated accurately from current server time (${currentIsoNow}) for the reminder or task time.
- If the user also mentions a main session/hearing date different from the reminder time (for example a hearing on December 5, 2026 while asking to be reminded on Friday noon), put the main session in secondaryTaskTitle and secondaryTaskIso (valid ISO).

JSON schema:
{"kind":"reminder"|"task","title":"string","scheduledIso":"ISO_STRING","secondaryTaskTitle":"string|null","secondaryTaskIso":"ISO_STRING|null"}`,
      config: { temperature: 0.1 },
    } as any);

    const text = typeof res?.text === 'string' ? res.text.trim() : '';
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;

    const parsed = JSON.parse(jsonMatch[0]);
    if (!parsed || typeof parsed.title !== 'string' || !parsed.title.trim()) return null;

    const scheduledIso =
      parsed.scheduledIso && !Number.isNaN(Date.parse(parsed.scheduledIso))
        ? new Date(parsed.scheduledIso).toISOString()
        : resolveTargetDateTime(rawText);

    const secondaryTaskIso =
      parsed.secondaryTaskIso && !Number.isNaN(Date.parse(parsed.secondaryTaskIso))
        ? new Date(parsed.secondaryTaskIso).toISOString()
        : undefined;

    return {
      kind: parsed.kind === 'task' ? 'task' : 'reminder',
      title: parsed.title.trim(),
      scheduledIso,
      secondaryTaskTitle:
        typeof parsed.secondaryTaskTitle === 'string' && parsed.secondaryTaskTitle.trim()
          ? parsed.secondaryTaskTitle.trim()
          : undefined,
      secondaryTaskIso,
    };
  } catch {
    return null;
  }
}

export const getLawyerTasks = ai.defineTool(
  {
    name: 'getLawyerTasks',
    description: 'يجلب مواعيد ومهام المحامي المسجلة في الأجندة الذكية (personal_tasks) وملاحظاتها',
    inputSchema: z.object({ userId: z.string() }),
    outputSchema: z.string(),
  },
  async ({ userId }) => fetchLawyerTasksText(userId)
);

export const addAgendaTask = ai.defineTool(
  {
    name: 'addAgendaTask',
    description: 'يضيف موعداً أو مهمة أو جلسة جديدة في أجندة المحامي الذكية (users/{userId}/personal_tasks)',
    inputSchema: z.object({
      userId: z.string(),
      title: z.string(),
      dueDateTextOrIso: z.string().optional(),
    }),
    outputSchema: z.string(),
  },
  async ({ userId, title, dueDateTextOrIso }) => {
    try {
      const dueDateIso = await createAgendaTaskDirect(userId, title, dueDateTextOrIso);
      const readableDate = new Date(dueDateIso).toLocaleString('ar-EG', {
        dateStyle: 'full',
        timeStyle: 'short',
      });

      return `تمت إضافة "${title.trim()}" إلى الأجندة الذكية في موعد ${readableDate} ✨`;
    } catch (error: any) {
      return `تعذر إضافة الموعد للأجندة: ${error?.message || 'خطأ غير متوقع'}`;
    }
  }
);

export const addTaskNote = ai.defineTool(
  {
    name: 'addTaskNote',
    description: 'يضيف ملاحظة أو يحدث حالة موعد/مهمة في الأجندة بالبحث عن اسم الموعد تلقائياً دون سؤال المستخدم عن المعرف',
    inputSchema: z.object({
      userId: z.string(),
      taskName: z.string(),
      note: z.string(),
      markCompleted: z.boolean().optional(),
    }),
    outputSchema: z.string(),
  },
  async ({ userId, taskName, note, markCompleted }) => {
    try {
      const targetDoc = await findPersonalTaskByTitle(userId, taskName);
      if (!targetDoc) {
        return `لم أجد موعداً أو مهمة باسم "${taskName}" في الأجندة، وضّح اسم الموعد لأضيف الملاحظة عليه.`;
      }

      const updatePayload: Record<string, any> = {
        history: admin.firestore.FieldValue.arrayUnion({
          id: Math.random().toString(36).substring(7),
          note: note.trim(),
          createdAt: new Date().toISOString(),
          type: 'general_note',
        }),
      };

      if (markCompleted) {
        updatePayload.status = 'completed';
      }

      await targetDoc.ref.update(updatePayload);
      return `تم تسجيل الملاحظة على "${targetDoc.data()?.title || taskName}" بنجاح ✨`;
    } catch (error: any) {
      return `تعذر تحديث الملاحظة: ${error?.message || 'خطأ غير متوقع'}`;
    }
  }
);

export const getAvailableLawyerRequests = ai.defineTool(
  {
    name: 'getAvailableLawyerRequests',
    description: 'يجلب الطلبات المفتوحة المتاحة للمحامي من الاستشارات وطلبات الطوارئ وخدمات الزملاء لتلخيصها أو الرد عليها',
    inputSchema: z.object({
      userId: z.string(),
      filterType: z.enum(['all', 'consultation', 'emergency', 'colleague']).optional(),
    }),
    outputSchema: z.string(),
  },
  async ({ userId, filterType = 'all' }) => fetchLawyerRequestsText(userId, filterType)
);

export const scheduleGeminiReminder = ai.defineTool(
  {
    name: 'scheduleGeminiReminder',
    description: 'يحجز تذكيراً للمحامي في موعد محدد ويحفظه في scheduled_reminders',
    inputSchema: z.object({
      userId: z.string(),
      reminderNote: z.string(),
      scheduledTime: z.string(),
    }),
    outputSchema: z.string(),
  },
  async ({ userId, reminderNote, scheduledTime }) => {
    try {
      const isoTime = await createReminderDirect(userId, reminderNote, scheduledTime);
      return `تم جدولة التذكير بـ "${reminderNote}" في موعد ${isoTime} ✨`;
    } catch (error: any) {
      return `تعذر جدولة التذكير: ${error?.message || 'خطأ غير متوقع'}`;
    }
  }
);

export const sendGeminiNotification = ai.defineTool(
  {
    name: 'sendGeminiNotification',
    description: 'يرسل تنبيهاً للمحامي ويسجل ملخصاً في ai_insights',
    inputSchema: z.object({
      userId: z.string(),
      message: z.string(),
      summary: z.string(),
    }),
    outputSchema: z.string(),
  },
  async ({ userId, message, summary }) => {
    try {
      const db = getAdminDb();
      const timestamp = new Date().toISOString();
      const batch = db.batch();

      const notifRef = db.collection('notifications').doc();
      batch.set(notifRef, {
        userId,
        title: 'أمين سر المحامي ✨',
        message,
        icon: 'gemini_sparkle.png',
        sound: 'lawyerliveaiTone.mp3',
        createdAt: timestamp,
        read: false,
      });

      const insightRef = db.collection('ai_insights').doc();
      batch.set(insightRef, {
        userId,
        summary,
        date: timestamp.split('T')[0],
        createdAt: timestamp,
      });

      await batch.commit();
      return 'تم إرسال التنبيه وتسجيل الملخص بنجاح ✨';
    } catch {
      return 'تعذر إرسال التنبيه حالياً.';
    }
  }
);

function sanitizeHistoryTextOnly(history: any): { role: 'user' | 'model'; content: [{ text: string }] }[] {
  if (!Array.isArray(history)) return [];
  const cleaned: { role: 'user' | 'model'; content: [{ text: string }] }[] = [];

  for (const msg of history.slice(-12)) {
    const rawRole = String(msg?.role || '').toLowerCase();
    if (rawRole !== 'user' && rawRole !== 'model') continue;

    let textVal = '';
    if (typeof msg?.content === 'string') {
      textVal = msg.content.trim();
    } else if (Array.isArray(msg?.content)) {
      textVal = msg.content
        .map((part: any) => (typeof part?.text === 'string' ? part.text : ''))
        .join(' ')
        .trim();
    }

    if (!textVal) continue;
    cleaned.push({
      role: rawRole === 'user' ? 'user' : 'model',
      content: [{ text: textVal }],
    });
  }

  return cleaned;
}

function historyMentionsRequestsOrColleagues(formattedHistory: { role: string; content: [{ text: string }] }[]): boolean {
  const combined = formattedHistory
    .map((m) => m.content?.[0]?.text || '')
    .join(' ')
    .toLowerCase();
  return /خدمة\s*من\s*زميل|خدمات\s*(?:الزملاء|زميل)|زميل|زملاء|استشار|طوارئ|طلبات|colleague|request|consultation|emergency/i.test(
    combined
  );
}

function historyMentionsAgendaOrTasks(formattedHistory: { role: string; content: [{ text: string }] }[]): boolean {
  const combined = formattedHistory
    .map((m) => m.content?.[0]?.text || '')
    .join(' ')
    .toLowerCase();
  return /أجندة|اجندة|موعد|مواعيد|مهمة|مهام|جلسة|جلسات|تذكير|agenda|schedule|task|reminder/i.test(
    combined
  );
}

export const lawyerAssistantFlow = ai.defineFlow(
  {
    name: 'lawyerAssistantFlow',
    inputSchema: z.object({
      prompt: z.string(),
      userId: z.string(),
      userName: z.string().optional(),
      noteAlreadyAdded: z.boolean().optional(),
      history: z.any().optional(),
      language: z.enum(['ar', 'en', 'other']).optional(),
    }),
    outputSchema: z.string(),
  },
  async (input) => {
    const { prompt, userId, userName, history = [], language } = input;
    const isSuperAdmin = userId === SUPER_ADMIN_ID;
    const isEnglish =
      language === 'en' ||
      (/[A-Za-z]/.test(prompt) && !/[\u0600-\u06FF]/.test(prompt));
    const currentIsoNow = new Date().toISOString();
    const formattedHistory = sanitizeHistoryTextOnly(history);

    const lowerPrompt = prompt.toLowerCase();
    const isReminderRequest =
      /فكرني|ذكرني|نبهني|تذكير|remind\s*me|reminder/i.test(lowerPrompt);
    const isAddTaskRequest =
      !isReminderRequest &&
      /ضيف|أضف|اضف|سجل|احجز\s*موعد|موعد\s*جديد|مهمة\s*جديدة|حطها\s*لي|حطهالي|add\s*(?:task|appointment|meeting|hearing)/i.test(
        lowerPrompt
      );

    let executionResultBlock = '';
    if (userId && (isReminderRequest || isAddTaskRequest)) {
      try {
        const plan = await extractStructuredSchedulePlan(prompt, currentIsoNow);
        const fallbackTitle = extractReminderSubject(prompt);

        if (plan) {
          if (plan.kind === 'reminder') {
            const scheduledIso = await createReminderDirect(userId, plan.title, plan.scheduledIso);
            const readableTime = new Date(scheduledIso).toLocaleString('ar-EG', {
              dateStyle: 'medium',
              timeStyle: 'short',
            });
            executionResultBlock += `\n[تم التنفيذ الفعلي في قاعدة البيانات]: تم حفظ التذكير "${plan.title}" في الموعد ${scheduledIso} (${readableTime}) وتسجيله في الأجندة.\n`;
          } else {
            const dueIso = await createAgendaTaskDirect(userId, plan.title, plan.scheduledIso);
            const readableTime = new Date(dueIso).toLocaleString('ar-EG', {
              dateStyle: 'medium',
              timeStyle: 'short',
            });
            executionResultBlock += `\n[تم التنفيذ الفعلي في قاعدة البيانات]: تم إضافة الموعد/المهمة "${plan.title}" إلى الأجندة في ${dueIso} (${readableTime}).\n`;
          }

          if (plan.secondaryTaskTitle && plan.secondaryTaskIso) {
            const secIso = await createAgendaTaskDirect(
              userId,
              plan.secondaryTaskTitle,
              plan.secondaryTaskIso
            );
            const secReadable = new Date(secIso).toLocaleString('ar-EG', {
              dateStyle: 'medium',
              timeStyle: 'short',
            });
            executionResultBlock += `[تم التنفيذ الفعلي في قاعدة البيانات]: تم إضافة الموعد/المهمة المرتبطة "${plan.secondaryTaskTitle}" في ${secIso} (${secReadable}).\n`;
          }
        } else if (isReminderRequest) {
          const scheduledIso = await createReminderDirect(userId, fallbackTitle, prompt);
          const readableTime = new Date(scheduledIso).toLocaleString('ar-EG', {
            dateStyle: 'medium',
            timeStyle: 'short',
          });
          executionResultBlock = `\n[تم التنفيذ الفعلي في قاعدة البيانات]: تم حفظ التذكير "${fallbackTitle}" في الموعد ${scheduledIso} (${readableTime}) وتسجيله في الأجندة.\n`;
        } else {
          const dueIso = await createAgendaTaskDirect(userId, fallbackTitle, prompt);
          const readableTime = new Date(dueIso).toLocaleString('ar-EG', {
            dateStyle: 'medium',
            timeStyle: 'short',
          });
          executionResultBlock = `\n[تم التنفيذ الفعلي في قاعدة البيانات]: تم إضافة الموعد/المهمة "${fallbackTitle}" إلى الأجندة في ${dueIso} (${readableTime}).\n`;
        }
      } catch (err: any) {
        executionResultBlock = `\n[فشل التنفيذ الفعلي في قاعدة البيانات]: ${err?.message || 'خطأ'}\n`;
      }
    }

    const isFollowUpCountOrLookup =
      /(?:ليه\s*كام|كم\s*(?:واحدة|واحد|خدمة|طلب|مهمة|موعد)|مين\s*(?:طالب|الزميل)|تفاصيل\s*(?:الطلب|الخدمة|الموعد)|حالة\s*(?:الطلب|الخدمة|الموعد))/i.test(
        lowerPrompt
      );

    const isTimeOrRemainingFollowUp =
      /(?:قدامها\s*قد\s*ايه|فاضل\s*(?:قد\s*ايه|كام)|باقي\s*(?:قد\s*ايه|كام)|إمتى|امتى|معادها|موعدها|متى\s*(?:موعد|تذكير|مهمة))/i.test(
        lowerPrompt
      );

    const asksScheduleOrAgenda =
      /بكره|بكرة|غداً|غدا|اليوم|النهارده|مواعيد|موعد|جدول|أجندة|اجندة|مهام|مهمة|جلسة|جلسات|schedule|agenda|tasks|tomorrow|today/i.test(
        lowerPrompt
      ) ||
      isReminderRequest ||
      isAddTaskRequest ||
      isTimeOrRemainingFollowUp ||
      (isFollowUpCountOrLookup && historyMentionsAgendaOrTasks(formattedHistory));

    const asksRequests =
      /خدمة\s*من\s*زميل|خدمات\s*(?:الزملاء|زميل)|استشار|طوارئ|زميل|زملاء|طلبات|عروض|فيها\s*حاجه|فيها\s*حاجة|requests|consultation|emergency|colleague/i.test(
        lowerPrompt
      ) ||
      (isFollowUpCountOrLookup &&
        !isTimeOrRemainingFollowUp &&
        (historyMentionsRequestsOrColleagues(formattedHistory) || !asksScheduleOrAgenda));

    const isColleagueOnly =
      /خدمة\s*من\s*زميل|خدمات\s*(?:الزملاء|زميل)|colleague/i.test(lowerPrompt) ||
      (asksRequests && historyMentionsRequestsOrColleagues(formattedHistory) && !/استشار|طوارئ/i.test(lowerPrompt));
    const reqFilter: 'all' | 'consultation' | 'emergency' | 'colleague' = isColleagueOnly
      ? 'colleague'
      : 'all';

    let liveContextBlock = executionResultBlock;
    if (asksScheduleOrAgenda && userId) {
      const tasksText = await fetchLawyerTasksText(userId);
      liveContextBlock += `\n[بيانات الأجندة والمهام الحالية للمحامي من قاعدة البيانات]:\n${tasksText}\n`;
    }
    if (asksRequests && userId) {
      const reqsText = await fetchLawyerRequestsText(userId, reqFilter);
      liveContextBlock += `\n[الطلبات وخدمات الزملاء الحالية في قاعدة البيانات]:\n${reqsText}\n`;
    }

    const systemPrompt = isEnglish
      ? `You are "Lawyer's Secret Keeper" (أمين سر المحامي), the smart assistant dedicated to Lawyers on "Lawyer Live AI".
Always respond strictly in clear, natural English. Never use Arabic words or characters, markdown asterisks (**), or bracketed placeholders like [ ... ].
- Current server time (ISO): ${currentIsoNow}.
- User ID: ${userId}. User Name: ${userName || 'Counselor'}. Role context: ${isSuperAdmin ? 'Super Admin / Senior Legal Consultant' : 'Lawyer'}.
- Connect follow-up questions naturally to the conversation history and the live database records provided below (for example, calculating remaining time against current server time from dueDate, or counting/filtering by name, status, or task title).
- Never ask the user for client names, case numbers, or internal IDs when a task/reminder title exists in the agenda records; look it up by title directly and state clearly if it is upcoming, overdue, or not found in the agenda.
- Rely strictly on the database facts provided below; if an error string appears in the data block below, quote its exact text clearly without inventing extra excuses.
${liveContextBlock}`
      : `أنت "أمين سر المحامي" (جِمني)، المساعد الذكي المخصص للمحامين في منصة "محامي لايڤ AI".
كن انعكاساً لأسلوب المستخدم ولهجته في الرسالة الحالية: إذا كتب بالعامية المصرية فردّ بمصري دارج طبيعي سلس ومحترم، وإذا كتب بالعربية الفصحى فردّ بعربية فصحى سليمة ومرتبة، مع الحفاظ على الوضوح والدقة العملية. لا تستخدم علامات النجوم (**) أو أقواس مربعة مثل [ ... ].
- التوقيت الحالي للسيرفر (ISO): ${currentIsoNow}.
- معرف المستخدم: ${userId}، الاسم: ${userName || 'محام'}، الصفة: ${isSuperAdmin ? 'سوبر أدمن ومستشار قانوني' : 'محام'}.
- ${isSuperAdmin ? 'يمكنك مناداته بـ "يا سيادة المستشار" عند الحاجة.' : 'خاطب المحامي بأسلوب مهني محترم دون تكليف مبالغ فيه.'}
- اربط الأسئلة المتابعة بسياق المحادثة السابقة وبالبيانات المرفقة من قاعدة البيانات؛ وإذا سأل عن الوقت المتبقي أو الموعد لمهمة/تذكير بالاسم (مثل "الفلفل") فابحث عنها في بيانات الأجندة واحسب الفرق الزمني من التوقيت الحالي للسيرفر بدقة، أو وضّح إذا كان موعدها قد مرّ أو إذا لم يظهر لها سجل في الأجندة.
- لا تطلب أبداً اسم عميل أو رقم قضية أو معرف داخلي للبحث عن مهمة أو تذكير بالاسم في الأجندة.
- اعتمد كلياً على البيانات المرفقة في السياق أدناه وانقل التواريخ والمواعيد التي تم تسجيلها فعلياً في قاعدة البيانات دون ادعاء موعد مختلف عما تم حفظه.
${liveContextBlock}`;

    try {
      const response = await ai.generate({
        model: 'googleai/gemini-3.6-flash',
        system: systemPrompt,
        prompt,
        history: formattedHistory,
        config: { temperature: 0.2 },
      } as any);

      return typeof response?.text === 'string' && response.text.trim().length > 0
        ? response.text.trim()
        : isEnglish
          ? 'How can I assist you with your agenda, requests, or legal tasks today?'
          : 'أهلاً بك، كيف يمكنني مساعدتك اليوم في أجندتك أو طلباتك ومهامك؟';
    } catch (error: any) {
      console.error('lawyerAssistantFlow error:', error);
      return isEnglish
        ? 'Sorry, a technical issue occurred while connecting to the assistant.'
        : 'عذراً، واجهت مشكلة في الاتصال بالمساعد.';
    }
  }
);