const admin = require("firebase-admin");
const { onDocumentUpdated, onDocumentCreated } = require("firebase-functions/v2/firestore");
const { onObjectFinalized } = require("firebase-functions/v2/storage");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { Storage } = require('@google-cloud/storage');
const sharp = require('sharp');
const path = require('path');
const os = require('os');
const fs = require('fs');

if (!admin.apps.length) {
    admin.initializeApp();
}

const gcs = new Storage();

// --- وظيفة الـ Cleanup للمواقع ---
exports.clearTomorrowsLocation = onSchedule({
    schedule: "0 0 * * *",
    timeZone: "UTC"
}, async (event) => {
    const db = admin.firestore();
    const usersRef = db.collection('users');
    
    const snapshot = await usersRef.where('tomorrowsLocation', '!=', null).get();

    if (snapshot.empty) {
        console.log('لا يوجد بيانات للمسح اليوم.');
        return;
    }

    const batch = db.batch();
    snapshot.docs.forEach(doc => {
        batch.update(doc.ref, { tomorrowsLocation: admin.firestore.FieldValue.delete() });
    });

    await batch.commit();
    console.log(`تم مسح ${snapshot.size} من مواقع الغد بنجاح.`);
});


// دالة حساب المسافة بين نقطتين بالإحداثيات عشان الاشعارات (بالكيلومتر)
function calculateDistance(loc1, loc2) {
    if (!loc1 || !loc2) return 999999;
    const R = 6371; // نصف قطر الأرض بالكيلومتر
    const dLat = (loc2.lat - loc1.lat) * (Math.PI / 180);
    const dLon = (loc2.lng - loc1.lng) * (Math.PI / 180);
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(loc1.lat * (Math.PI / 180)) * Math.cos(loc2.lat * (Math.PI / 180)) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

// --- وظيفة استقبال وإرسال إشعارات النظام الفورية ---
exports.sendPushForNotifications = onDocumentCreated("notifications/{docId}", async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;

    const data = snapshot.data();
    const db = admin.firestore();

    try {
        // --- أولاً: معالجة الإشعارات المكانية (لو الوثيقة تحتوي على location وليست موجهة لـ targetUserId مباشر) ---
        if (data.location && !data.targetUserId && !data.userId) {
            const usersSnapshot = await db.collection('users').get();
            const batch = db.batch();
            let matchedCount = 0;

            usersSnapshot.forEach((uDoc) => {
                // استبعاد المرسل نفسه
                if (data.senderId && uDoc.id === data.senderId) return;

                const uData = uDoc.data();
                const targetLoc = uData.currentLocation;
                const isLawyer = (uData.userType === 'lawyer' || uData.role === 'lawyer');

                if (targetLoc && isLawyer) {
                    const distance = calculateDistance(targetLoc, data.location);
                    if (distance <= 10) { // نطاق 10 كيلومتر
                        // إنشاء مستند إشعار مستقل لكل محامي قريب بنفس الأطمبة الجاهزة في المستند الأصلي
                        const newNotifRef = db.collection('notifications').doc();
                        batch.set(newNotifRef, {
                            targetUserId: uDoc.id,
                            type: data.type || "general",
                            title: data.title,
                            message: data.message,
                            requestId: data.requestId || event.params.docId,
                            location: data.location,
                            read: false,
                            createdAt: admin.firestore.FieldValue.serverTimestamp()
                        });
                        matchedCount++;
                    }
                }
            });

            if (matchedCount > 0) {
                await batch.commit();
                console.log(`تم توزيع الإشعار المكاني جغرافياً على ${matchedCount} محامي بنجاح.`);
            }

            // حذف المستند المؤقت الأصلي لمنع تكرار المعالجة
            await snapshot.ref.delete();
            return;
        }

        // --- ثانياً: الهيكل الأساسي المعتمد للإشعارات المباشرة ---
        const targetUserId = data.targetUserId || data.userId;
        const senderId = data.senderId || data.clientId || data.creatorId; 

        if (!targetUserId) {
            await snapshot.ref.update({ pushed: true });
            return;
        }

        let tokensToSend = [];

        // دالة مساعدة لاستخراج أي شكل من أشكال التوكنات المتاحة في مستند المستخدم
        const extractTokens = (uData) => {
            let tList = [];
            if (uData.fcmToken) tList.push(uData.fcmToken);
            if (uData.activeDeviceToken) tList.push(uData.activeDeviceToken);
            if (uData.deviceToken) tList.push(uData.deviceToken);
            // لو التوكنات متخزنة في مصفوفة أو مكان تاني
            if (Array.isArray(uData.tokens)) tList.push(...uData.tokens);
            return tList;
        };

        if (targetUserId === 'all_lawyers') {
            const lawyersSnapshot = await db.collection('users').where('userType', '==', 'lawyer').get();
            lawyersSnapshot.forEach(userDoc => {
                const uData = userDoc.data();
                
                // استبعاد المرسل نفسه
                if (senderId && userDoc.id === senderId) return; 

                const userTokens = extractTokens(uData);
                if (userTokens.length > 0) {
                    tokensToSend.push(...userTokens);
                }
            });
        } else {
            if (senderId && targetUserId === senderId) {
                await snapshot.ref.update({ pushed: true });
                return;
            }

            const userDoc = await db.collection('users').doc(targetUserId).get();
            if (userDoc.exists) {
                const uData = userDoc.data();
                const userTokens = extractTokens(uData);
                if (userTokens.length > 0) {
                    tokensToSend.push(...userTokens);
                }
            }
        }

        // تصفية التوكنات لو فيه تكرار
        tokensToSend = [...new Set(tokensToSend)];

        if (tokensToSend.length > 0) {
            const notifTitle = data.title || '🔔 تنبيه جديد من LawyerLiveAI';
            const notifBody = data.message || data.body || 'لديك تحديث جديد في المنصة';

            // 🚀 الاعتماد حصرياً على الـ data payload لتفعيل الإشعار العائم عبر Native Service
            const message = {
                data: {
                    title: notifTitle,
                    body: notifBody,
                    type: data.type || 'general',
                },
                android: {
                    priority: 'high',
                },
                tokens: tokensToSend,
            };

            const response = await admin.messaging().sendEachForMulticast(message);
            console.log(`تم إرسال إشعار النظام الفعلي للوثيقة: ${event.params.docId} - النجاح: ${response.successCount}`);
        }

        await snapshot.ref.update({ pushed: true });

    } catch (error) {
        console.error("خطأ أثناء إرسال إشعار الـ notifications:", error);
    }
});

