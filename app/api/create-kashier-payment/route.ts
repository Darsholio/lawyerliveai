import { NextResponse } from 'next/server';
import { getAdminDb } from '../../../lib/firebase-admin';

export async function POST(request: Request) {
  
    try {
        const body = await request.json();
        const { amount, currency = "EGP", orderId, userId, consultationId, requestId, collectionName, language } = body;
        
        const merchantId = process.env.KASHIER_MERCHANT_ID;
        const secretKey = process.env.KASHIER_SECRET_KEY;
        const apiKey = process.env.KASHIER_API_KEY;
        
        if (!merchantId || !secretKey) {
            return NextResponse.json({ success: false, error: "Missing Kashier configuration" }, { status: 400 });
        }

        const db = getAdminDb();

        let clientName = "customer LawyerLiveAI";
        let serviceSubject = "consultation_requests";
        let clientEmail = "customer@lawyerliveai.com";
        let resolvedUserId = userId || "guest";

        const targetId = requestId || consultationId || orderId;
        
        if (targetId) {
            const consultationDoc = await db.collection('consultation_requests').doc(targetId).get();
            if (consultationDoc.exists) {
                const data = consultationDoc.data();
                if (data?.clientName) clientName = data.clientName;
                if (data?.subject) serviceSubject = data.subject;
                if (data?.clientId) resolvedUserId = data.clientId;
            }
        }

        if (resolvedUserId && resolvedUserId !== "guest" && clientEmail === "customer@lawyerliveai.com") {
            const userDoc = await db.collection('users').doc(resolvedUserId).get();
            if (userDoc.exists) {
                const userData = userDoc.data();
                if (userData?.name) clientName = userData.name;
                if (userData?.email) clientEmail = userData.email;
            }
        }

        const merchantOrderId = orderId || Date.now().toString();
        const formattedAmount = Number(amount).toFixed(2);
        const currencyCode = currency || "EGP";
        const merchantRedirect = `https://www.lawyerliveai.com/payments/success?orderId=${merchantOrderId}&col=${collectionName || "wallet_topups"}`;
        // تاريخ انتهاء الجلسة بصيغة ISO المطلوبة
        const expirationDate = new Date(Date.now() + 15 * 60 * 1000).toISOString();

        // تحديد البيئة (اختبار أم لايف) بناءً على مفتاح السري
        const isLive = !secretKey.startsWith('at_test_') && !secretKey.startsWith('test_');
        const kashierApiBase = isLive ? "https://api.kashier.io/v3" : "https://test-api.kashier.io/v3";

        const displayLang = language === 'en' ? 'en' : 'ar';

        // إرسال الطلب بنفس هيدرات وشكل الـ cURL المطلوب بالضبط
        const sessionResponse = await fetch(`${kashierApiBase}/payment/sessions`, {
            method: "POST",
            headers: {
                "Authorization": secretKey,
                "api-key": apiKey,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                expireAt: expirationDate,
                maxFailureAttempts: 3,
                paymentType: "credit",
                amount: formattedAmount,
                currency: currencyCode,
                order: merchantOrderId,
                merchantRedirect: merchantRedirect,
                display: displayLang,
                type: "one-time",
                allowedMethods: "card,wallet",
                redirectMethod: null,
                iframeBackgroundColor: "#FFFFFF",
                metaData: {
                    clientName: clientName,
                    serviceSubject: serviceSubject,
                    customKey: "LawyerLiveAI_Payment"
                },
                merchantId: merchantId,
                failureRedirect: false,
                brandColor: "#FF5733",
                defaultMethod: "card",
                description: `Payment for: ${serviceSubject}`,
                manualCapture: false,
                customer: {
                    email: clientEmail,
                    reference: resolvedUserId
                },
                saveCard: "optional",
                retrieveSavedCard: true,
                interactionSource: "ECOMMERCE",
                enable3DS: true,
                serverWebhook: "https://lawyerliveai-131423562626.us-central1.run.app/api/kashier-webhook",
                notes: "Special handling required"
            })
        });

        const rawResponseText = await sessionResponse.text();
        let sessionResult;
        try {
            sessionResult = JSON.parse(rawResponseText);
        } catch (e) {
            console.error("Kashier Non-JSON Response:", rawResponseText);
            return NextResponse.json({ success: false, error: "Invalid JSON response from Kashier", details: rawResponseText }, { status: 500 });
        }

        if (!sessionResponse.ok) {
            console.error("Kashier API Error Details:", sessionResult);
            return NextResponse.json({ 
                success: false, 
                error: sessionResult.message || sessionResult.error || "Failed to create Kashier payment session",
                details: sessionResult 
            }, { status: sessionResponse.status });
        }

        // استخراج رابط الجلسة المعتمد من الاستجابة
        const paymentUrl = sessionResult.body?.checkoutUrl || sessionResult.sessionUrl || sessionResult.url;

        if (!paymentUrl) {
            console.error("Missing sessionUrl in Kashier response:", sessionResult);
            return NextResponse.json({ 
                success: false, 
                error: "Session URL not found in Kashier response",
                details: sessionResult 
            }, { status: 500 });
        }

        return NextResponse.json({
            success: true,
            paymentUrl: paymentUrl,
            merchantOrderId: merchantOrderId,
            sessionData: sessionResult
        });

    } catch (error: any) {
        console.error("Detailed Payment error:", error?.message || error);
        return NextResponse.json({ 
            success: false, 
            error: "Payment initiation failed", 
            details: error?.message || String(error) 
        }, { status: 500 });
    }
}