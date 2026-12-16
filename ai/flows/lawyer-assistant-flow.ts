'use server';

import { ai } from '@/ai/genkit';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import * as admin from 'firebase-admin';

const SUPER_ADMIN_ID = 'XHRJQedcrcVNpSHGCwUWiCwlQdq2';
const CAIRO_TIMEZONE = 'Africa/Cairo';

const ROLE_SCOPED_APP_GUIDE = `
الدليل المعرفي المرجعي للمنصة (في حدود الصلاحيات المؤكدة فقط):
- هوية المنصة: "محامي لايڤ AI" (Lawyer Live AI)، والجهة المطورة "دارشوليو تك" (Darsholio Tech).
- الدورات الأساسية المؤكدة في المنصة:
  1) طلبات الاستشارات: العميل يرسل طلب استشارة، ويظهر للمحامين المناسبين/القريبين ليقدم كل محامٍ عرض سعر، وعند قبول العرض يُفتح شات بين العميل والمحامي مع إشعارات صوتية وبصرية.
  2) طلب محامي الطوارئ: بلاغات/طلبات طوارئ عاجلة تظهر للمحامين القريبين والمتاحين للاستجابة السريعة.
  3) خدمات الزملاء: المحامي يطلب خدمة من زميل محامٍ (مثل حضور جلسة أو مأمورية في مكان/محافظة أخرى) بتحديد المهمة والوقت والطريقة، ويُطرح الطلب لتقديم العروض والاتفاق وفتح شات لمتابعة التنفيذ.
  4) الأجندة الذكية والمهام والتذكيرات: إدارة مواعيد وجلسات ومهام المحامي وملاحظاتها وجدولة التذكيرات عبر "أمين سر المحامي" أو شاشة الأجندة.
  5) الإشعارات والبلاغات: تنبيهات فورية للرسائل والطلبات والتذكيرات، وإمكانية الإبلاغ عن أي مشكلة تقنية أو تشغيلية عبر زر الإبلاغ عن مشكلة.
- قواعد الصلاحيات والصدق:
  * إذا كان المستخدم محامياً عادياً (وليس السوبر أدمن): أجب عن كيفية استخدام ميزات المحامي، استقبال الطلبات وتقديم العروض، خدمات الزملاء، الأجندة والمهام والتذكيرات، والشات والإشعارات. لا تمنحه بيانات مستخدمين آخرين أو صلاحيات إدارة عامة أو تعديل بيانات خارج نطاقه.
  * إذا لم تكن متأكداً من اسم زر أو مسار شاشة معينة في الواجهة غير المذكورة صراحة في سياق المحادثة أو الدليل أعلاه، وضّح الخطوة العامة بدون اختراع أسماء صفحات أو مسارات أو أزرار وهمية.
`;

function getServiceAccountEnvDiag(): string {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) return 'env=MISSING';
  const trimmed = raw.trim();
  const firstChar = trimmed.length > 0 ? trimmed[0] : 'EMPTY';
  return `env=PRESENT(len=${trimmed.length}, firstChar=${JSON.stringify(firstChar)})`;
}

function getCairoOffsetHours(dateObj: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: CAIRO_TIMEZONE,
    timeZoneName: 'shortOffset',
  }).formatToParts(dateObj);
  const offsetPart = parts.find((p) => p.type === 'timeZoneName')?.value || 'GMT+2';
  const match = offsetPart.match(/GMT([+-]\d{1,2})(?::(\d{2}))?/i);
  if (!match) return 2;
  const hrs = parseInt(match[1], 10);
  const mins = match[2] ? parseInt(match[2], 10) : 0;
  return hrs + (hrs < 0 ? -mins / 60 : mins / 60);
}

function getCairoDateParts(dateObj: Date): {
  year: number;
  month: number;
  day: number;
  dayOfWeek: number;
  hour: number;
  minute: number;
} {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: CAIRO_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hour12: false,
  });

  const parts = formatter.formatToParts(dateObj);
  const getVal = (type: string) => parts.find((p) => p.type === type)?.value || '';
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  return {
    year: parseInt(getVal('year'), 10),
    month: parseInt(getVal('month'), 10),
    day: parseInt(getVal('day'), 10),
    dayOfWeek: weekdayMap[getVal('weekday')] ?? dateObj.getUTCDay(),
    hour: parseInt(getVal('hour'), 10) % 24,
    minute: parseInt(getVal('minute'), 10),
  };
}

