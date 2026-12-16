'use server';

import { ai } from '@/ai/genkit';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import * as admin from 'firebase-admin';

const SUPER_ADMIN_ID = 'XHRJQedcrcVNpSHGCwUWiCwlQdq2';

function assertSuperAdmin(userId: string): void {
  if (!userId || userId !== SUPER_ADMIN_ID) {
    throw new Error('صلاحية مساعد المستشار والإدارة الشاملة على قاعدة البيانات مقتصرة على السوبر أدمن فقط.');
  }
}

function getServiceAccountEnvDiag(): string {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) return 'env=MISSING';
  const trimmed = raw.trim();
  const firstChar = trimmed.length > 0 ? trimmed[0] : 'EMPTY';
  return `env=PRESENT(len=${trimmed.length}, firstChar=${JSON.stringify(firstChar)})`;
}

function parseDateSafe(val: any): Date | null {
  if (!val) return null;
  if (typeof val?.toDate === 'function') {
    const d = val.toDate();
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof val?._seconds === 'number') {
    const d = new Date(val._seconds * 1000);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof val?.seconds === 'number') {
    const d = new Date(val.seconds * 1000);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(String(val));
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatCairoTimestamp(dateObj: Date | null): string {
  if (!dateObj) return 'غير مسجل';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
    timeZoneName: 'short',
  }).format(dateObj);
}

function isSameCairoDay(dateObj: Date | null, referenceNow: Date): boolean {
  if (!dateObj) return false;
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(dateObj) === fmt.format(referenceNow);
}

