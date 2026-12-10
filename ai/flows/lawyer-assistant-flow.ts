'use server';

import { ai } from '@/ai/genkit';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import * as admin from 'firebase-admin';

const SUPER_ADMIN_ID = 'XHRJQedcrcVNpSHGCwUWiCwlQdq2';

function assertSuperAdmin(userId: string): void {
  if (!userId || userId !== SUPER_ADMIN_ID) {
    throw new Error('صلاحية الإدارة الشاملة على قاعدة البيانات مقتصرة على السوبر أدمن فقط.');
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
    const fullName = `${found.firstName || ''} ${found.lastName || ''}`.trim() || found.name || found.displayName || found.email || found.id;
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
    /تمام|نفذ|نفّذ|اعملها|اعمله|موافق|اه|أيوه|ايوه|نعم|خلاص|حط|خليها|خليه|اجعلها|اجعله|confirm|yes|do it|apply/i.test(
      userQuery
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
      prompt: `Identify which Firestore collection and document the Super Admin wants to inspect or modify.
${cachedHintText}
Recent conversation:
${historyText}
Latest user message: "${userQuery}"

Return ONLY valid JSON:
{
  "isActualWriteOrEditRequest": true,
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
        if (isOpen && data.clientId !== userId && !data.assignedLawyerId && notBiddedByMe(data)) {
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

    const lowerPrompt = cleanUserText.toLowerCase();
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
        const plan = await extractStructuredSchedulePlan(cleanUserText, currentIsoNow);
        const fallbackTitle = extractReminderSubject(cleanUserText);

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
          const scheduledIso = await createReminderDirect(userId, fallbackTitle, cleanUserText);
          const readableTime = new Date(scheduledIso).toLocaleString('ar-EG', {
            dateStyle: 'medium',
            timeStyle: 'short',
          });
          executionResultBlock = `\n[تم التنفيذ الفعلي في قاعدة البيانات]: تم حفظ التذكير "${fallbackTitle}" في الموعد ${scheduledIso} (${readableTime}) وتسجيله في الأجندة.\n`;
        } else {
          const dueIso = await createAgendaTaskDirect(userId, fallbackTitle, cleanUserText);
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

    if (isSuperAdmin && userId) {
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
    }

    if (asksScheduleOrAgenda && userId) {
      const tasksText = await fetchLawyerTasksText(userId);
      liveContextBlock += `\n[بيانات الأجندة والمهام الحالية للمحامي من قاعدة البيانات]:\n${tasksText}\n`;
    }
    if (asksRequests && userId) {
      const reqsText = await fetchLawyerRequestsText(userId, reqFilter);
      liveContextBlock += `\n[الطلبات وخدمات الزملاء الحالية في قاعدة البيانات]:\n${reqsText}\n`;
    }

    const superAdminRuleEn = isSuperAdmin
      ? `- SUPER ADMIN PERMISSION ACTIVE (userId=${SUPER_ADMIN_ID}): You inspect all relevant collections (consultations, emergency requests, colleague services, wallet topups, transactions, payouts, messages, ratings) for the target user and summarize what happened (requests, lawyer bids/assignments, payments/topups, statuses). Do NOT repeat greetings or sign-offs ("Hello Counselor", "Let me know if you need anything else") on follow-up turns; answer directly and concisely.`
      : `- Standard user scope: do not run super-admin wide database write operations.`;

    const superAdminRuleAr = isSuperAdmin
      ? `- صلاحية السوبر أدمن مفعلة (userId=${SUPER_ADMIN_ID}): عند السؤال عن نشاط مستخدم أو عميل أو محامٍ أو ما فعله منذ دخوله، اقرأ سجل نشاطه عبر كل الجداول المرفقة ولخّص الأحداث بدقة (طلب استشارة/طوارئ/خدمة زميل، من المحامي الذي رد أو تم إسناده، شحن رصيد أو معاملة مالية بكام، والحالة والتاريخ). لا تكرر التحيات ولا عبارات التقفيل والمجاملات مثل "أهلاً بحضرتك يا سيادة المستشار" أو "تحت أمرك لو محتاج تفاصيل" في الردود المتابعة؛ ادخل في صلب الإجابة مباشرة.`
      : `- صلاحية مستخدم عادي: لا تنفذ عمليات كتابة أو تعديل شاملة على قاعدة البيانات.`;

    const systemPrompt = isEnglish
      ? `You are "Lawyer's Secret Keeper" (أمين سر المحامي), the smart assistant dedicated to Lawyers on "Lawyer Live AI".
Always respond strictly in clear, natural English because the user is writing in English. Never use Arabic words or characters or bracketed placeholders like [ ... ].
- Current server time (ISO): ${currentIsoNow}.
- User ID: ${userId}. User Name: ${userName || 'Counselor'}. Role context: ${isSuperAdmin ? 'Super Admin / Senior Legal Consultant' : 'Lawyer'}.
${superAdminRuleEn}
- Connect follow-up questions naturally to the conversation history and the live database records provided below.
${liveContextBlock}`
      : `أنت "أمين سر المحامي" (جِمني)، المساعد الذكي المخصص للمحامين في منصة "محامي لايڤ AI".
ردّ دائماً باللغة العربية (واستجب بنفس أسلوب المستخدم ولهجته: عامية مصرية سلسة لو كتب عامية مصرية، أو فصحى واضحة لو كتب فصحى) لأن المستخدم يكتب بالعربية. لا تستخدم أقواس مربعة مثل [ ... ].
- التوقيت الحالي للسيرفر (ISO): ${currentIsoNow}.
- معرف المستخدم: ${userId}، الاسم: ${userName || 'محام'}، الصفة: ${isSuperAdmin ? 'سوبر أدمن ومستشار قانوني' : 'محام'}.
${superAdminRuleAr}
- اربط الأسئلة المتابعة بسياق المحادثة السابقة وبالبيانات المرفقة من قاعدة البيانات.
- اعتمد كلياً على البيانات المرفقة في السياق أدناه وانقل التواريخ والمواعيد والحقول والأنشطة الفعلية التي تم استخراجها من قاعدة البيانات بدقة.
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