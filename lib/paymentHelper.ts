interface PaymentParams {
    amount: number;
    orderId: string;
    userId: string;
    toast: any;
}

export const handleUnifiedPayment = async ({ amount, orderId, userId, toast }: PaymentParams) => {
    try {
        const res = await fetch('/api/payment', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                amount: amount,
                currency: "EGP",
                orderId: orderId,
                userId: userId
            })
        });

        const data = await res.json();

        if (data.success && data.paymentUrl) {
            toast({
                title: "جاري الانتقال للدفع...",
                description: `تتم معالجة مبلغ ${amount} $ عبر كاشير.`,
            });
            window.location.href = data.paymentUrl;
        } else {
            throw new Error(data.error || "فشل إنشاء جلسة الدفع");
        }
    } catch (error: any) {
        toast({
            variant: "destructive",
            title: "خطأ في المعاملة المالية",
            description: error.message || "تعذر بدء عملية السداد.",
        });
    }
};