function buildCairoIsoFromParts(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number
): string {
  const approxUtc = new Date(Date.UTC(year, month - 1, day, hour, minute, 0, 0));
  const offsetHours = getCairoOffsetHours(approxUtc);
  const utcMillis = Date.UTC(year, month - 1, day, hour, minute, 0, 0) - offsetHours * 3600 * 1000;
  return new Date(utcMillis).toISOString();
}

function resolveTargetDateTime(rawText: string): string {
  const now = new Date();
  const lower = rawText.toLowerCase();

  const relMin =
    rawText.match(/بعد\s*(\d+)\s*(دقيقة|دقائق|دقايق)/) ||
    lower.match(/(?:in|after)\s*(\d+)\s*(min|mins|minute|minutes)/);
  if (relMin) {
    return new Date(now.getTime() + parseInt(relMin[1], 10) * 60 * 1000).toISOString();
  }

  const relHour =
    rawText.match(/بعد\s*(\d+)\s*(ساعة|ساعات)/) ||
    lower.match(/(?:in|after)\s*(\d+)\s*(hour|hours|hr|hrs)/);
  if (relHour) {
    return new Date(now.getTime() + parseInt(relHour[1], 10) * 3600 * 1000).toISOString();
  }

  const relDay =
    rawText.match(/بعد\s*(\d+)\s*(يوم|أيام)/) ||
    lower.match(/(?:in|after)\s*(\d+)\s*(day|days)/);
  if (relDay) {
    return new Date(now.getTime() + parseInt(relDay[1], 10) * 86400 * 1000).toISOString();
  }

  const cairoNow = getCairoDateParts(now);
  let targetYear = cairoNow.year;
  let targetMonth = cairoNow.month;
  let targetDay = cairoNow.day;

  let dayShift = 0;
  if (rawText.includes('بعد بكرة') || rawText.includes('بعد بكره')) {
    dayShift = 2;
  } else if (rawText.includes('بكرة') || rawText.includes('غداً') || rawText.includes('غدا') || lower.includes('tomorrow')) {
    dayShift = 1;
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
        dayShift = (dayIdx - cairoNow.dayOfWeek + 7) % 7 || 7;
        break;
      }
    }
  }

  if (dayShift > 0) {
    const shiftedDate = new Date(Date.UTC(targetYear, targetMonth - 1, targetDay + dayShift, 12, 0, 0));
    targetYear = shiftedDate.getUTCFullYear();
    targetMonth = shiftedDate.getUTCMonth() + 1;
    targetDay = shiftedDate.getUTCDate();
  }

  const timeMatch =
    rawText.match(/(?:الساعة|ساعة|at)\s*(\d{1,2})(?::(\d{2}))?/i) ||
    lower.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);

  let hours = cairoNow.hour;
  let minutes = cairoNow.minute;

  if (timeMatch) {
    hours = parseInt(timeMatch[1], 10);
    minutes = timeMatch[2] ? parseInt(timeMatch[2], 10) : 0;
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
  } else if (dayShift > 0) {
    hours = 9;
    minutes = 0;
  }

  return buildCairoIsoFromParts(targetYear, targetMonth, targetDay, hours, minutes);
}

