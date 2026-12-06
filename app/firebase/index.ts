'use client';

import { firebaseConfig } from './config';
import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore, enableIndexedDbPersistence, initializeFirestore } from 'firebase/firestore';
import { getMessaging, getToken, onMessage } from 'firebase/messaging'; // <-- تمت الإضافة لدعم الإشعارات

// الوظيفة الرئيسية لتشغيل الفايربيس
export function initializeFirebase() {
  if (getApps().length) {
    const app = getApp();
    const firestore = getFirestore(app);
    
    // تفعيل التخزين المحلي (Offline) بسلاسة
    if (typeof window !== 'undefined') {
        enableIndexedDbPersistence(firestore).catch((err) => {
            console.warn('Firestore persistence status:', err.code);
        });
    }

    return {
      app,
      auth: getAuth(app),
      firestore: firestore,
      messaging: (typeof window !== 'undefined' && 'serviceWorker' in navigator) ? getMessaging(app) : null // <-- تمت الإضافة
    };
  }

  const app = initializeApp(firebaseConfig);

  const firestore = initializeFirestore(app, {
    ignoreUndefinedProperties: true,
  });

  if (typeof window !== 'undefined') {
    enableIndexedDbPersistence(firestore).catch((err) => {
        console.warn('Firestore persistence status:', err.code);
    });
  }

  return {
    app,
    auth: getAuth(app),
    firestore: firestore,
    messaging: (typeof window !== 'undefined' && 'serviceWorker' in navigator) ? getMessaging(app) : null // <-- تمت الإضافة
  };
}

// تصدير النسخ الجاهزة للاستخدام المباشر في صفحاتك
const { app, auth, db, messaging } = (function() {
    const services = initializeFirebase();
    return {
        app: services.app,
        auth: services.auth,
        db: services.firestore,
        messaging: services.messaging
    };
})();

export { app, auth, db, messaging };