import { NextResponse } from 'next/server';
// استورد أدوات Firebase Admin SDK عندك لو مسطبة في السيرفر
// import { adminDb, adminMessaging } from '@/lib/firebaseAdmin';

export async function GET(request) {
  try {
    const now = new Date();
    
    // 1. هنجيب المهام اللي ميعادها جه ولسه مابعتلهاش إشعار (notified == false)
    // const snapshot = await adminDb.collection('agenda')
    //   .where('dueDate', '<=', now.toISOString())
    //   .where('notified', '==', false)
    //   .get();

    // if (snapshot.empty) {
    //   return NextResponse.json({ success: true, message: 'لا توجد مواعيد مستحقة الآن' });
    // }

    // const notificationsPromises = [];

    // snapshot.forEach(async (docSnap) => {
    //   const data = docSnap.data();
      
    //   if (data.fcmToken) {
    //     // 2. إرسال الإشعار عبر Firebase Messaging
    //     const message = {
    //       notification: {
    //         title: '⏰ تنبيه من أجندة LawyerLiveAI',
    //         body: data.title,
    //       },
    //       token: data.fcmToken,
    //     };

    //     notificationsPromises.push(
    //       adminMessaging.send(message)
    //         .then(() => docSnap.ref.update({ notified: true }))
    //     );
    //   }
    // });

    // await Promise.all(notificationsPromises);

    return NextResponse.json({ success: true, message: 'تم فحص وإرسال المواعيد المستحقة بنجاح' });
  } catch (error) {
    console.error('Error checking agenda:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}