function normalizeArabicOrEnglishText(str: string): string {
  return String(str || '')
    .toLowerCase()
    .replace(/[أإآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/3/g, 'ع')
    .replace(/2/g, 'ا')
    .replace(/7/g, 'ح')
    .replace(/5/g, 'خ')
    .replace(/9/g, 'ص')
    .replace(/[^a-z0-9\u0600-\u06FF\s@._-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatUserDocDetails(u: Record<string, any>): string {
  const safeEntries = Object.entries(u)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => {
      if (v && typeof v === 'object') {
        if (typeof v.toDate === 'function') return `${k}: ${v.toDate().toISOString()}`;
        if (typeof v._seconds === 'number') return `${k}: ${new Date(v._seconds * 1000).toISOString()}`;
        return `${k}: ${JSON.stringify(v)}`;
      }
      return `${k}: ${String(v)}`;
    });
  return safeEntries.join(' | ');
}

function extractCachedEntityFromPrompt(rawPrompt: string): { docId?: string; email?: string } {
  const blockMatch = rawPrompt.match(/\[LAST_FOCUSED_ENTITY_FROM_CACHE:\s*([^\]]+)\]/i);
  if (!blockMatch) return {};
  const inner = blockMatch[1];
  const docId = inner.match(/docId=([A-Za-z0-9_-]+)/)?.[1];
  const email = inner.match(/email=([^\s,\]]+)/)?.[1];
  return { docId, email };
}

function extractEntityFromHistory(
  formattedHistory: { role: 'user' | 'model'; content: [{ text: string }] }[],
  allUsers: Record<string, any>[]
): Record<string, any> | null {
  const reversed = [...formattedHistory].reverse();
  for (const msg of reversed) {
    const txt = msg.content?.[0]?.text || '';
    const emailMatch = txt.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    if (emailMatch) {
      const foundByEmail = allUsers.find(
        (u) => String(u.email || '').toLowerCase() === emailMatch[0].toLowerCase()
      );
      if (foundByEmail) return foundByEmail;
    }
    const uidMatches = txt.match(/\b[A-Za-z0-9]{20,36}\b/g) || [];
    for (const candidateId of uidMatches) {
      if (candidateId === SUPER_ADMIN_ID) continue;
      const foundById = allUsers.find((u) => u.id === candidateId);
      if (foundById) return foundById;
    }
  }
  return null;
}

async function scanUserCrossCollections(
  db: FirebaseFirestore.Firestore,
  targetUser: Record<string, any>,
  allUsersMap: Map<string, Record<string, any>>
): Promise<string> {
  const uid = String(targetUser.id || '').trim();
  const email = String(targetUser.email || '').toLowerCase().trim();
  const phone = String(targetUser.phoneNumber || '').trim();

  const matchesTargetUser = (docData: Record<string, any>): boolean => {
    const idFields = [
      docData.userId,
      docData.clientId,
      docData.requesterId,
      docData.lawyerId,
      docData.assignedLawyerId,
      docData.senderId,
      docData.receiverId,
      docData.uid,
    ]
      .filter(Boolean)
      .map((x) => String(x).trim());

    if (uid && idFields.includes(uid)) return true;

    const strVal = JSON.stringify(docData).toLowerCase();
    if (email && strVal.includes(email)) return true;
    if (phone && phone.length >= 7 && strVal.includes(phone)) return true;
    return false;
  };

  const resolveUserLabel = (idVal?: string): string => {
    if (!idVal) return 'غير محدد';
    const found = allUsersMap.get(String(idVal));
    if (!found) return String(idVal);
    const fullName =
      `${found.firstName || ''} ${found.lastName || ''}`.trim() ||
      found.name ||
      found.displayName ||
      found.email ||
      found.id;
    return `${fullName} (${found.id})`;
  };

  const collectionsToScan = [
    'consultation_requests',
    'emergency_lawyer',
    'colleague_requests',
    'wallet_topups',
    'transactions',
    'payout_requests',
    'payment_methods',
    'messages',
    'notifications',
    'ratings',
    'lawyer_profiles',
  ];

  const findings: string[] = [];

  for (const colName of collectionsToScan) {
    try {
      const snap = await db.collection(colName).limit(100).get();
      if (snap.empty) continue;

      const matchedDocs = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() || {}) }) as Record<string, any>)
        .filter((d) => matchesTargetUser(d));

      if (matchedDocs.length === 0) continue;

      for (const item of matchedDocs.slice(0, 10)) {
        const dt =
          parseDateSafe(item.createdAt) ||
          parseDateSafe(item.timestamp) ||
          parseDateSafe(item.updatedAt);
        const dtStr = dt ? formatCairoTimestamp(dt) : 'بدون تاريخ';

        if (colName === 'consultation_requests') {
          const biddersCount = Array.isArray(item.bidders) ? item.bidders.length : 0;
          const lawyerInfo = item.assignedLawyerId
            ? `المحامي المسند: ${resolveUserLabel(item.assignedLawyerId)}`
            : biddersCount > 0
              ? `عدد عروض المحامين: ${biddersCount}`
              : 'لم يتم إسناده لمحامٍ بعد';
          findings.push(
            `[${colName}/${item.id}] طلب استشارة | الحالة: ${item.status || 'غير محدد'} | الموضوع: ${item.subject || item.title || 'بدون عنوان'} | القيمة/العرض: ${item.price ?? item.budget ?? item.amount ?? 'غير محدد'} | ${lawyerInfo} | التاريخ: ${dtStr}`
          );
        } else if (colName === 'emergency_lawyer') {
          const biddersCount = Array.isArray(item.bidders) ? item.bidders.length : 0;
          const lawyerInfo = item.assignedLawyerId
            ? `المحامي المسند: ${resolveUserLabel(item.assignedLawyerId)}`
            : biddersCount > 0
              ? `عدد عروض المحامين: ${biddersCount}`
              : 'لم يرد/يُسنَد لمحامٍ بعد';
          findings.push(
            `[${colName}/${item.id}] طلب طوارئ | الحالة: ${item.status || 'غير محدد'} | الوصف: ${item.situationDescription || item.description || 'بلاغ طوارئ'} | القيمة: ${item.price ?? item.amount ?? 'غير محدد'} | ${lawyerInfo} | التاريخ: ${dtStr}`
          );
        } else if (colName === 'colleague_requests') {
          findings.push(
            `[${colName}/${item.id}] خدمة زميل | النوع: ${item.type || item.serviceType || 'خدمة'} | الحالة: ${item.status || 'غير محدد'} | الطالب: ${resolveUserLabel(item.requesterId)} | المنفذ/المسند: ${resolveUserLabel(item.assignedLawyerId)} | التاريخ: ${dtStr}`
          );
        } else if (colName === 'wallet_topups' || colName === 'transactions' || colName === 'payout_requests') {
          const amt = item.amount ?? item.value ?? item.price ?? item.total ?? 'غير محدد';
          findings.push(
            `[${colName}/${item.id}] معاملة مالية/رصيد | النوع: ${item.type || colName} | المبلغ: ${amt} | الحالة: ${item.status || 'غير محدد'} | التاريخ: ${dtStr}`
          );
        } else {
          const summaryObj = Object.fromEntries(
            Object.entries(item)
              .filter(([k]) => k !== 'id')
              .slice(0, 8)
              .map(([k, v]) => {
                if (v && typeof v === 'object') {
                  if (typeof v.toDate === 'function') return [k, v.toDate().toISOString()];
                  if (typeof v._seconds === 'number') return [k, new Date(v._seconds * 1000).toISOString()];
                  return [k, JSON.stringify(v)];
                }
                return [k, v];
              })
          );
          findings.push(`[${colName}/${item.id}] التاريخ: ${dtStr} | البيانات: ${JSON.stringify(summaryObj)}`);
        }
      }
    } catch {
      // تجاهل الكوليكشن غير المتاح أو الفارغ
    }
  }

  if (findings.length === 0) {
    return `[فحص الجداول الأخرى للمستخدم ${uid} (${email || 'بدون إيميل'})]: لا توجد مستندات مرتبطة بهذا المستخدم في (consultation_requests, emergency_lawyer, colleague_requests, wallet_topups, transactions, payout_requests, payment_methods, messages, notifications, ratings, lawyer_profiles).`;
  }

  return `[سجل نشاط المستخدم ${uid} (${email || 'بدون إيميل'}) عبر كافة الجداول]:\n${findings.join('\n')}`;
}