// --- وظيفة فحص مواعيد الأجندة وإرسال التنبيهات ---
exports.checkAgendaAndNotify = onSchedule({
    schedule: "every 1 minutes",
    timeZone: "UTC" 
}, async (event) => {
    const now = new Date();
    const db = admin.firestore();
    
    try {
        const snapshot = await db.collectionGroup('personal_tasks')
            .where('dueDate', '<=', now.toISOString())
            .where('status', '==', 'pending')
            .get();

        if (snapshot.empty) {
            return null;
        }

        const notificationsPromises = snapshot.docs.map(async (docSnap) => {
            const data = docSnap.data();
            
            const pathSegments = docSnap.ref.path.split('/');
            const userId = pathSegments[1];

            let fcmToken = data.fcmToken;

            if (!fcmToken && userId) {
                const userDoc = await db.collection('users').doc(userId).get();
                if (userDoc.exists) {
                    fcmToken = userDoc.data().fcmToken || userDoc.data().activeDeviceToken;
                }
            }

            if (fcmToken) {
                const message = {
                    notification: {
                        title: '⏰ تنبيه موعد من أجندة LawyerLiveAI',
                        body: data.title || 'لديك مهمة حان وقتها الآن',
                    },
                    token: fcmToken,
                };

                await admin.messaging().send(message);
                await docSnap.ref.update({ status: 'notified', notified: true });
                console.log(`تم إرسال إشعار للمهمة: ${data.title}`);
            } else {
                await docSnap.ref.update({ status: 'notified', notified: true });
            }
        });

        await Promise.all(notificationsPromises);
        return null;
    } catch (error) {
        console.error("خطأ أثناء فحص المواعيد في الـ Cloud Function:", error);
        return null;
    }
});

// --- وظيفة معالجة الصور ---
exports.generateThumbnail = onObjectFinalized(async (event) => {
    const file = event.data;
    const filePath = file.name;
    const fileName = path.basename(filePath);
    
    if (!filePath.startsWith('profile-pictures/') || fileName.startsWith('thumb_')) {
        return;
    }

    const bucket = gcs.bucket(file.bucket);
    const tempFilePath = path.join(os.tmpdir(), fileName);
    const thumbnailPath = `profile-pictures/thumb_${fileName}`;

    await bucket.file(filePath).download({ destination: tempFilePath });

    await sharp(tempFilePath)
        .resize(200, 200)
        .toFile(path.join(os.tmpdir(), `thumb_${fileName}`));

    await bucket.upload(path.join(os.tmpdir(), `thumb_${fileName}`), {
        destination: thumbnailPath,
    });

    fs.unlinkSync(tempFilePath);
    fs.unlinkSync(path.join(os.tmpdir(), `thumb_${fileName}`));
});

