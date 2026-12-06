import { NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import crypto from 'crypto';
import { useLanguage } from '@/components/language-switcher';

const WALLET_TOPUP_CREDIT_RATE = 0.9;

export async function POST(request: Request) {
    const { t, language } = useLanguage();

    try {
        const signatureHeader = request.headers.get('x-kashier-signature');
        const body = await request.json();

        // 1. فحص ما إذا كان الويب هوك يخص سحب الأرباح (Payouts Webhook)
        const { merchantTransferId, status, transferId, signatureKeys } = body;

        if (merchantTransferId) {
            // --- معالجة ويب هوك التحويلات والصرف (Payouts) ---
            const transferApiKey = process.env.KASHIER_TRANSFER_API_KEY; 

            if (!transferApiKey || !signatureHeader) {
                return NextResponse.json({ success: false, message: t("Missing transfer API key or signature header") }, { status: 401 });
            }

            // التحقق من صحة التوقيع الأمني حسب توثيق كاشير بدقة (قيم خام تماماً بدون ترميز)
            if (signatureKeys && Array.isArray(signatureKeys)) {
                const stringToSign = signatureKeys.map(key => `${key}=${body[key]}`).join('&');
                
                const computedSignature = crypto
                    .createHmac('sha256', transferApiKey)
                    .update(stringToSign, 'utf8')
                    .digest('hex');

                if (computedSignature !== signatureHeader) {
                    console.error("Payout Signature Mismatch:", { computedSignature, signatureHeader, stringToSign });
                    return NextResponse.json({ success: false, message: t("Invalid Payout Signature") }, { status: 403 });
                }
            }

            const adminDb = getAdminDb();
            const payoutRef = adminDb.collection('payout_requests').doc(merchantTransferId);
            const payoutSnap = await payoutRef.get();

            if (!payoutSnap.exists) {
                return NextResponse.json({ success: false, message: t("Payout request not found in database") }, { status: 404 });
            }

            const payoutData = payoutSnap.data();
            const userId = payoutData?.userId;
            const amount = payoutData?.amount;

            // 2. التعامل مع الحالات الواردة من كاشير بدقة
            if (status === 'INITIATED') {
                await payoutRef.update({
                    status: 'initiated',
                    transferId: transferId || null,
                    updatedAt: FieldValue.serverTimestamp()
                });

            } else if (status === 'TRANSFERRED') {
                await payoutRef.update({
                    status: 'completed',
                    transferId: transferId || null,
                    updatedAt: FieldValue.serverTimestamp()
                });

                await adminDb.collection('notifications').add({
                    userId: userId,
                    targetUserId: userId,
                    title: t('✅ تم تحويل الأرباح بنجاح'),
                    message: `${t('تم إرسال مبلغ')} ${amount} ${t('ج.م إلى وسيلة الدفع الخاصة بك بنجاح عبر بوابة كاشير.')}`,
                    type: 'payout_success',
                    isRead: false,
                    link: '/payments',
                    createdAt: FieldValue.serverTimestamp()
                });

            } else if (status === 'FAILED') {
                await payoutRef.update({
                    status: 'failed',
                    transferId: transferId || null,
                    updatedAt: FieldValue.serverTimestamp()
                });

                // رد المبلغ المجمد إلى محفظة المستخدم مرة أخرى
                const userRef = adminDb.collection('users').doc(userId);
                await userRef.update({
                    walletBalance: FieldValue.increment(amount),
                    updatedAt: FieldValue.serverTimestamp()
                });

                await adminDb.collection('notifications').add({
                    userId: userId,
                    targetUserId: userId,
                    title: t('❌ فشل تحويل الأرباح'),
                    message: `${t('عذراً، فشل تحويل مبلغ')} ${amount} ${t('ج.م عبر البوابة وتم إرجاع المبلغ لمحفظتك.')}`,
                    type: 'payout_failed',
                    isRead: false,
                    link: '/payments',
                    createdAt: FieldValue.serverTimestamp()
                });
            }

            return NextResponse.json({ success: true, message: t("Payout webhook processed successfully") });
        }

        // 3. معالجة ويب هوك المدفوعات العادي (Payment Webhook - Pay-In)
        const { event, data } = body;
        if (event === 'payment.successful' || data?.status === 'SUCCESS') {
            const orderId = data.orderMerchantId || data.merchantOrderId; 
            const amountPaid = Number(data.amount || 0);
            const creditedAmount = Number((amountPaid * WALLET_TOPUP_CREDIT_RATE).toFixed(2));
            const currency = data.currency || "EGP";
            const transactionId = data.transactionId || data.paymentId || t("غير متاح");
            const userId = data.customer?.reference || data.merchantOrderId; 
            const paymentDate = new Date().toLocaleString(language === 'en' ? 'en-US' : 'ar-EG', { timeZone: 'Africa/Cairo' });

            const adminDb = getAdminDb();

            let targetUserId = userId || "general";
            let isWalletTopUp = false;

            if (orderId) {
                const topUpRef = adminDb.collection("wallet_topups").doc(String(orderId));
                const topUpSnap = await topUpRef.get();

                if (topUpSnap.exists) {
                    isWalletTopUp = true;
                    const topUpData = topUpSnap.data();
                    targetUserId = topUpData?.userId || targetUserId;

                    if (topUpData?.status !== "completed" && creditedAmount > 0 && targetUserId !== "general") {
                        await adminDb.runTransaction(async (tx) => {
                            const freshTopUp = await tx.get(topUpRef);
                            if (!freshTopUp.exists || freshTopUp.data()?.status === "completed") return;

                            const userRef = adminDb.collection("users").doc(targetUserId);
                            tx.set(userRef, {
                                walletBalance: FieldValue.increment(creditedAmount),
                                updatedAt: FieldValue.serverTimestamp(),
                            }, { merge: true });

                            tx.update(topUpRef, {
                                status: "completed",
                                grossAmount: amountPaid,
                                creditedAmount: creditedAmount,
                                creditRate: WALLET_TOPUP_CREDIT_RATE,
                                transactionId: transactionId,
                                paidAt: FieldValue.serverTimestamp(),
                            });
                        });
                    }
                }
            }

            const receiptBody = `
=========================
    ${t('إيصال سداد إلكتروني')}
=========================
${t('رقم العملية / الطلب')} ${orderId}
${t('رقم معاملة البوابة')} ${transactionId}
${t('المبلغ المدفوع')} ${amountPaid} ${currency}
${isWalletTopUp ? `${t('الرصيد المضاف للمحفظة (90%)')} ${creditedAmount} ${currency}` : ''}
${t('تاريخ السداد')} ${paymentDate}
${t('حالة العملية')} ${t('تم الدفع بنجاح (مؤكد)')}
-------------------------
${t('شكراً لاستخدامك LawyerLiveAI')}
            `.trim();

            await adminDb.collection("messages").add({
                userId: targetUserId,
                targetUserId: targetUserId,
                title: t("إيصال سداد 🧾"),
                body: receiptBody,
                isReceipt: true,
                timestamp: new Date().toISOString(),
                read: false
            });

            // طباعة الإيصال وتفاصيله بـ addDoc في notifications بالـ targetUserId اللي دفع
            await adminDb.collection("notifications").add({
                userId: targetUserId,
                targetUserId: targetUserId,
                title: t("إيصال سداد وتم الدفع بنجاح 🧾"),
                message: isWalletTopUp
                    ? `${t('تم دفع مبلغ')} ${amountPaid} ${currency} ${t('بنجاح، وإضافة')} ${creditedAmount} ${currency} ${t('(90%) إلى محفظتك.')}`
                    : `${t('تم دفع مبلغ')} ${amountPaid} ${currency} ${t('بنجاح، وتم إصدار إيصال السداد.')}`,
                type: "payment_success",
                isReceipt: true,
                receiptDetails: {
                    orderId: orderId || null,
                    transactionId: transactionId,
                    amountPaid: amountPaid,
                    creditedAmount: isWalletTopUp ? creditedAmount : amountPaid,
                    currency: currency,
                    paymentDate: paymentDate,
                    status: "paid",
                    isWalletTopUp: isWalletTopUp
                },
                receiptBody: receiptBody,
                isRead: false,
                read: false,
                link: "/payments",
                timestamp: new Date().toISOString(),
                createdAt: FieldValue.serverTimestamp()
            });

            return NextResponse.json({ success: true, message: t("Payment webhook processed and receipt generated successfully") });
        }

        return NextResponse.json({ success: false, message: t("Unhandled webhook event status") });

    } catch (error: any) {
        console.error("Webhook processing error:", error);
        return NextResponse.json({ success: false, error: error.message || t("Webhook error") }, { status: 500 });
    }
}