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
    const code = normalizeDigits(String(body?.code || '').trim());
    const uid = typeof body?.uid === 'string' && body.uid.trim() ? body.uid.trim() : null;
    const purpose = typeof body?.purpose === 'string' && body.purpose.trim() ? body.purpose.trim() : 'change_password';

    const e164Phone = formatToE164(rawPhone);
    if (!e164Phone || !code) {
      return NextResponse.json(
        { ok: false, error: 'INVALID_INPUT', message: 'رقم الهاتف أو رمز التحقق غير صالح' },
        { status: 400 }
      );
    }

    const phoneKey = normalizeDigits(e164Phone);
    const docId = uid ? `${uid}_${purpose}` : `${phoneKey}_${purpose}`;
    const db = getAdminDb();
    const docRef = db.collection('whatsapp_otps').doc(docId);
    const snap = await docRef.get();

    if (!snap.exists) {
      return NextResponse.json(
        { ok: false, error: 'OTP_NOT_FOUND', message: 'لم يتم العثور على رمز تحقق نشط' },
        { status: 404 }
      );
    }

    const data = snap.data()!;
    const attempts = Number(data?.attempts || 0);
    const maxAttempts = Number(data?.maxAttempts || 5);
    const expiresAtMs = Number(data?.expiresAtMs || 0);

    if (Date.now() > expiresAtMs) {
      await docRef.update({ verified: false, expired: true, updatedAt: FieldValue.serverTimestamp() });
      return NextResponse.json(
        { ok: false, error: 'OTP_EXPIRED', message: 'رمز التحقق منتهي الصلاحية، اطلب رمزاً جديداً' },
        { status: 400 }
      );
    }

    if (attempts >= maxAttempts) {
      return NextResponse.json(
        { ok: false, error: 'TOO_MANY_ATTEMPTS', message: 'تجاوزت الحد المسموح من المحاولات' },
        { status: 429 }
      );
    }

    const expectedHash = String(data?.codeHash || '');
    const actualHash = hashOtp(code, phoneKey);

    const isMatch =
      expectedHash.length === actualHash.length &&
      crypto.timingSafeEqual(Buffer.from(expectedHash, 'hex'), Buffer.from(actualHash, 'hex'));

    if (!isMatch) {
      await docRef.update({
        attempts: attempts + 1,
        updatedAt: FieldValue.serverTimestamp(),
      });
      return NextResponse.json(
        { ok: false, error: 'INVALID_OTP', message: 'رمز التحقق غير صحيح' },
        { status: 400 }
      );
    }

    await docRef.update({
      verified: true,
      verifiedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({
      ok: true,
      verified: true,
    });
  } catch (err: any) {
    console.error('Error in /api/otp/verify:', err);
    return NextResponse.json(
      { ok: false, error: 'INTERNAL_ERROR', message: 'حدث خطأ أثناء تأكيد رمز التحقق' },
      { status: 500 }
    );
  }
}