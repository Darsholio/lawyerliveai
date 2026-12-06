'use client';
    
import {
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  CollectionReference,
  DocumentReference,
  SetOptions,
} from 'firebase/firestore';

// تصحيح المسارات بناءً على هيكلة مشروعك (مجلد app/firebase)
import { errorEmitter } from '@/app/firebase/error-emitter';

/**
 * دالة مساعدة لإنشاء كائن الخطأ محلياً لتجنب استيراد ملفات مفقودة
 */
const createPermissionError = (path: string, operation: string, data?: any) => {
  return {
    message: `Permission denied for ${operation} at ${path}`,
    code: 'permission-denied',
    path,
    operation,
    requestResourceData: data
  };
};

export function setDocumentNonBlocking(docRef: DocumentReference, data: any, options: SetOptions) {
  setDoc(docRef, data, options).catch(error => {
    errorEmitter.emit(
      'permission-error',
      createPermissionError(docRef.path, 'write', data)
    );
  });
}

export function addDocumentNonBlocking(colRef: CollectionReference, data: any) {
  return addDoc(colRef, data).catch(error => {
      errorEmitter.emit(
        'permission-error',
        createPermissionError(colRef.path, 'create', data)
      );
    });
}

export function updateDocumentNonBlocking(docRef: DocumentReference, data: any) {
  updateDoc(docRef, data).catch(error => {
      errorEmitter.emit(
        'permission-error',
        createPermissionError(docRef.path, 'update', data)
      );
    });
}

export function deleteDocumentNonBlocking(docRef: DocumentReference) {
  deleteDoc(docRef).catch(error => {
      errorEmitter.emit(
        'permission-error',
        createPermissionError(docRef.path, 'delete')
      );
    });
}