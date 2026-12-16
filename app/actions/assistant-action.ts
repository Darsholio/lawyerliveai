'use server';

import { intelligentAssistantFlow } from '@/ai/flows/assistant-flow';
import { lawyerAssistantFlow } from '@/ai/flows/lawyer-assistant-flow';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { initializeApp, getApps, cert } from 'firebase-admin/app';

const SUPER_ADMIN_ID = 'XHRJQedcrcVNpSHGCwUWiCwlQdq2';

function ensureAdminApp() {
  if (getApps().length > 0) return;

  const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');

  if (projectId && clientEmail && privateKey) {
    initializeApp({
      credential: cert({ projectId, clientEmail, privateKey }),
    });
  } else if (projectId) {
    initializeApp({ projectId });
  } else {
    initializeApp();
  }
}

function calcDistanceKm(
  loc1: { lat: number; lng: number },
  loc2: { lat: number; lng: number }
): number {
  const R = 6371;
  const dLat = ((loc2.lat - loc1.lat) * Math.PI) / 180;
  const dLng = ((loc2.lng - loc1.lng) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((loc1.lat * Math.PI) / 180) *
      Math.cos((loc2.lat * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export async function sendAssistantMessageAction(payload: {
  prompt: string;
  userId?: string;
  userName?: string;
  userType: 'guest' | 'lawyer' | 'consultant' | 'admin' | 'client';
  history?: { role: 'user' | 'model'; content: string }[];
  language?: 'ar' | 'en' | 'other';
}): Promise<string> {
  try {
    const isLawyerOrConsultant =
      payload.userType === 'lawyer' ||
      payload.userType === 'consultant' ||
      payload.userId === SUPER_ADMIN_ID;

    const result = isLawyerOrConsultant
      ? await lawyerAssistantFlow({
          prompt: payload.prompt,
          userId: payload.userId || '',
          userName: payload.userName || '',
          history: payload.history || [],
          language: payload.language || 'ar',
        })
      : await intelligentAssistantFlow({
          prompt: payload.prompt,
          userId: payload.userId || '',
          userName: payload.userName || '',
          userType: payload.userType,
          history: payload.history || [],
          language: payload.language || 'ar',
        });

    if (typeof result === 'string' && result.trim().length > 0) {
      return result.trim();
    }

    return payload.language === 'en'
      ? 'Your message has been received. How can I help you?'
      : 'تم استلام رسالتك، كيف يمكنني مساعدتك؟';
  } catch (error: any) {
    console.error('sendAssistantMessageAction error:', error);
    const detail = error?.message || error?.cause?.message || String(error || 'Unknown error');
    return payload.language === 'en'
      ? `Debug Error: ${detail}`
      : `سبب الخطأ (وضع الاختبار): ${detail}`;
  }
}

export async function publishClientRequestAction(payload: {
  userId?: string;
  userName?: string;
  userType?: 'guest' | 'lawyer' | 'consultant' | 'admin' | 'client';
  requestType: 'consultation' | 'emergency';
  subject?: string;
  summaryText: string;
  locationCoords?: { lat: number; lng: number } | null;
  language?: 'ar' | 'en' | 'other';
}): Promise<{ ok: boolean; message: string; docId?: string }> {
  const isEn = payload.language === 'en';

  if (!payload.userId) {
    return {
      ok: false,
      message: isEn
        ? 'Please log in first with a client account so your request can be published.'
        : 'يرجى تسجيل الدخول أولاً بحساب عميل ليتم نشر طلبك.',
    };
  }

  if (payload.userType !== 'client') {
    return {
      ok: false,
      message: isEn
        ? 'Only client accounts are permitted to publish consultation or emergency requests.'
        : 'نشر طلبات الاستشارة والطوارئ متاح لحسابات العملاء (Client) فقط.',
    };
  }

  try {
    ensureAdminApp();
    const adminDb = getFirestore();

    const userSnap = await adminDb.collection('users').doc(payload.userId).get();
    const userData = userSnap.exists ? userSnap.data() || {} : {};
    const dbRole = userData.role || userData.userType;

    if (dbRole && dbRole !== 'client') {
      return {
        ok: false,
        message: isEn
          ? 'Your account role does not allow publishing client requests.'
          : 'صلاحية حسابك الحالية لا تسمح بنشر طلبات العملاء.',
      };
    }

    const clientName =
      userData.firstName ||
      userData.fullName ||
      userData.name ||
      payload.userName ||
      (isEn ? 'Client' : 'عميل');
    const clientPhone = userData.phoneNumber || userData.phone || '';
    const clientArea = userData.location || (isEn ? 'your area' : 'منطقتك');
    const coords =
      payload.locationCoords &&
      typeof payload.locationCoords.lat === 'number' &&
      typeof payload.locationCoords.lng === 'number'
        ? { lat: payload.locationCoords.lat, lng: payload.locationCoords.lng }
        : userData.currentLocation &&
            typeof userData.currentLocation.lat === 'number' &&
            typeof userData.currentLocation.lng === 'number'
          ? { lat: userData.currentLocation.lat, lng: userData.currentLocation.lng }
          : null;

    const isEmergency = payload.requestType === 'emergency';
    const cleanSummary = payload.summaryText.slice(0, 2000).trim();
    const cleanSubject =
      (payload.subject && payload.subject.trim()) ||
      (isEmergency ? (isEn ? 'Emergency' : 'طوارئ') : (isEn ? 'Legal Consultation' : 'استشارة قانونية'));

    let docRef;
    if (isEmergency) {
      docRef = await adminDb.collection('emergency_lawyer').add({
        clientId: payload.userId,
        clientName,
        clientPhone,
        situationDescription: cleanSummary,
        isEmergency: true,
        locationCoords: coords,
        status: 'pending',
        offers: [],
        assignedLawyerId: null,
        assignedLawyerName: null,
        assignedLawyerPhone: null,
        createdAt: FieldValue.serverTimestamp(),
      });
    } else {
      docRef = await adminDb.collection('consultation_requests').add({
        clientId: payload.userId,
        clientName,
        subject: cleanSubject,
        summary: cleanSummary,
        offeredPrice: 0,
        lawyerId: null,
        status: 'pending',
        isEmergency: false,
        createdAt: FieldValue.serverTimestamp(),
        hasUnreadByLawyer: true,
        clientHasUnread: false,
        locationCoords: coords,
      });
    }

    if (coords) {
      const usersSnap = await adminDb.collection('users').get();
      const notifBatch = adminDb.batch();
      let hasNotifs = false;

      usersSnap.forEach((uDoc) => {
        if (uDoc.id === payload.userId) return;
        const uData = uDoc.data() || {};
        const uRole = uData.userType || uData.role;
        const targetLoc = uData.currentLocation;

        if (
          uRole === 'lawyer' &&
          targetLoc &&
          typeof targetLoc.lat === 'number' &&
          typeof targetLoc.lng === 'number'
        ) {
          const distance = calcDistanceKm(coords, { lat: targetLoc.lat, lng: targetLoc.lng });
          if (distance <= 10) {
            const notifRef = adminDb.collection('notifications').doc();
            if (isEmergency) {
              notifBatch.set(notifRef, {
                senderId: payload.userId,
                targetUserId: uDoc.id,
                type: 'emergency_request',
                location: coords,
                title: isEn ? '🚨 Urgent Emergency Request!' : '🚨 نداء استغاثة عاجل!',
                message: isEn
                  ? `Emergency from ${clientName}: ${cleanSummary.substring(0, 50)}...`
                  : `استغاثة من ${clientName}: ${cleanSummary.substring(0, 50)}...`,
                requestId: docRef.id,
                read: false,
                pushed: true,
                createdAt: FieldValue.serverTimestamp(),
              });
            } else {
              notifBatch.set(notifRef, {
                type: 'new_consultation',
                targetUserId: uDoc.id,
                senderId: payload.userId,
                location: coords,
                title: isEn ? '⚖️ New Consultation Request' : '⚖️ طلب استشارة جديد',
                message: isEn
                  ? `${cleanSubject} consultation from ${clientArea}`
                  : `استشارة ${cleanSubject} من ${clientArea}`,
                requestId: docRef.id,
                read: false,
                pushed: true,
                createdAt: FieldValue.serverTimestamp(),
              });
            }
            hasNotifs = true;
          }
        }
      });

      if (hasNotifs) {
        await notifBatch.commit();
      }
    }

    return {
      ok: true,
      docId: docRef.id,
      message: isEmergency
        ? isEn
          ? 'Your emergency lawyer request has been published immediately so nearby lawyers can respond.'
          : 'تم نشر طلب محامي الطوارئ بنجاح ليصل فوراً للمحامين القريبين والمتاحين.'
        : isEn
          ? 'Your consultation request has been published successfully. You will receive offers from suitable/nearby lawyers.'
          : 'تم نشر طلب الاستشارة بنجاح، وستصلك عروض المحامين المناسبين والقريبين منك.',
    };
  } catch (error) {
    console.error('publishClientRequestAction error:', error);
    return {
      ok: false,
      message: isEn
        ? 'Could not publish the request right now. Please try again or use the request form.'
        : 'تعذر نشر الطلب حالياً، يمكنك المحاولة مرة أخرى أو إرساله من نموذج الطلب.',
    };
  }
}

export async function publishColleagueRequestAction(payload: {
  userId?: string;
  userName?: string;
  userType?: 'guest' | 'lawyer' | 'consultant' | 'admin' | 'client';
  serviceType?: 'session' | 'other';
  title?: string;
  courtOrPlace?: string;
  scheduledDate?: string;
  description: string;
  language?: 'ar' | 'en' | 'other';
}): Promise<{ ok: boolean; message: string; docId?: string }> {
  const isEn = payload.language === 'en';

  if (!payload.userId) {
    return {
      ok: false,
      message: isEn
        ? 'Please sign in with a lawyer account to publish a colleague service request.'
        : 'يرجى تسجيل الدخول بحساب محامٍ لنشر طلب خدمة من زميل.',
    };
  }

  const isAllowedLawyerRole =
    payload.userType === 'lawyer' ||
    payload.userType === 'consultant' ||
    payload.userId === SUPER_ADMIN_ID;

  if (!isAllowedLawyerRole) {
    return {
      ok: false,
      message: isEn
        ? 'Only lawyer accounts can publish colleague service requests.'
        : 'نشر طلبات خدمات الزملاء متاح لحسابات المحامين فقط.',
    };
  }

  const cleanDesc = (payload.description || '').trim();
  if (!cleanDesc) {
    return {
      ok: false,
      message: isEn
        ? 'Please specify the required service details before publishing.'
        : 'يرجى توضيح تفاصيل الخدمة المطلوبة من الزميل قبل النشر.',
    };
  }

  try {
    ensureAdminApp();
    const adminDb = getFirestore();

    const userSnap = await adminDb.collection('users').doc(payload.userId).get();
    const userData = userSnap.exists ? userSnap.data() || {} : {};
    const requesterName =
      userData.fullName ||
      userData.name ||
      userData.firstName ||
      payload.userName ||
      (isEn ? 'Counselor' : 'محام');

    const reqType = payload.serviceType === 'session' ? 'session' : 'other';
    const cleanTitle =
      (payload.title && payload.title.trim()) ||
      (reqType === 'session'
        ? (isEn ? 'Court Hearing Attendance' : 'حضور جلسة')
        : (isEn ? 'Colleague Legal Service' : 'خدمة من زميل'));

    const docRef = await adminDb.collection('colleague_requests').add({
      requesterId: payload.userId,
      requesterName,
      type: reqType,
      title: cleanTitle,
      serviceType: cleanTitle,
      court: (payload.courtOrPlace || '').trim(),
      scheduledDate: (payload.scheduledDate || '').trim(),
      description: cleanDesc.slice(0, 2000),
      status: 'open',
      bidders: [],
      declinedLawyers: [],
      createdAt: FieldValue.serverTimestamp(),
    });

    return {
      ok: true,
      docId: docRef.id,
      message: isEn
        ? 'Colleague service request has been published and is now open for offers from lawyers.'
        : 'تم نشر طلب الخدمة من زميل بنجاح وأصبح متاحاً لاستقبال عروض الزملاء المحامين.',
    };
  } catch (error) {
    console.error('publishColleagueRequestAction error:', error);
    return {
      ok: false,
      message: isEn
        ? 'Could not publish colleague service request right now.'
        : 'تعذر نشر طلب خدمة الزميل حالياً، يرجى المحاولة مرة أخرى.',
    };
  }
}