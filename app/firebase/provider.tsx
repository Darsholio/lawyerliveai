'use client';

import React, { createContext, useContext, ReactNode, useMemo, useState, useEffect, DependencyList } from 'react';
import { FirebaseApp } from 'firebase/app';
import { Firestore, onSnapshot, QuerySnapshot, DocumentSnapshot, Query, DocumentReference } from 'firebase/firestore';
import { Auth, User, onAuthStateChanged } from 'firebase/auth';

// 1. الواجهات (Interfaces)
interface FirebaseProviderProps {
  children: ReactNode;
  firebaseApp: FirebaseApp;
  firestore: Firestore;
  auth: Auth;
}

interface UserAuthState {
  user: User | null;
  isUserLoading: boolean;
  userError: Error | null;
}

export interface FirebaseContextState {
  areServicesAvailable: boolean;
  firebaseApp: FirebaseApp | null;
  firestore: Firestore | null;
  auth: Auth | null;
  user: User | null;
  isUserLoading: boolean;
  userError: Error | null;
}

// 2. إنشاء الـ Context
export const FirebaseContext = createContext<FirebaseContextState | undefined>(undefined);

// 3. مكون الـ Provider الرئيسي
export const FirebaseProvider: React.FC<FirebaseProviderProps> = ({
  children,
  firebaseApp,
  firestore,
  auth,
}) => {
  const [userAuthState, setUserAuthState] = useState<UserAuthState>({
    user: null,
    isUserLoading: true,
    userError: null,
  });

  useEffect(() => {
    if (!auth) return;

    const unsubscribe = onAuthStateChanged(
      auth,
      (firebaseUser) => {
        setUserAuthState({ user: firebaseUser, isUserLoading: false, userError: null });
      },
      (error) => {
        setUserAuthState({ user: null, isUserLoading: false, userError: error });
      }
    );
    return () => unsubscribe();
  }, [auth]);

  const contextValue = useMemo((): FirebaseContextState => ({
    areServicesAvailable: !!(firebaseApp && firestore && auth),
    firebaseApp,
    firestore,
    auth,
    user: userAuthState.user,
    isUserLoading: userAuthState.isUserLoading,
    userError: userAuthState.userError,
  }), [firebaseApp, firestore, auth, userAuthState]);

  return (
    <FirebaseContext.Provider value={contextValue}>
      {children}
    </FirebaseContext.Provider>
  );
};

// 4. الـ Hooks المصدرة (Exports)

export const useFirebase = () => {
  const context = useContext(FirebaseContext);
  if (context === undefined) {
    throw new Error('useFirebase must be used within a FirebaseProvider.');
  }
  return context;
};

export const useUser = () => {
  const { user, isUserLoading, userError, auth } = useFirebase();
  return { user, isUserLoading, userError, auth };
};

export const useFirestore = () => {
  const { firestore } = useFirebase();
  if (!firestore) throw new Error("Firestore not initialized");
  return firestore;
};

export const useAuth = () => {
  const { auth } = useFirebase();
  if (!auth) throw new Error("Auth not initialized");
  return auth;
};

export function useMemoFirebase<T>(factory: () => T, deps: DependencyList): T {
  return useMemo(factory, deps);
}

// --- إضافة الـ Hooks اللي كانت ناقصة ومسببة أخطاء في الـ Header والـ Listener ---

/**
 * Hook لمراقبة وثيقة واحدة (عشان الـ UserStatusListener يشتغل)
 */
export function useDoc<T = any>(docRef: DocumentReference | null) {
  const [data, setData] = useState<T | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<any>(null);

  useEffect(() => {
    if (!docRef) {
      setIsLoading(false);
      return;
    }

    const unsubscribe = onSnapshot(
      docRef,
      (docSnap: DocumentSnapshot) => {
        setData(docSnap.exists() ? (docSnap.data() as T) : null);
        setIsLoading(false);
      },
      (err) => {
        console.error("Error in useDoc:", err);
        setError(err);
        setIsLoading(false);
      }
    );

    return () => unsubscribe();
  }, [docRef?.path]); // الاعتماد على مسار الوثيقة لضمان دقة التحديث

  return { data, isLoading, error };
}

/**
 * Hook لمراقبة مجموعة أو استعلام (عشان الإشعارات في الـ Header تشتغل)
 */
export function useCollection<T = any>(queryRef: Query | null) {
  const [data, setData] = useState<T[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<any>(null);

  useEffect(() => {
    if (!queryRef) {
      setIsLoading(false);
      return;
    }

    const unsubscribe = onSnapshot(
      queryRef,
      (snapshot: QuerySnapshot) => {
        const docs = snapshot.docs.map((doc) => ({
          id: doc.id,
          ...(doc.data() as T),
        }));
        setData(docs);
        setIsLoading(false);
      },
      (err) => {
        console.error("Error in useCollection:", err);
        setError(err);
        setIsLoading(false);
      }
    );

    return () => unsubscribe();
  }, [queryRef ? JSON.stringify(queryRef) : null]); // مراقبة الاستعلام بعناية

  return { data, isLoading, error };
}