async function discoverCollectionFields(
  db: FirebaseFirestore.Firestore,
  collectionName: string,
  sampleDoc?: Record<string, any> | null
): Promise<string[]> {
  const keys = new Set<string>();
  if (sampleDoc && typeof sampleDoc === 'object') {
    Object.keys(sampleDoc).forEach((k) => keys.add(k));
  }
  try {
    const snap = await db.collection(collectionName).limit(8).get();
    snap.docs.forEach((d) => {
      const data = d.data() || {};
      Object.keys(data).forEach((k) => keys.add(k));
    });
  } catch {
    // تجاهل
  }
  return Array.from(keys);
}

async function executeSuperAdminWriteAction(
  userId: string,
  userQuery: string,
  formattedHistory: { role: 'user' | 'model'; content: [{ text: string }] }[],
  cachedEntity: { docId?: string; email?: string }
): Promise<string> {
  assertSuperAdmin(userId);

  const isFollowUpConfirmOrValue =
    /^(?:تمام|نفذ|نفّذ|اعملها|اعمله|موافق|اه|أيوه|ايوه|نعم|خلاص|حط|خليها|خليه|اجعلها|اجعله|confirm|yes|do it|apply)\b/i.test(
      userQuery.trim()
    );

  const isWriteIntent =
    /بلوك|بلوكد|blocked|block|حظر|احظر|وقف|أوقف|ايقاف|إيقاف|الغاء\s*الحظر|فك\s*الحظر|تفعيل|فعل|فعّل|اكتف|نشط|active|عدل|تعديل|غير|غيّر|تغيير|زود|نقص|ارفع|احذف|حذف|امسح|حقل|مرتب|اجر|أجر|سعر|رصيد|محفظة|تخصص|صلاحية|ادمن|أدمن|update|set|delete|activate|unblock|change|edit/i.test(
      userQuery
    ) || isFollowUpConfirmOrValue;

  if (!isWriteIntent) return '';

  try {
    const db = getAdminDb();
    const usersSnap = await db.collection('users').get();
    const allUsers = usersSnap.docs.map((d) => ({ id: d.id, ...(d.data() || {}) })) as Record<
      string,
      any
    >[];

    const historyText = formattedHistory
      .slice(-8)
      .map((m) => `${m.role}: ${m.content?.[0]?.text || ''}`)
      .join('\n');

    const cachedHintText =
      cachedEntity.docId || cachedEntity.email
        ? `Last focused entity in chat cache: docId="${cachedEntity.docId || ''}", email="${cachedEntity.email || ''}".`
        : 'No cached entity.';

    const locateRes = await ai.generate({
      model: 'googleai/gemini-3.6-flash',
      prompt: `Identify whether the Super Admin is asking to MODIFY/WRITE/DELETE a Firestore document (NOT just asking a read-only question about a field like "what is his balance?" or "is he blocked?").
${cachedHintText}
Recent conversation:
${historyText}
Latest user message: "${userQuery}"

Return ONLY valid JSON:
{
  "isActualWriteOrEditRequest": true | false,
  "collectionPath": "users",
  "targetDocId": "exact doc id if known or from cache or null",
  "targetSearchTerm": "name, email, phone, or nationalId if doc id not known or null"
}`,
      config: { temperature: 0 },
    } as any);

    const locateRaw = typeof locateRes?.text === 'string' ? locateRes.text.trim() : '';
    const locateMatch = locateRaw.match(/\{[\s\S]*\}/);
    if (!locateMatch) return '';

    const locateSpec = JSON.parse(locateMatch[0]);
    if (!locateSpec.isActualWriteOrEditRequest) return '';

    const colName = String(locateSpec.collectionPath || 'users').trim();
    let targetDocRef: FirebaseFirestore.DocumentReference | null = null;
    let currentData: Record<string, any> | null = null;
    let targetDocIdFound = '';

    const candidateDocId = locateSpec.targetDocId || cachedEntity.docId || '';
    if (candidateDocId) {
      const directSnap = await db.collection(colName).doc(String(candidateDocId).trim()).get();
      if (directSnap.exists) {
        targetDocRef = directSnap.ref;
        targetDocIdFound = directSnap.id;
        currentData = directSnap.data() || {};
      }
    }

    if (!targetDocRef && colName === 'users') {
      const searchNeedle = locateSpec.targetSearchTerm || cachedEntity.email || '';
      if (searchNeedle) {
        const needle = normalizeArabicOrEnglishText(String(searchNeedle));
        const matched = allUsers.find((u) => {
          const hay = normalizeArabicOrEnglishText(
            `${u.id || ''} ${u.firstName || ''} ${u.lastName || ''} ${u.name || ''} ${u.displayName || ''} ${u.email || ''} ${u.phoneNumber || ''} ${u.nationalId || ''}`
          );
          return needle.split(' ').filter(Boolean).every((part) => hay.includes(part));
        });
        if (matched) {
          targetDocRef = db.collection(colName).doc(matched.id);
          targetDocIdFound = matched.id;
          currentData = matched;
        }
      }
    }

    const discoveredSchemaFields = await discoverCollectionFields(db, colName, currentData);

    if (!targetDocRef || !currentData) {
      return `[استكشاف الحقول قبل التنفيذ - كوليكشن ${colName}]: لم يتم تحديد المستند المستهدف بعد. الحقول المتاحة في ${colName} هي: (${discoveredSchemaFields.join(', ')}). اطلب من المستشار تحديد الشخص أو رقم المستند ثم القيمة المطلوبة.`;
    }

    const fieldPlannerRes = await ai.generate({
      model: 'googleai/gemini-3.6-flash',
      prompt: `You are an autonomous schema-aware Firestore assistant for the Super Admin.
Target document path: ${colName}/${targetDocIdFound}
Actual existing fields & current values in this document:
${JSON.stringify(currentData)}

All known fields in collection "${colName}":
${JSON.stringify(discoveredSchemaFields)}

Recent conversation:
${historyText}
Latest Super Admin message: "${userQuery}"

Analyze what the Super Admin wants to change:
1. Map their natural language request (even if they didn't name the exact field, e.g., "وقف حسابه" -> accountStatus="blocked", "فعّل حسابه" -> accountStatus="active", "مرتبه/سعر الساعة" -> hourlyRate, "حالة المرتب" -> salaryStatus, "نوع الحساب" -> userType, "التخصص" -> specialization, etc.) to the EXACT existing field name(s) in this document.
2. Check if the new value is clear and unambiguous from the conversation, OR if the value/field is still missing/ambiguous and needs clarification from the Super Admin in chat first.
3. NEVER invent new fields like "isBlocked" or "isActive" unless they already exist in currentData or the user explicitly typed their exact English field name.

Return ONLY valid JSON:
{
  "status": "ready_to_execute" | "needs_clarification",
  "missingInfoQuestionAr": "If status is needs_clarification, write a helpful Arabic message listing the matching field name(s), their current values in this document, and asking the Super Admin for the exact new value or confirmation.",
  "proposedUpdates": {
    "exactExistingFieldName": "typed value (string, number, or boolean)"
  }
}`,
      config: { temperature: 0.1 },
    } as any);

    const plannerRaw = typeof fieldPlannerRes?.text === 'string' ? fieldPlannerRes.text.trim() : '';
    const plannerMatch = plannerRaw.match(/\{[\s\S]*\}/);
    if (!plannerMatch) {
      return `[استكشاف الحقول في ${colName}/${targetDocIdFound}]: الحقول الحالية في المستند هي: ${formatUserDocDetails(currentData)}.`;
    }

    const plan = JSON.parse(plannerMatch[0]);

    if (plan.status === 'needs_clarification' || !plan.proposedUpdates || Object.keys(plan.proposedUpdates).length === 0) {
      return `[مطلوب استكمال البيانات من السوبر أدمن قبل التنفيذ على ${colName}/${targetDocIdFound}]:
- بيانات المستند الحالية: ${formatUserDocDetails(currentData)}
- التوجيه للرد على المستشار: ${plan.missingInfoQuestionAr || 'حدد اسم الحقل أو القيمة الجديدة المطلوب تطبيقها على هذا المستند.'}`;
    }

    const explicitMentionIsBlocked = /\bisblocked\b/i.test(`${historyText} ${userQuery}`);
    const explicitMentionIsActive = /\bisactive\b/i.test(`${historyText} ${userQuery}`);

    const payloadToApply: Record<string, any> = {};
    for (const [fieldKey, fieldVal] of Object.entries(plan.proposedUpdates)) {
      if (fieldVal === null || fieldVal === undefined) continue;
      if (
        fieldKey === 'isBlocked' &&
        !explicitMentionIsBlocked &&
        !Object.prototype.hasOwnProperty.call(currentData, 'isBlocked')
      ) {
        continue;
      }
      if (
        fieldKey === 'isActive' &&
        !explicitMentionIsActive &&
        !Object.prototype.hasOwnProperty.call(currentData, 'isActive')
      ) {
        continue;
      }
      payloadToApply[fieldKey] = fieldVal;
    }

    if (Object.keys(payloadToApply).length === 0) {
      return `[لم يتم التنفيذ]: لم يتم العثور على حقول صالحة للتحديث على ${colName}/${targetDocIdFound}. الحقول المتاحة: ${Object.keys(currentData).join(', ')}.`;
    }

    payloadToApply.updatedAt = admin.firestore.FieldValue.serverTimestamp();
    await targetDocRef.update(payloadToApply);

    const verifySnap = await targetDocRef.get();
    const verifiedData = verifySnap.data() || {};

    return `[تم التنفيذ الفعلي والتحقق من قاعدة البيانات]: تم تعديل المستند ${colName}/${targetDocIdFound} بنجاح.
- الحقول التي تم تحديثها فعلياً: ${JSON.stringify(payloadToApply)}
- بيانات المستند المؤكدة بعد التحديث: ${formatUserDocDetails(verifiedData)}`;
  } catch (error: any) {
    return `[خطأ فعلي أثناء قراءة/كتابة قاعدة البيانات]: ${error?.message || String(error)}`;
  }
}

