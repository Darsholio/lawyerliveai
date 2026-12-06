'use client';

import React, { useState, useEffect, useRef } from 'react';
import { db, auth } from '@/lib/firebase';
import { collection, addDoc, serverTimestamp, getDoc, doc, query, where, onSnapshot } from 'firebase/firestore';
import { useRouter } from 'next/navigation';
import { 
  Scale, ArrowRight, Send, Loader2, AlertCircle, 
  MapPin, Gavel, FileText, CheckCircle 
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/app/hooks/use-toast';

export default function NewConsultationPage() {
  const [formData, setFormData] = useState({
    subject: '',
    description: '',
    city: 'القاهرة',
  });
  const [loading, setLoading] = useState(false);
  const [clientName, setClientName] = useState('موكل');
  const router = useRouter();
  const { toast } = useToast();
  
  // مرجع لملف الصوت عشان ميتكرر كذا مرة في الذاكرة
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // 1. نظام "الرادار" المركزي للصوت داخل الصفحة (مع مراعاة تصفية النطاق/المدينة لو متوفرة)
  useEffect(() => {
    // تجهيز النغمة الخاصة بك
    if (!audioRef.current) {
      audioRef.current = new Audio('/lawyerliveaiTone.mp3');
      audioRef.current.volume = 1.0;
    }

    const user = auth.currentUser;
    if (!user) return;

    // مراقبة جدول الإشعارات الجديدة
    const q = query(
      collection(db, 'notifications'),
      where('userId', 'in', [user.uid, 'all_lawyers'])
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      // لو فيه إشعار جديد انضاف.. زمر فوراً
      const hasNew = snapshot.docChanges().some(change => change.type === "added");
      
      if (hasNew && audioRef.current) {
        audioRef.current.currentTime = 0; // يبدأ من الأول لو شغال
        audioRef.current.play().catch(() => {
          console.log("المتصفح يطلب نقرة لتفعيل الصوت");
        });
      }
    });

    return () => unsubscribe();
  }, []);

  // 2. جلب بيانات العميل للتأكد من الهوية
  useEffect(() => {
    const fetchUserData = async () => {
      const user = auth.currentUser;
      if (user) {
        const userDoc = await getDoc(doc(db, 'users', user.uid));
        if (userDoc.exists()) {
          setClientName(userDoc.data().firstName || 'موكل');
          // لو حابين نسحب مدينة العميل الافتراضية من بروفايله تلقائياً:
          if (userDoc.data().location) {
            setFormData(prev => ({ ...prev, city: userDoc.data().location }));
          }
        }
      } else {
        router.push('/login');
      }
    };
    fetchUserData();
  }, [router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.subject || !formData.description) {
      toast({ variant: "destructive", title: "بيانات ناقصة", description: "برجاء ملء كافة الخانات" });
      return;
    }

    setLoading(true);

    try {
      const user = auth.currentUser;
      if (!user) throw new Error("User not authenticated");

      // الخطوة أ: حفظ الطلب في جدول الاستشارات مع المدينة والنطاق
      const requestRef = await addDoc(collection(db, 'consultation_requests'), {
        clientId: user.uid,
        clientName: clientName,
        subject: formData.subject,
        description: formData.description,
        city: formData.city,
        status: 'new',
        createdAt: serverTimestamp(),
      });

      // الخطوة ب: إرسال الإشعار وتمرير الـ targetCity لتوجيه الجرس للمحامين في نفس المدينة فقط
      await addDoc(collection(db, 'notifications'), {
        userId: 'all_lawyers',
        targetCity: formData.city, // 🎯 حفظ المدينة لتتم تصفيتها في الهيدر وصفحة المهمات للمحامي المعني
        title: '🚨 طلب استشارة جديد',
        message: `الموكل ${clientName} يطلب استشارة في: ${formData.subject} (${formData.city})`,
        type: 'task',
        requestId: requestRef.id,
        isRead: {}, // ✅ تم التعديل هنا ليكون كائناً فارغاً
        createdAt: serverTimestamp(),
      });

      toast({
        title: "تم إرسال طلبك بنجاح ✅",
        description: "سيصلك تنبيه فور قيام أحد المستشارين بتقديم عرض سعر",
      });

      router.push('/client/dashboard');

    } catch (error) {
      console.error("Error submitting request:", error);
      toast({ variant: "destructive", title: "خطأ", description: "فشل إرسال الطلب" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] pt-24 px-4 pb-12" dir="rtl">
      <div className="max-w-xl mx-auto space-y-8">
        
        {/* الهيدر */}
        <div className="flex items-center justify-between">
          <Button variant="ghost" onClick={() => router.back()} className="rounded-2xl w-12 h-12 p-0 bg-white shadow-sm">
            <ArrowRight size={24} className="text-slate-600" />
          </Button>
          <div className="text-center">
            <h1 className="text-xl font-black text-slate-900">طلب استشارة قانونية</h1>
            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-[0.2em]">جيمني 2 - المسار السريع</p>
          </div>
          <div className="w-12 h-12 bg-indigo-600 rounded-2xl flex items-center justify-center text-white shadow-lg shadow-indigo-100">
            <Scale size={24} />
          </div>
        </div>

        {/* نموذج الطلب */}
        <form onSubmit={handleSubmit} className="space-y-6 bg-white p-8 rounded-[3rem] shadow-sm border border-slate-100">
          
          <div className="space-y-4">
            <label className="flex items-center gap-2 font-black text-slate-700 text-sm px-2">
              <Gavel size={18} className="text-indigo-600" />
              نوع القضية / التخصص
            </label>
            <Input 
              placeholder="مثال: أحوال شخصية، مدني، تجاري..." 
              value={formData.subject}
              onChange={(e) => setFormData({...formData, subject: e.target.value})}
              className="h-14 rounded-2xl bg-slate-50 border-transparent focus:bg-white focus:border-indigo-500 transition-all font-bold"
            />
          </div>

          <div className="space-y-4">
            <label className="flex items-center gap-2 font-black text-slate-700 text-sm px-2">
              <MapPin size={18} className="text-rose-500" />
              المدينة أو النطاق الجغرافي
            </label>
            <Input 
              placeholder="مثال: القاهرة" 
              value={formData.city}
              onChange={(e) => setFormData({...formData, city: e.target.value})}
              className="h-14 rounded-2xl bg-slate-50 border-transparent focus:bg-white focus:border-indigo-500 transition-all font-bold"
            />
          </div>

          <div className="space-y-4">
            <label className="flex items-center gap-2 font-black text-slate-700 text-sm px-2">
              <FileText size={18} className="text-amber-500" />
              تفاصيل المشكلة القانونية
            </label>
            <Textarea 
              placeholder="اكتب هنا ملخصاً للمشكلة ليتمكن المحامي من تقييمها..." 
              rows={5}
              value={formData.description}
              onChange={(e) => setFormData({...formData, description: e.target.value})}
              className="rounded-[2rem] bg-slate-50 border-transparent focus:bg-white focus:border-indigo-500 transition-all font-bold resize-none p-6"
            />
          </div>

          <div className="bg-indigo-50 p-6 rounded-[2rem] border border-indigo-100 flex items-start gap-4">
             <div className="p-2 bg-white rounded-xl text-indigo-600 shadow-sm"><AlertCircle size={20} /></div>
             <p className="text-[11px] text-indigo-800 font-bold leading-relaxed">
               بمجرد إرسال الطلب، سيتم تنبيه نخبة من المحامين المتخصصين في نطاقك الجغرافي عبر نغمة التنبيه الفورية.
             </p>
          </div>

          <Button 
            type="submit" 
            disabled={loading}
            className="w-full h-16 bg-slate-900 hover:bg-indigo-600 text-white rounded-[2rem] font-black text-lg gap-3 transition-all shadow-xl shadow-slate-100"
          >
            {loading ? <Loader2 className="animate-spin" /> : <Send size={22} />}
            إرسال الطلب للمستشارين
          </Button>
        </form>

        <footer className="text-center opacity-30">
           <div className="flex justify-center gap-2 items-center text-[10px] font-black uppercase tracking-widest text-slate-400">
              <CheckCircle size={12} /> نظام التنبيهات الصوتي v2.0
           </div>
        </footer>
      </div>
    </div>
  );
}