// --- محرك تتبع ذكي وديناميكي لكل الجداول (Generic Audit Engine) ---
exports.auditChanges = onDocumentUpdated('{collectionId}/{docId}', async (event) => {
    const collectionId = event.params.collectionId;
    const docId = event.params.docId;
    
    // استبعاد جدول السجلات والإشعارات
    if (collectionId === 'audit_logs' || collectionId === 'notifications') return;

    const snapshot = event.data;
    if (!snapshot) return;

    const newData = snapshot.after.data();
    const oldData = snapshot.before.data();

    // استخراج بيانات الجهاز
    const activeDeviceId = newData.activeDeviceId || newData.deviceId || oldData.activeDeviceId || "غير معروف";
    
    // تحديد هوية الفاعل أو المستند
    let userId = (collectionId === 'users') ? docId : (newData.userId || newData.clientId || newData.lawyerId || newData.senderId || "N/A");
    
    let fullName = "غير معروف/زائر";
    let nationalId = "N/A";
    let userRole = "guest";

    if (userId !== "N/A" && userId.length < 50) {
        try {
            const userDoc = await admin.firestore().collection('users').doc(userId).get();
            if (userDoc.exists) {
                const userData = userDoc.data();
                fullName = `${userData.firstName || ''} ${userData.lastName || ''}`.trim() || userData.name || fullName;
                nationalId = userData.nationalId || "N/A";
                userRole = userData.userType || userData.role || "client";
            }
        } catch (e) {
            console.error("Error fetching user data:", e);
        }
    }

    const isGuest = userId === "N/A" || userRole === "guest" || newData.isGuest === true;

    // --- الفكرة العبقرية: مقارنة ديناميكية لأي حقول تم تغييرها في أي مستند ---
    let changedFieldsSummary = [];
    let isSignificantChange = false;

    // استثناء حقول التحديث الروتينية لو مش عايزاها تزعج السجلات (مثل وقت التحديث فقط)
    const ignoredFields = ['updatedAt', 'lastSeen', 'timestamp', 'fcmToken'];

    for (const key of Object.keys(newData)) {
        if (ignoredFields.includes(key)) continue;
        
        const oldValue = JSON.stringify(oldData[key]);
        const newValue = JSON.stringify(newData[key]);
        
        if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
            isSignificantChange = true;
            // لو الكائن يحتوي على address نصي، نعرضه بوضوح
            let displayVal = newValue;
            if (newVal && typeof newVal === 'object' && newVal.address) {
                displayVal = `العنوان: ${newVal.address}`;
            }
            changedFieldsSummary.push(`تعديل الحقل [${key}] إلى (${displayVal})`);
        }
    }

    // لو مفيش تغيير حقيقي يستاهل التسجيل، اخرج وففر فلوس وسرعة
    if (!isSignificantChange) return;

    // صياغة التقرير الذكي تلقائياً
    let actionDetails = `تم تعديل مستند في جدول [${collectionId}] وتشمل التغييرات: ` + changedFieldsSummary.join(' | ');

    if (isGuest) {
        actionDetails = `[نشاط زائر صامت] رصد تفاعل لجهاز [Device ID: ${activeDeviceId}] في جدول ${collectionId}`;
    }

    // حفظ السجل في قاعدة البيانات
    await admin.firestore().collection('audit_logs').add({
        timestamp: admin.firestore.FieldValue.serverTimestamp(),
        collectionName: collectionId,
        targetDocId: docId,
        action: isGuest ? "guest_silent_track" : "update",
        userId: userId !== "N/A" ? userId : null,
        userName: fullName,
        userRole: userRole,
        nationalId: nationalId,
        activeDeviceId: activeDeviceId,
        isGuest: isGuest,
        details: actionDetails,
        oldStatus: oldData.accountStatus || oldData.status || null,
        newStatus: newData.accountStatus || newData.status || null,
        location: newData.location || newData.currentLocation || oldData.location || "غير متاح",
        amount: newData.amount || newData.walletBalance || newData.balance || null,
        walletBalanceAfter: newData.walletBalance || newData.balance || null
    });
});