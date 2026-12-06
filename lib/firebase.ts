import { initializeApp, getApps, getApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { getAuth, setPersistence, browserLocalPersistence } from 'firebase/auth'; // استخدام الـ LocalPersistence العادي والأكثر استقراراً
import { getMessaging, isSupported } from 'firebase/messaging';

const firebaseConfig = {
  apiKey: "AIzaSyBCp_pC2Pl_Kr_VToN0f3RDzqPDXd05CJA", 
  authDomain: "studio-4874747706-60478.firebaseapp.com",
  projectId: "studio-4874747706-60478",
  storageBucket: "studio-4874747706-60478.firebasestorage.app",
  messagingSenderId: "131423562626",
  appId: "1:131423562626:web:00b73ec0b9ee9a3cc47d9b"
};

const firebaseApp = !getApps().length ? initializeApp(firebaseConfig) : getApp();
const db = getFirestore(firebaseApp);
const auth = getAuth(firebaseApp);

// استخدام browserLocalPersistence لأنه آمن ولا يسبب تعارض في الـ WebView
if (typeof window !== 'undefined') {
  setPersistence(auth, browserLocalPersistence).catch((error) => {
    console.error("Auth persistence error:", error);
  });
}

let messaging: any = null;
if (typeof window !== 'undefined') {
  isSupported().then((supported) => {
    if (supported) {
      messaging = getMessaging(firebaseApp);
    }
  });
}

export { firebaseApp, db, auth, messaging };

export function initializeFirebase() {
    return { app: firebaseApp, firestore: db, auth, messaging };
}