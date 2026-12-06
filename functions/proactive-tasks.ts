import { onSchedule } from "firebase-functions/v2/scheduler";
import * as admin from 'firebase-admin';
import { logger } from "firebase-functions";

if (!admin.apps.length) {
    admin.initializeApp();
}

export const proactiveTaskAnalysis = onSchedule("0 20 * * *", async (event) => {
    const firestore = admin.firestore();
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(0, 0, 0, 0);

    const endOfTomorrow = new Date(tomorrow);
    endOfTomorrow.setHours(23, 59, 59, 999);

    try {
        const tasksSnapshot = await firestore.collection('tasks')
            .where('time', '>=', tomorrow)
            .where('time', '<=', endOfTomorrow)
            .get();

        if (tasksSnapshot.empty) {
            logger.info("لا توجد مهام لبكرة.");
            return;
        }

        for (const taskDoc of tasksSnapshot.docs) {
            const taskData = taskDoc.data();
            const lawyerId = taskData.assignedLawyerId;

            // بدلاً من الـ import، سنعتمد على أن التطبيق سيعالج التحليل لاحقاً 
            // أو يمكنك كتابة برومبت مباشر هنا لـ Gemini إذا أردت
            
            const notificationBody = `تذكير بمهمة غداً: "${taskData.description}". المساعد الذكي يراجع التفاصيل الآن، تفقد الأجندة الذكية لمزيد من الخطوات.`;

            const lawyerDoc = await firestore.collection('users').doc(lawyerId).get();
            const fcmToken = lawyerDoc.data()?.fcmToken;

            if (fcmToken) {
                await admin.messaging().send({
                    token: fcmToken,
                    notification: {
                        title: '🔔 تنبيه المساعد الذكي',
                        body: notificationBody,
                    }
                });
            }
        }
    } catch (error) {
        logger.error('خطأ في التحليل الاستباقي:', error);
    }
});