async function runSuperAdminDatabaseEngine(
  userId: string,
  userQuery: string,
  formattedHistory: { role: 'user' | 'model'; content: [{ text: string }] }[],
  currentIsoNow: string,
  cachedEntity: { docId?: string; email?: string }
): Promise<string> {
  assertSuperAdmin(userId);
  try {
    const db = getAdminDb();
    const nowDate = new Date(currentIsoNow);
    const reportLines: string[] = [];

    const usersSnap = await db.collection('users').get();
    const allUsers = usersSnap.docs.map((d) => ({ id: d.id, ...(d.data() || {}) })) as Record<
      string,
      any
    >[];

    const allUsersMap = new Map<string, Record<string, any>>();
    allUsers.forEach((u) => allUsersMap.set(u.id, u));

    const lawyers = allUsers.filter((u) => {
      const t = String(u.userType || u.role || u.type || '').toLowerCase();
      return t === 'lawyer';
    });

    const clients = allUsers.filter((u) => {
      const t = String(u.userType || u.role || u.type || '').toLowerCase();
      return t === 'client' || t === 'customer';
    });

    const admins = allUsers.filter((u) => {
      const t = String(u.userType || u.role || u.type || '').toLowerCase();
      return t === 'admin' || t === 'super_admin' || t === 'superadmin';
    });

    const activeLawyers = lawyers.filter((u) => {
      const st = String(u.accountStatus || u.status || '').toLowerCase();
      return st === 'active' || st === 'approved' || st === 'verified' || st === 'enabled';
    });

    let totalWalletBalance = 0;
    const walletBreakdown: string[] = [];
    lawyers.forEach((u) => {
      const bal =
        Number(u.walletBalance ?? u.wallet ?? u.balance ?? u.credits ?? 0) || 0;
      totalWalletBalance += bal;
    });

    try {
      const walletsSnap = await db.collection('wallets').get();
      if (!walletsSnap.empty) {
        let dedicatedWalletsTotal = 0;
        walletsSnap.docs.forEach((wd) => {
          const wData = wd.data() || {};
          const amt = Number(wData.balance ?? wData.amount ?? wData.currentBalance ?? 0) || 0;
          dedicatedWalletsTotal += amt;
        });
        walletBreakdown.push(`إجمالي أرصدة كوليكشن wallets: ${dedicatedWalletsTotal}`);
      }
    } catch {
      // تجاهل إذا لم يكن الكوليكشن موجوداً
    }

    if (totalWalletBalance > 0 || walletBreakdown.length === 0) {
      walletBreakdown.push(`مجموع أرصدة المحافظ المسجلة على حسابات المحامين: ${totalWalletBalance}`);
    }

    reportLines.push(
      `[إحصائيات قاعدة البيانات users]: إجمالي المستندات = ${allUsers.length} | عدد المحامين = ${lawyers.length} | المحامين النشطين (حسب accountStatus) = ${activeLawyers.length} | عدد العملاء = ${clients.length} | عدد الأدمنز = ${admins.length} | ${walletBreakdown.join(' | ')}.`
    );

    const sortByCreatedAtDesc = (list: Record<string, any>[]) =>
      [...list].sort((a, b) => {
        const da = parseDateSafe(a.createdAt)?.getTime() ?? 0;
        const dbTime = parseDateSafe(b.createdAt)?.getTime() ?? 0;
        return dbTime - da;
      });

    const latestClients = sortByCreatedAtDesc(clients).slice(0, 10);
    if (latestClients.length > 0) {
      reportLines.push(
        `[أحدث العملاء المسجلين مرتبين حسب createdAt من الأحدث للأقدم]:\n${latestClients
          .map((c, idx) => {
            const nm =
              `${c.firstName || ''} ${c.lastName || ''}`.trim() ||
              c.name ||
              c.displayName ||
              'بدون اسم';
            const dt = parseDateSafe(c.createdAt);
            return `${idx + 1}. الاسم: ${nm} | البريد: ${c.email || 'بدون إيميل'} | accountStatus: ${c.accountStatus || c.status || 'غير محدد'} | createdAt: ${formatCairoTimestamp(dt)} | ID: ${c.id}`;
          })
          .join('\n')}`
      );
    }

    const latestAllUsers = sortByCreatedAtDesc(allUsers).slice(0, 12);
    if (latestAllUsers.length > 0) {
      reportLines.push(
        `[أحدث المستخدمين المسجلين إجمالاً مرتبين حسب createdAt من الأحدث للأقدم]:\n${latestAllUsers
          .map((u, idx) => {
            const nm =
              `${u.firstName || ''} ${u.lastName || ''}`.trim() ||
              u.name ||
              u.displayName ||
              'بدون اسم';
            const dt = parseDateSafe(u.createdAt);
            return `${idx + 1}. الاسم: ${nm} | النوع: ${u.userType || u.role || 'غير محدد'} | البريد: ${u.email || 'بدون إيميل'} | accountStatus: ${u.accountStatus || u.status || 'غير محدد'} | createdAt: ${formatCairoTimestamp(dt)} | ID: ${u.id}`;
          })
          .join('\n')}`
      );
    }

    let activeFocusUser: Record<string, any> | null = null;
    if (cachedEntity.docId) {
      activeFocusUser = allUsers.find((u) => u.id === cachedEntity.docId) || null;
    }
    if (!activeFocusUser && cachedEntity.email) {
      activeFocusUser =
        allUsers.find((u) => String(u.email || '').toLowerCase() === cachedEntity.email!.toLowerCase()) ||
        null;
    }
    if (!activeFocusUser) {
      activeFocusUser = extractEntityFromHistory(formattedHistory, allUsers);
    }

    if (activeFocusUser) {
      reportLines.push(
        `[المستند النشط حالياً في سياق المحادثة]: ${formatUserDocDetails(activeFocusUser)}`
      );
    }

    if (admins.length > 0) {
      reportLines.push(
        `[قائمة الأدمنز]: ${admins
          .map((a) => {
            const nm =
              `${a.firstName || ''} ${a.lastName || ''}`.trim() ||
              a.name ||
              a.displayName ||
              a.email ||
              a.id;
            return `${nm} (النوع: ${a.userType || a.role}، accountStatus: ${a.accountStatus || a.status || 'غير محدد'}، المعرف: ${a.id})`;
          })
          .join(' ; ')}`
      );
    }

    const stopWords = new Set([
      'في', 'فيه', 'كام', 'كم', 'ادمن', 'أدمن', 'محامي', 'محامى', 'اسمه', 'اسم', 'عايز',
      'تفاصيله', 'تفاصيل', 'دور', 'تاني', 'ثاني', 'تقريب', 'عربي', 'او', 'أو', 'اتجليزي',
      'انجليزي', 'طب', 'اه', 'هل', 'عن', 'على', 'فيها', 'حاجه', 'حاجة', 'موجود', 'موجودة',
      'حساب', 'حسابه', 'حسابها', 'ايميل', 'بريد', 'رقم', 'قومي', 'الاخبار', 'اخباره', 'ايه',
      'الشغل', 'مع', 'زمايله', 'العملاء', 'عميل', 'تقييمه', 'تقييم', 'بلاغ', 'بلاغات', 'النهارده',
      'اليوم', 'ردوا', 'عليه', 'تحب', 'ندور', 'معين', 'بلوك', 'بلوكد', 'حظر', 'وقف', 'أوقف',
      'اعمل', 'اللي', 'انت', 'بعتها', 'فعل', 'تفعيل', 'سامحتها', 'خلاص', 'عدل', 'غير', 'فوق',
      'عندك', 'مهو', 'اخر', 'آخر', 'واحد', 'فيهم', 'سجل', 'امتى', 'إمتى', 'مين', 'طلب', 'طلّب',
      'عمل', 'ساعة', 'من', 'دخل', 'مدخل', 'شحن', 'رصيد', 'دفع',
      'user', 'admin', 'lawyer', 'find', 'search', 'check', 'email', 'name', 'about'
    ]);

    const queryTokens = normalizeArabicOrEnglishText(userQuery)
      .split(' ')
      .map((tok) => tok.trim())
      .filter((tok) => tok.length >= 2 && !stopWords.has(tok));

    const isActivityOrFollowUpQuery =
      /طلب|طلّب|عمل|شحن|رصيد|دفع|معامل|استشار|طوارئ|زميل|نشاط|من\s*ساعة\s*مدخل|من\s*ساعة\s*ما\s*دخل|دور\s*تاني|تقريب|عربي\s*او\s*اتجليزي|باسم|اسمه|ايميل|email|بلوك|حظر|وقف|حسابه|حسابها|فعل|تفعيل/i.test(
        userQuery
      );

    let searchTokens = [...queryTokens];
    if (searchTokens.length === 0 && isActivityOrFollowUpQuery && formattedHistory.length > 0) {
      const prevCombined = formattedHistory
        .slice(-4)
        .map((m) => normalizeArabicOrEnglishText(m.content?.[0]?.text || ''))
        .join(' ');
      const prevToks = prevCombined
        .split(' ')
        .filter((t) => t.length >= 3 && !stopWords.has(t));
      searchTokens = prevToks;
    }

    let matchedTopUsers: Record<string, any>[] = [];

    if (searchTokens.length > 0) {
      const scoredUsers = allUsers
        .map((u) => {
          const rawHaystack = [
            u.id,
            u.firstName,
            u.lastName,
            u.name,
            u.displayName,
            u.email,
            u.phoneNumber,
            u.nationalId,
            u.userType,
            u.role,
          ]
            .filter(Boolean)
            .join(' ');

          const normHaystack = normalizeArabicOrEnglishText(rawHaystack);
          const lowerRaw = rawHaystack.toLowerCase();

          let score = 0;
          for (const tok of searchTokens) {
            if (normHaystack.includes(tok) || lowerRaw.includes(tok)) {
              score += 2;
            } else if (tok.length >= 4) {
              const prefix = tok.slice(0, Math.max(3, tok.length - 2));
              if (normHaystack.includes(prefix) || lowerRaw.includes(prefix)) {
                score += 1;
              }
            }
          }

          return { user: u, score };
        })
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score);

      if (scoredUsers.length > 0) {
        matchedTopUsers = scoredUsers.slice(0, 3).map((x) => x.user);
        const matchedDetails = scoredUsers.slice(0, 5).map(({ user: matchedDoc, score }) => {
          return `مستند مطابق (درجة تطابق=${score}): ${formatUserDocDetails(matchedDoc)}`;
        });
        reportLines.push(`[نتائج البحث المباشر في users]:\n${matchedDetails.join('\n')}`);
      } else {
        const quickDirectory = allUsers.slice(0, 45).map((u) => {
          const nm =
            `${u.firstName || ''} ${u.lastName || ''}`.trim() ||
            u.name ||
            u.displayName ||
            'بدون اسم';
          const dt = parseDateSafe(u.createdAt);
          return `${nm} | ${u.email || 'بدون إيميل'} | ${u.userType || u.role || 'غير محدد'} | accountStatus=${u.accountStatus || 'غير محدد'} | createdAt=${formatCairoTimestamp(dt)} | ${u.id}`;
        });
        reportLines.push(
          `[لم يتم العثور على تطابق حرفي للكلمات "${searchTokens.join(', ')}" — هذا دليل المستخدمين الفعلي في users لتدقيق الأسماء والإيميلات والمعرفات]:\n${quickDirectory.join('\n')}`
        );
      }
    }

    const usersToInspectAcrossCollections: Record<string, any>[] = [];
    if (matchedTopUsers.length > 0) {
      usersToInspectAcrossCollections.push(...matchedTopUsers);
    }
    if (activeFocusUser && !usersToInspectAcrossCollections.some((u) => u.id === activeFocusUser!.id)) {
      usersToInspectAcrossCollections.push(activeFocusUser);
    }
    if (
      usersToInspectAcrossCollections.length === 0 &&
      /اخر\s*عميل|آخر\s*عميل|اخر\s*واحد|آخر\s*واحد|طلّب|طلب\s*ايه|من\s*ساعة\s*مدخل/i.test(
        `${userQuery} ${formattedHistory.slice(-2).map((m) => m.content?.[0]?.text || '').join(' ')}`
      ) &&
      latestClients.length > 0
    ) {
      usersToInspectAcrossCollections.push(latestClients[0]);
    }

    if (usersToInspectAcrossCollections.length > 0) {
      for (const targetU of usersToInspectAcrossCollections.slice(0, 2)) {
        const crossScanReport = await scanUserCrossCollections(db, targetU, allUsersMap);
        reportLines.push(crossScanReport);
      }
    }

    const shouldInspectReports =
      /بلاغ|بلاغات|شكوى|شكاوى|تذكرة|تذاكر|ادمن|أدمن|support|report|ticket/i.test(
        userQuery
      );

    if (shouldInspectReports) {
      const candidateCols = ['reports', 'problem_reports', 'support_tickets', 'tickets', 'complaints'];
      const todayReports: any[] = [];

      for (const colName of candidateCols) {
        try {
          const snap = await db.collection(colName).limit(100).get();
          if (snap.empty) continue;

          snap.docs.forEach((docSnap) => {
            const data = docSnap.data() || {};
            const created =
              parseDateSafe(data.createdAt) ||
              parseDateSafe(data.timestamp) ||
              parseDateSafe(data.date);
            const hasAdminReply = Boolean(
              data.adminReply ||
                data.reply ||
                data.response ||
                data.handledBy ||
                data.resolvedBy ||
                (Array.isArray(data.replies) && data.replies.length > 0) ||
                (Array.isArray(data.messages) &&
                  data.messages.some((m: any) =>
                    String(m?.senderRole || m?.role || '').toLowerCase().includes('admin')
                  ))
            );

            if (isSameCairoDay(created, nowDate)) {
              todayReports.push({
                id: docSnap.id,
                collection: colName,
                title: data.subject || data.title || data.issueType || 'بلاغ',
                status: data.status || 'open',
                hasAdminReply,
              });
            }
          });
        } catch {
          // تجاهل
        }
      }

      const repliedToday = todayReports.filter((r) => r.hasAdminReply).length;
      reportLines.push(
        `[بلاغات اليوم (${nowDate.toISOString().split('T')[0]})]: إجمالي البلاغات = ${todayReports.length} | تم الرد عليها بواسطة الأدمن = ${repliedToday} | بدون رد = ${todayReports.length - repliedToday}.`
      );
    }

    return reportLines.join('\n');
  } catch (error: any) {
    return `خطأ فعلي أثناء الاستعلام من قاعدة البيانات [${getServiceAccountEnvDiag()}]: ${error?.message || String(error)}`;
  }
}

