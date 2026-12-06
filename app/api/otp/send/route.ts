import { NextRequest, NextResponse } from 'next/server';
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import crypto from 'crypto';

function getAdminDb() {
  if (!getApps().length) {
    if (
      process.env.FIREBASE_PROJECT_ID &&
      process.env.FIREBASE_CLIENT_EMAIL &&
      process.env.FIREBASE_PRIVATE_KEY
    ) {
      initializeApp({
        credential: cert({
          projectId: process.env.FIREBASE_PROJECT_ID,
          clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
          privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
        }),
      });
    } else {
      // في بيئة Google Cloud Run يستخدم ADC تلقائياً
      initializeApp();
    }
  }
  return getFirestore();
}

const normalizeDigits = (val: string): string => (val || '').replace(/\D/g, '');

const formatToE164 = (rawPhone: string): string | null => {
  const trimmed = (rawPhone || '').trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('+')) {
    const digits = normalizeDigits(trimmed);
    return digits.length >= 8 ? `+${digits}` : null;
  }

  const digits = normalizeDigits(trimmed);
  if (!digits) return null;

  if (digits.length === 11 && digits.startsWith('01')) {
    return `+20${digits.slice(1)}`;
  }

  if (digits.length === 12 && digits.startsWith('20')) {
    return `+${digits}`;
  }

  if (digits.length >= 9 && !digits.startsWith('0')) {
    return `+${digits}`;
  }

  return null;
};

const hashOtp = (code: string, phoneKey: string): string => {
  const salt = process.env.OTP_HASH_SECRET || process.env.WHATSAPP_BUSINESS_TOKEN || 'lawyerliveai-otp';
  return crypto.createHmac('sha256', salt).update(`${phoneKey}:${code}`).digest('hex');
};

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const rawPhone = String(body?.phone || '').trim();
    const uid = typeof body?.uid === 'string' && body.uid.trim() ? body.uid.trim() : null;
    const purpose = typeof body?.purpose === 'string' && body.purpose.trim() ? body.purpose.trim() : 'change_password';
    const lang = body?.language === 'en' ? 'en_US' : 'ar';

    const e164Phone = formatToE164(rawPhone);
    if (!e164Phone) {
      return NextResponse.json(
        { ok: false, error: 'INVALID_PHONE', message: 'صيغة رقم الهاتف غير صالحة' },
        { status: 400 }
      );
    }

    const token = process.env.WHATSAPP_BUSINESS_TOKEN;
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
    const templateName = process.env.WHATSAPP_OTP_TEMPLATE_NAME || 'auth_otp_verification';

    if (!token || !phoneNumberId) {
      console.error('Missing WhatsApp Cloud API env vars:', {
        hasToken: Boolean(token),
        hasPhoneNumberId: Boolean(phoneNumberId),
      });
      return NextResponse.json(
        { ok: false, error: 'CONFIG_MISSING', message: 'إعدادات خدمة الواتساب غير مكتملة على السيرفر' },
        { status: 500 }
      );
    }

    const otpCode = String(crypto.randomInt(100000, 999999));
    const expiresAtMs = Date.now() + 5 * 60 * 1000; // 5 دقائق
    const phoneKey = normalizeDigits(e164Phone);
    const docId = uid ? `${uid}_${purpose}` : `${phoneKey}_${purpose}`;

    const db = getAdminDb();
    await db.collection('whatsapp_otps').doc(docId).set({
      uid: uid || null,
      phoneE164: e164Phone,
      phoneKey,
      purpose,
      codeHash: hashOtp(otpCode, phoneKey),
      attempts: 0,
      maxAttempts: 5,
      verified: false,
      expiresAt: new Date(expiresAtMs),
      expiresAtMs,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    // تنسيق قالب Authentication في Meta WhatsApp Cloud API
    const whatsappPayload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: phoneKey,
      type: 'template',
      template: {
        name: templateName,
        language: {
          code: lang,
        },
        components: [
          {
            type: 'body',
            parameters: [
              {
                type: 'text',
                text: otpCode,
              },
            ],
          },
          {
            type: 'button',
            sub_type: 'url',
            index: '0',
            parameters: [
              {
                type: 'text',
                text: otpCode,
              },
            ],
          },
        ],
      },
    };

    const metaRes = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(whatsappPayload),
      }
    );

    const metaData = await metaRes.json().catch(() => ({}));

    if (!metaRes.ok) {
      console.error('WhatsApp Cloud API send failed:', {
        status: metaRes.status,
        metaData,
      });
      return NextResponse.json(
        {
          ok: false,
          error: 'WHATSAPP_SEND_FAILED',
          message: metaData?.error?.message || 'تعذر إرسال رمز التحقق عبر واتساب',
          metaCode: metaData?.error?.code || null,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      messageId: metaData?.messages?.[0]?.id || null,
      expiresInSeconds: 300,
    });
  } catch (err: any) {
    console.error('Error in /api/otp/send:', err);
    return NextResponse.json(
      { ok: false, error: 'INTERNAL_ERROR', message: 'حدث خطأ أثناء إرسال رمز التحقق' },
      { status: 500 }
    );
  }
}