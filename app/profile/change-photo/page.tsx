'use client';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { getAuth } from 'firebase/auth';
import { getStorage, ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { getFirestore, doc, updateDoc, getDoc } from 'firebase/firestore';
import { Loader2, Camera, ArrowRight, Check } from 'lucide-react';

export default function ChangePhotoPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(true);
  const [photoURL, setPhotoURL] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewURL, setPreviewURL] = useState<string | null>(null);

  useEffect(() => {
    const fetchUserData = async () => {
      try {
        const auth = getAuth();
        const user = auth.currentUser;
        if (!user) {
          router.push('/login');
          return;
        }

        const db = getFirestore();
        const userDoc = await getDoc(doc(db, 'users', user.uid));
        if (userDoc.exists()) {
          const data = userDoc.data();
          if (data.photoURL) {
            setPhotoURL(data.photoURL);
          }
        }
      } catch (err) {
        console.error("Error fetching user photo:", err);
      } finally {
        setFetching(false);
      }
    };

    fetchUserData();
  }, [router]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setSelectedFile(file);
      setPreviewURL(URL.createObjectURL(file));
    }
  };

  const handleUpload = async () => {
    if (!selectedFile) return;

    setLoading(true);
    try {
      const auth = getAuth();
      const user = auth.currentUser;
      if (!user) return;

      const storage = getStorage();
      const storageRef = ref(storage, `profile_photos/${user.uid}_${Date.now()}`);
      
      await uploadBytes(storageRef, selectedFile);
      const downloadURL = await getDownloadURL(storageRef);

      const db = getFirestore();
      await updateDoc(doc(db, 'users', user.uid), {
        photoURL: downloadURL
      });

      setPhotoURL(downloadURL);
      setSelectedFile(null);
      setPreviewURL(null);
      router.back();
    } catch (err) {
      console.error("Error uploading photo:", err);
    } finally {
      setLoading(false);
    }
  };

  if (fetching) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <Loader2 className="animate-spin text-amber-600" size={32} />
      </div>
    );
  }

  const currentImageToShow = previewURL || photoURL;

  return (
    <div className="min-h-screen bg-slate-50 dir-rtl p-4 flex flex-col items-center">
      {/* Header */}
      <div className="w-full max-w-md flex items-center justify-between py-4">
        <button 
          onClick={() => router.back()}
          className="p-2 rounded-full hover:bg-slate-200 transition-colors"
        >
          <ArrowRight size={24} className="text-slate-700" />
        </button>
        <h1 className="text-lg font-bold text-slate-800">تغيير الصورة الشخصية</h1>
        <div className="w-8" />
      </div>

      {/* Main Container */}
      <div className="w-full max-w-md bg-white rounded-2xl p-6 shadow-sm flex flex-col items-center mt-6">
        <div className="relative w-40 h-40 rounded-full overflow-hidden bg-slate-100 border-4 border-amber-500/20 flex items-center justify-center">
          {currentImageToShow ? (
            <img 
              src={currentImageToShow} 
              alt="صورة الملف الشخصي" 
              className="w-full h-full object-cover" 
            />
          ) : (
            <div className="text-slate-400 text-sm">لا توجد صورة</div>
          )}

          <label 
            htmlFor="photo-input" 
            className="absolute bottom-2 right-2 bg-amber-600 text-white p-2.5 rounded-full cursor-pointer shadow-md hover:bg-amber-700 transition-colors"
          >
            <Camera size={20} />
          </label>
          <input 
            id="photo-input" 
            type="file" 
            accept="image/*" 
            className="hidden" 
            onChange={handleFileChange} 
          />
        </div>

        <p className="text-sm text-slate-500 mt-4 text-center">
          اضغط على رمز الكاميرا لاختيار صورة جديدة من جهازك
        </p>

        {selectedFile && (
          <button
            onClick={handleUpload}
            disabled={loading}
            className="w-full mt-6 bg-amber-600 hover:bg-amber-700 text-white font-semibold py-3 px-4 rounded-xl flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="animate-spin" size={20} />
            ) : (
              <>
                <Check size={20} />
                <span>حفظ اة</span>
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
}