function sanitizeHistoryTextOnly(history: any): { role: 'user' | 'model'; content: [{ text: string }] }[] {
  if (!Array.isArray(history)) return [];
  const cleaned: { role: 'user' | 'model'; content: [{ text: string }] }[] = [];

  for (const msg of history.slice(-14)) {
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

const ConsultantAssistantInputSchema = z.object({
  prompt: z.string(),
  userId: z.string(),
  userName: z.string().optional(),
  noteAlreadyAdded: z.boolean().optional(),
  history: z.any().optional(),
  language: z.enum(['ar', 'en', 'other']).optional(),
});

export const consultantAssistantFlow = ai.defineFlow(
  {
    name: 'consultantAssistantFlow',
    inputSchema: ConsultantAssistantInputSchema,
    outputSchema: z.string(),
  },
  async (input) => {
    const { prompt, userId, userName, history = [], language } = input;

    // التحقق الصارم على السيرفر: هذا الفلو مخصص للسوبر أدمن فقط
    assertSuperAdmin(userId);

    const currentIsoNow = new Date().toISOString();
    const formattedHistory = sanitizeHistoryTextOnly(history);
    const cachedEntity = extractCachedEntityFromPrompt(prompt);

    const cleanUserText = prompt
      .replace(/\[[^\]]*\]\s*/g, '')
      .replace(/^\s*\[نظام الإدارة العليا[^\]]*\]\s*:?\s*/i, '')
      .trim();

    const hasArabicInUserText = /[\u0600-\u06FF]/.test(cleanUserText);
    const hasLatinInUserText = /[A-Za-z]/.test(cleanUserText);

    const isEnglish = hasArabicInUserText
      ? false
      : hasLatinInUserText
        ? true
        : language === 'en';

    let liveContextBlock = '';

    const writeResult = await executeSuperAdminWriteAction(
      userId,
      cleanUserText,
      formattedHistory,
      cachedEntity
    );
    if (writeResult) {
      liveContextBlock += `\n${writeResult}\n`;
    }

    const dbReport = await runSuperAdminDatabaseEngine(
      userId,
      cleanUserText,
      formattedHistory,
      currentIsoNow,
      cachedEntity
    );
    if (dbReport) {
      liveContextBlock += `\n[بيانات فعلية مستخرجة مباشرة من قاعدة البيانات للسوبر أدمن]:\n${dbReport}\n`;
    }

    const systemPrompt = isEnglish
      ? `You are "Ameen" (أمين سر), the Executive Super-Admin Assistant dedicated exclusively to the Senior Legal Consultant & Super Admin on "Lawyer Live AI".
Always respond strictly in clear, natural English because the user is writing in English. Never use Arabic words or characters or bracketed placeholders like [ ... ].
- Current server time (ISO): ${currentIsoNow}.
- Authenticated Super Admin ID: ${SUPER_ADMIN_ID}. User Name: ${userName || 'Counselor'}.
- Inspect all relevant collections (users, consultations, emergency requests, colleague services, wallet topups, transactions, payouts, messages, ratings, reports) for the target user or query and summarize accurately.
- Before executing destructive or ambiguous writes, confirm clearly if needed; if already confirmed or clear, report the verified database result.
- Do NOT repeat greetings or sign-offs ("Hello Counselor", "Let me know if you need anything else") on follow-up turns; answer directly and concisely.
- Connect follow-up questions naturally to the conversation history and the live database records provided below.
${liveContextBlock}`
      : `أنت "أمين سر"، المساعد التنفيذي للسوبر أدمن والمستشار القانوني في منصة "محامي لايڤ AI".
ردّ دائماً باللغة العربية (واستجب بنفس أسلوب المستخدم ولهجته: عامية مصرية سلسة لو كتب عامية مصرية، أو فصحى واضحة لو كتب فصحى) لأن المستخدم يكتب بالعربية. لا تستخدم أقواس مربعة مثل [ ... ].
- التوقيت الحالي للسيرفر (ISO): ${currentIsoNow}.
- معرف السوبر أدمن الموثق: ${SUPER_ADMIN_ID}، الاسم: ${userName || 'المستشار'}.
- عند السؤال عن نشاط مستخدم أو عميل أو محامٍ أو إحصائيات أو بلاغات، اقرأ سجل نشاطه عبر كل الجداول المرفقة ولخّص الأحداث بدقة (طلب استشارة/طوارئ/خدمة زميل، من المحامي الذي رد أو تم إسناده، شحن رصيد أو معاملة مالية بكام، والحالة والتاريخ).
- قبل تنفيذ أي عملية تعديل أو حذف غامضة على قاعدة البيانات، اعرض ملخصاً واضحاً بما ستنفذه وانتظر التأكيد؛ وإذا أكد المستشار أو كان الطلب واضحاً ومباشراً اعرض النتيجة المؤكدة من قاعدة البيانات.
- لا تكرر التحيات ولا عبارات التقفيل والمجاملات مثل "أهلاً بحضرتك يا سيادة المستشار" أو "تحت أمرك لو محتاج تفاصيل" في الردود المتابعة؛ ادخل في صلب الإجابة مباشرة.
- اربط الأسئلة المتابعة بسياق المحادثة السابقة وبالبيانات المرفقة من قاعدة البيانات بدقة.
${liveContextBlock}`;

    try {
      const response = await ai.generate({
        model: 'googleai/gemini-3.6-flash',
        system: systemPrompt,
        prompt: cleanUserText || prompt,
        history: formattedHistory,
        config: { temperature: 0.2 },
      } as any);

      return typeof response?.text === 'string' && response.text.trim().length > 0
        ? response.text.trim()
        : isEnglish
          ? 'How can I assist you with platform oversight or database queries today?'
          : 'بانتظار أوامرك يا مستشار، كيف أساعدك في متابعة المنصة أو قاعدة البيانات؟';
    } catch (error: any) {
      console.error('consultantAssistantFlow error:', error);
      return isEnglish
        ? 'Sorry, a technical issue occurred while connecting to the executive assistant.'
        : 'عذراً، واجهت مشكلة تقنية أثناء الاتصال بمساعد الإدارة.';
    }
  }
);