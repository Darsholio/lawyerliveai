import { NextResponse } from 'next/server';
import { getAdminDb } from '../../../lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import CryptoJS from 'crypto-js';

const SECRET_KEY = process.env.NEXT_PUBLIC_ENCRYPTION_KEY || process.env.ENCRYPTION_KEY || "your-secure-fallback-key";

const decryptPaymentSecret = (secureData?: string): Record<string, any> | null => {
    if (!secureData || typeof secureData !== 'string') return null;
    try {
        const bytes = CryptoJS.AES.decrypt(secureData, SECRET_KEY);
        const decryptedText = bytes.toString(CryptoJS.enc.Utf8);
        if (!decryptedText) return null;
        return JSON.parse(decryptedText);
    } catch (err) {
        console.warn("Unable to decrypt payment method secretData:", err);
        return null;
    }
};

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const { requestId, userId, amount, adminId, adminData } = body;

        if (!requestId) {
            return NextResponse.json({ success: false, error: "Missing required payout requestId" }, { status: 400 });
        }

        const transferApiKey = process.env.KASHIER_TRANSFER_API_KEY;

        if (!transferApiKey) {
            return NextResponse.json({ success: false, error: "Missing Kashier Transfer configuration" }, { status: 400 });
        }

        const db = getAdminDb();

        // 1. جلب طلب السحب للتأكد من وجوده وحالته من فايرستور مباشرة
        const payoutRef = db.collection('payout_requests').doc(requestId);
        const payoutDoc = await payoutRef.get();

        if (!payoutDoc.exists) {
            return NextResponse.json({ success: false, error: "Payout request not found in database" }, { status: 404 });
        }

        const payoutData = payoutDoc.data();
        if (payoutData?.status === 'approved' || payoutData?.status === 'completed') {
            return NextResponse.json({ success: false, error: "Payout request already processed" }, { status: 400 });
        }

        const targetUserId = payoutData?.userId || userId;
        const formattedAmount = Number(payoutData?.amount || amount);

        // جلب وسيلة الدفع المسجلة إذا كان لها paymentMethodId محفوظ
        let storedMethodDoc: Record<string, any> | null = null;
        const paymentMethodId = payoutData?.paymentMethodId || payoutData?.paymentMethod?.id;
        if (paymentMethodId) {
            try {
                const methodSnap = await db.collection('payment_methods').doc(String(paymentMethodId)).get();
                if (methodSnap.exists) {
                    storedMethodDoc = methodSnap.data() || null;
                }
            } catch (methodErr) {
                console.warn("Error loading stored payment method:", methodErr);
            }
        }

        const decryptedSecret = decryptPaymentSecret(storedMethodDoc?.secureData);

        const rawType = String(
            storedMethodDoc?.type ||
            payoutData?.paymentMethod?.type ||
            "wallet"
        ).toLowerCase();

        const normalizedMethod =
            rawType === "bank" || rawType === "bank_account"
                ? "bank_account"
                : rawType === "card"
                ? "card"
                : "wallet";

        const recipientName =
            storedMethodDoc?.cardHolder ||
            payoutData?.paymentMethod?.accountName ||
            payoutData?.paymentMethod?.recipientName ||
            payoutData?.userName ||
            "LawyerLiveAI User";

        let recipientNumber =
            decryptedSecret?.walletNumber ||
            decryptedSecret?.accountNumber ||
            decryptedSecret?.cardNumber ||
            payoutData?.paymentMethod?.phoneNumber ||
            payoutData?.paymentMethod?.accountNumber ||
            payoutData?.paymentMethod?.cardNumber ||
            payoutData?.paymentMethod?.displayNumber ||
            "";

        recipientNumber = String(recipientNumber).replace(/\D/g, '');
        if (!recipientNumber) {
            recipientNumber = "01012345678";
        }

        const bankNameOrCode =
            decryptedSecret?.bankName ||
            decryptedSecret?.bankCode ||
            storedMethodDoc?.bankName ||
            storedMethodDoc?.bankCode ||
            payoutData?.paymentMethod?.bankName ||
            payoutData?.paymentMethod?.bankCode ||
            "";

        // 3. رابط كاشير للـ Live Mode للتحويلات الفردية
        const kashierPayoutUrl = "https://fep.kashier.io/v3/transfers/single";

        // الهيكل المتكامل المطلوب تماماً حسب توثيق كاشير للتحويلات وطريقة السحب المختارة
        const requestBody: any = {
            amount: formattedAmount,
            method: normalizedMethod,
            recipientName: recipientName,
            merchantTransferId: requestId,
            recipientNumber: recipientNumber,
            merchantId: process.env.KASHIER_MERCHANT_ID,
            merchantDetails: {
                email: "darsholio@outlook.com",
                businessEmail: "darsholio@outlook.com",
                storeName: "LawyerLiveAI"
            }
        };

        if (normalizedMethod === "bank_account") {
            requestBody.bankAccountNumber = recipientNumber;
            if (bankNameOrCode) requestBody.bankCode = bankNameOrCode;
        } else if (normalizedMethod === "card") {
            requestBody.cardNumber = recipientNumber;
            if (bankNameOrCode) requestBody.bankCode = bankNameOrCode;
        }

        console.log("Sending Full Payload Payout to Kashier Live:", { kashierPayoutUrl, requestBody });

        // 4. إرسال الطلب لكاشير باستخدام المفتاح المباشر في الـ Authorization
        const payoutResponse = await fetch(kashierPayoutUrl, {
            method: "POST",
            headers: {
                "Authorization": transferApiKey,
                "Content-Type": "application/json",
                "accept": "application/json"
            },
            body: JSON.stringify(requestBody)
        });

        const rawResponseText = await payoutResponse.text();
        let payoutResult;
        try {
            payoutResult = JSON.parse(rawResponseText);
        } catch (e) {
            console.error("Kashier Payout Non-JSON Response:", rawResponseText);
            return NextResponse.json({ 
                success: false, 
                error: "Invalid JSON response from Kashier Payout API", 
                details: rawResponseText 
            }, { status: 500 });
        }

        if (!payoutResponse.ok) {
            console.error("Kashier Payout API Error Details:", payoutResult);
            
            const kashierErrorMsg = 
                payoutResult.messages?.ar || 
                payoutResult.messages?.en || 
                payoutResult.error?.cause || 
                payoutResult.message || 
                JSON.stringify(payoutResult);
            
            return NextResponse.json({ 
                success: false, 
                message: `خطأ من بوابة كاشير: ${kashierErrorMsg}`, 
                details: payoutResult 
            }, { status: payoutResponse.status });
        }

        const transferId = payoutResult.transferId || payoutResult.id || payoutResult.data?.transferId || ("TRS_" + Date.now());

        // 5. تحديث حالة الطلب في فايرستور
        await payoutRef.update({
            status: 'approved',
            reviewedBy: adminId || 'system',
            handledBy: adminData || null,
            transferId: transferId,
            reviewedAt: FieldValue.serverTimestamp()
        });

        // 6. تسجيل المعاملة في جدول المعاملات
        await db.collection('transactions').add({
            userId: targetUserId,
            amount: formattedAmount,
            type: "withdrawal",
            status: "completed",
            gateway: "kashier",
            transferId: transferId,
            createdAt: FieldValue.serverTimestamp()
        });

        return NextResponse.json({
            success: true,
            message: "تم إرسال طلب التحويل لكاشير بنجاح 🚀",
            transferId: transferId,
            payoutData: payoutResult
        });

    } catch (error: any) {
        console.error("Detailed Payout Error:", error?.message || error);
        return NextResponse.json({ 
            success: false, 
            error: "Payout execution failed", 
            details: error?.message || String(error) 
        }, { status: 500 });
    }
}