function parseAgendaDate(rawVal: any): Date | null {
  if (!rawVal) return null;
  if (typeof rawVal?.toDate === 'function') {
    const d = rawVal.toDate();
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof rawVal?._seconds === 'number') {
    const d = new Date(rawVal._seconds * 1000);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof rawVal?.seconds === 'number') {
    const d = new Date(rawVal.seconds * 1000);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const parsed = new Date(String(rawVal));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatCairoDisplayDate(dateObj: Date | null): string {
  if (!dateObj) return 'غير محدد';
  return new Intl.DateTimeFormat('ar-EG', {
    timeZone: CAIRO_TIMEZONE,
    dateStyle: 'full',
    timeStyle: 'short',
  }).format(dateObj);
}

const findPersonalTaskByTitle = async (userId: string, titlePart: string) => {
  const db = getAdminDb();
  const snap = await db.collection('users').doc(userId).collection('personal_tasks').get();
  const normalized = titlePart.trim().toLowerCase();
  return snap.docs.find((d) => String(d.data()?.title || '').toLowerCase().includes(normalized)) || null;
};

function getSortableTimestamp(data: any): number {
  const dueParsed = parseAgendaDate(data?.dueDate || data?.scheduledTime);
  if (dueParsed) return dueParsed.getTime();
  const createdParsed = parseAgendaDate(data?.createdAt);
  return createdParsed ? createdParsed.getTime() : 0;
}

async function fetchLawyerTasksText(userId: string): Promise<string> {
  if (!userId) return 'معرف المستخدم غير متاح.';
  try {
    const db = getAdminDb();

    const [tasksSnap, remindersSnap] = await Promise.all([
      db.collection('users').doc(userId).collection('personal_tasks').limit(100).get(),
      db.collection('scheduled_reminders').where('userId', '==', userId).limit(50).get().catch(() => null),
    ]);

    const taskDocs = [...tasksSnap.docs].sort(
      (a, b) => getSortableTimestamp(b.data()) - getSortableTimestamp(a.data())
    );

    const taskLines = taskDocs.slice(0, 35).map((docSnap) => {
      const data = docSnap.data() || {};
      const history = Array.isArray(data.history) ? data.history : [];
      const notes = history.map((h: any) => `- ${h?.note || ''}`).filter(Boolean).join('\n');
      const dueObj = parseAgendaDate(data.dueDate);
      const dueFormatted = dueObj
        ? `${formatCairoDisplayDate(dueObj)} (ISO: ${dueObj.toISOString()})`
        : data.dueDate || 'غير محدد';

      return [
        `[مهمة/موعد في الأجندة] العنوان: ${data.title || data.taskTitle || 'بدون عنوان'}`,
        `التوقيت: ${dueFormatted}`,
        `الحالة: ${data.status || 'pending'}`,
        notes ? `الملاحظات:\n${notes}` : '',
      ]
        .filter(Boolean)
        .join('\n');
    });

    const reminderLines: string[] = [];
    if (remindersSnap && !remindersSnap.empty) {
      const sortedReminders = [...remindersSnap.docs].sort(
        (a, b) => getSortableTimestamp(b.data()) - getSortableTimestamp(a.data())
      );

      for (const remDoc of sortedReminders.slice(0, 20)) {
        const rData = remDoc.data() || {};
        const msg = String(rData.message || rData.title || '').trim();
        const alreadyInTasks = taskDocs.some((tDoc) => {
          const tTitle = String(tDoc.data()?.title || '').trim();
          return msg && tTitle === msg;
        });
        if (alreadyInTasks) continue;

        const schedObj = parseAgendaDate(rData.scheduledTime);
        const schedFormatted = schedObj
          ? `${formatCairoDisplayDate(schedObj)} (ISO: ${schedObj.toISOString()})`
          : rData.scheduledTime || 'غير محدد';

        reminderLines.push(
          [
            `[تذكير مجدول] العنوان/الرسالة: ${msg || 'تذكير'}`,
            `التوقيت: ${schedFormatted}`,
            `الحالة: ${rData.status || 'pending'}`,
          ].join('\n')
        );
      }
    }

    const combined = [...taskLines, ...reminderLines];
    if (combined.length === 0) {
      return 'الأجندة الذكية فارغة حالياً (لا توجد مواعيد أو مهام أو تذكيرات مسجلة).';
    }

    return combined.join('\n---\n');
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

export async function extractStructuredSchedulePlan(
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
      prompt: `Current server time (ISO): ${currentIsoNow}, Cairo timezone: ${CAIRO_TIMEZONE}.
Analyze this user request and return ONLY valid JSON with no markdown:
Request: "${rawText}"

Rules:
- If the user asks to be reminded ("فكرني / ذكرني / نبهني"), kind is "reminder" and title is a concise, clean Arabic title for what to be reminded about (not the whole conversational sentence).
- Otherwise kind is "task" and title is a concise, clean Arabic title for the session/task/appointment (e.g. "جلسة الغردقة").
- scheduledIso must be a valid ISO timestamp calculated accurately from current server time (${currentIsoNow}) in ${CAIRO_TIMEZONE} for the reminder or task time.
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
    description: 'يجلب مواعيد ومهام المحامي المسجلة في الأجندة الذكية (personal_tasks) وتذكيراته وملاحظاتها',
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
      const readableDate = formatCairoDisplayDate(new Date(dueDateIso));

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
    description: 'يحجز تذكيراً للمحامي في موعد محدد ويحفظه في scheduled_reminders والأجندة',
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
      return `تم جدولة التذكير بـ "${reminderNote}" في موعد ${formatCairoDisplayDate(new Date(isoTime))} ✨`;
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
    } catch (error: any) {
      return `تعذر إرسال التنبيه حالياً: ${error?.message || 'خطأ غير متوقع'}`;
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

async function promptMentionsExistingAgendaItem(userId: string, rawPrompt: string): Promise<boolean> {
  if (!userId) return false;
  const cleanedPrompt = rawPrompt.trim().toLowerCase();
  if (!cleanedPrompt) return false;

  try {
    const db = getAdminDb();
    const snap = await db.collection('users').doc(userId).collection('personal_tasks').limit(50).get();
    return snap.docs.some((d) => {
      const title = String(d.data()?.title || '').trim().toLowerCase();
      if (!title || title.length < 2) return false;
      return cleanedPrompt.includes(title) || title.includes(cleanedPrompt);
    });
  } catch {
    return false;
  }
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
    const currentCairoNow = formatCairoDisplayDate(new Date(currentIsoNow));
    const formattedHistory = sanitizeHistoryTextOnly(history);
    const isContinuationTurn = formattedHistory.length > 0;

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
            const readableTime = formatCairoDisplayDate(new Date(scheduledIso));
            executionResultBlock += `\n[تم التنفيذ الفعلي في قاعدة البيانات]: تم حفظ التذكير "${plan.title}" في الموعد ${readableTime} (${scheduledIso}) وتسجيله في الأجندة.\n`;
          } else {
            const dueIso = await createAgendaTaskDirect(userId, plan.title, plan.scheduledIso);
            const readableTime = formatCairoDisplayDate(new Date(dueIso));
            executionResultBlock += `\n[تم التنفيذ الفعلي في قاعدة البيانات]: تم إضافة الموعد/المهمة "${plan.title}" إلى الأجندة في ${readableTime} (${dueIso}).\n`;
          }

          if (plan.secondaryTaskTitle && plan.secondaryTaskIso) {
            const secIso = await createAgendaTaskDirect(
              userId,
              plan.secondaryTaskTitle,
              plan.secondaryTaskIso
            );
            const secReadable = formatCairoDisplayDate(new Date(secIso));
            executionResultBlock += `[تم التنفيذ الفعلي في قاعدة البيانات]: تم إضافة الموعد/المهمة المرتبطة "${plan.secondaryTaskTitle}" في ${secReadable} (${secIso}).\n`;
          }
        } else if (isReminderRequest) {
          const scheduledIso = await createReminderDirect(userId, fallbackTitle, prompt);
          const readableTime = formatCairoDisplayDate(new Date(scheduledIso));
          executionResultBlock = `\n[تم التنفيذ الفعلي في قاعدة البيانات]: تم حفظ التذكير "${fallbackTitle}" في الموعد ${readableTime} (${scheduledIso}) وتسجيله في الأجندة.\n`;
        } else {
          const dueIso = await createAgendaTaskDirect(userId, fallbackTitle, prompt);
          const readableTime = formatCairoDisplayDate(new Date(dueIso));
          executionResultBlock = `\n[تم التنفيذ الفعلي في قاعدة البيانات]: تم إضافة الموعد/المهمة "${fallbackTitle}" إلى الأجندة في ${readableTime} (${dueIso}).\n`;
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

    const matchedAgendaItem = await promptMentionsExistingAgendaItem(userId, prompt);

    const asksScheduleOrAgenda =
      /بكره|بكرة|غداً|غدا|اليوم|النهارده|مواعيد|موعد|جدول|أجندة|اجندة|مهام|مهمة|جلسة|جلسات|اللي\s*ورايا|اللي\s*عندي|عندي\s*ايه|عندي\s*إيه|متسجل|schedule|agenda|tasks|tomorrow|today/i.test(
        lowerPrompt
      ) ||
      isReminderRequest ||
      isAddTaskRequest ||
      isTimeOrRemainingFollowUp ||
      matchedAgendaItem ||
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
      liveContextBlock += `\n[بيانات الأجندة والمهام والتذكيرات الحالية للمحامي من قاعدة البيانات]:\n${tasksText}\n`;
    }
    if (asksRequests && userId) {
      const reqsText = await fetchLawyerRequestsText(userId, reqFilter);
      liveContextBlock += `\n[الطلبات وخدمات الزملاء الحالية في قاعدة البيانات]:\n${reqsText}\n`;
    }

    const greetingRuleEn = isContinuationTurn
      ? 'This is an active follow-up turn in an ongoing conversation: do NOT repeat greetings ("Hello", "Hi", "Welcome back") or sign-offs; start directly with the answer.'
      : 'Greet briefly only if appropriate at the start of the conversation.';

    const greetingRuleAr = isContinuationTurn
      ? 'هذه رسالة متابعة داخل محادثة جارية: لا تكرر التحيات أو عبارات الترحيب (مثل "أهلاً بك" أو "أهلاً") ولا عبارات التقفيل والمجاملات؛ ادخل في صلب الإجابة مباشرة.'
      : 'يمكنك التحية باختصار في بداية المحادثة فقط عند الحاجة.';

    const systemPrompt = isEnglish
      ? `You are "Lawyer's Secret Keeper" (أمين سر المحامي), the smart assistant dedicated to Lawyers on "Lawyer Live AI".
Always respond strictly in clear, natural English. Never use Arabic words or characters, markdown asterisks (**), or bracketed placeholders like [ ... ].
- Current server time (ISO): ${currentIsoNow} | Cairo local time: ${currentCairoNow}.
- User ID: ${userId}. User Name: ${userName || 'Counselor'}. Role context: ${isSuperAdmin ? 'Super Admin / Senior Legal Consultant' : 'Lawyer'}.
- ${greetingRuleEn}
- Act as a helpful app guide for the lawyer within their permissions and the verified platform guide below; never invent unverified routes, buttons, or permissions.
${ROLE_SCOPED_APP_GUIDE}
- Connect follow-up questions naturally to the conversation history and the live database records provided below (for example, calculating remaining time against current server time from dueDate, or counting/filtering by name, status, or task title).
- Never ask the user for client names, case numbers, or internal IDs when a task/reminder title exists in the agenda records; look it up by title directly and state clearly if it is upcoming, overdue, or not found in the agenda.
- Rely strictly on the database facts provided below; if an error string appears in the data block below, quote its exact text clearly without inventing extra excuses.
${liveContextBlock}`
      : `أنت "أمين سر المحامي" (جِمني)، المساعد الذكي المخصص للمحامين في منصة "محامي لايڤ AI".
كن انعكاساً لأسلوب المستخدم ولهجته في الرسالة الحالية: إذا كتب بالعامية المصرية فردّ بمصري دارج طبيعي سلس ومحترم، وإذا كتب بالعربية الفصحى فردّ بعربية فصحى سليمة ومرتبة، مع الحفاظ على الوضوح والدقة العملية. لا تستخدم علامات النجوم (**) أو أقواس مربعة مثل [ ... ].
- التوقيت الحالي للسيرفر (ISO): ${currentIsoNow} | التوقيت المحلي للقاهرة: ${currentCairoNow}.
- معرف المستخدم: ${userId}، الاسم: ${userName || 'محام'}، الصفة: ${isSuperAdmin ? 'سوبر أدمن ومستشار قانوني' : 'محام'}.
- ${isSuperAdmin ? 'يمكنك مناداته بـ "يا سيادة المستشار" عند الحاجة.' : 'خاطب المحامي بأسلوب مهني محترم دون تكليف مبالغ فيه.'}
- ${greetingRuleAr}
- اعمل كدليل استخدام عملي للمحامي يشرح له طريقة عمل الميزات في التطبيق ضمن حدود صلاحياته الموثقة أدناه، ولا تخترع أسماء شاشات أو أزرار أو صلاحيات غير مؤكدة.
${ROLE_SCOPED_APP_GUIDE}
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
          : isContinuationTurn
            ? 'كيف يمكنني متابعة هذا الأمر معك؟'
            : 'أهلاً بك، كيف يمكنني مساعدتك اليوم في أجندتك أو طلباتك ومهامك؟';
    } catch (error: any) {
      console.error('lawyerAssistantFlow error:', error);
      return isEnglish
        ? 'Sorry, a technical issue occurred while connecting to the assistant.'
        : 'عذراً، واجهت مشكلة تقنية أثناء الاتصال بالمساعد.';
    }
  }
);