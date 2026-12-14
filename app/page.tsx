'use client';

console.log("Home Page is Here");
import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Hero } from '@/components/landing/hero';
import { 
  Menu, X, Users, Briefcase, PhoneCall, 
  FileText, ShieldCheck, Mail, HelpCircle, 
  Sparkles, MessageSquareQuote, Shield, 
  MessageCircle, Scale, Users2, Loader2, ArrowLeft
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { collection, addDoc, serverTimestamp, doc, getDoc } from 'firebase/firestore'; 
import { db, auth } from '@/lib/firebase'; 
import { onAuthStateChanged } from 'firebase/auth';
import { useLanguage } from '@/components/language-switcher';

const ROLE_CACHE_KEY = 'lawyer_live_user_role';
const LAST_PATH_CACHE_KEY = 'lawyer_live_last_path';

const getDashboardPathByRole = (role: unknown): string | null => {
  switch (role) {
    case 'admin':
      return '/admin/dashboard';
    case 'legal_consultant':
      return '/legal-consultant/dashboard';
    case 'lawyer':
      return '/lawyer/dashboard';
    case 'client':
      return '/client/dashboard';
    default:
      return null;
  }
};

const getSafeLastPathForRole = (lastPath: string | null, role: unknown): string | null => {
  if (!lastPath || typeof lastPath !== 'string') return null;
  if (!lastPath.startsWith('/') || lastPath.startsWith('//')) return null;

  const blockedPaths = [
    '/',
    '/login',
    '/signup',
    '/forgot-password',
    '/signup/pending-activation',
  ];
  if (blockedPaths.includes(lastPath)) return null;

  if (role === 'admin' && lastPath.startsWith('/admin')) return lastPath;
  if (role === 'legal_consultant' && lastPath.startsWith('/legal-consultant')) return lastPath;
  if (role === 'lawyer' && lastPath.startsWith('/lawyer')) return lastPath;
  if (role === 'client' && lastPath.startsWith('/client')) return lastPath;

  return null;
};

export default function LandingPage() {
  const router = useRouter();
  const { t } = useLanguage();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [activeModal, setActiveModal] = useState<'about' | 'terms' | 'privacy' | 'contact' | 'how' | 'features' | 'reviews' | 'jobs' | null>(null);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const { language, setLanguage } = useLanguage();

  const SUPER_ADMIN = "XHRJQedcrcVNpSHGCwUWiCwlQdq2";

  const [jobFormData, setJobFormData] = useState({ fullName: '', phone: '', email: '', summary: '' });
  const [isSubmitting, setIsSubmitting] = useState(false);

  // التفرقة بين: (1) مستخدم له حساب فيرجع لآخر حالة/داشبورد، (2) جديد/خارج فيبدأ بالرئيسية
  useEffect(() => {
    let isActive = true;
    let hasRedirected = false;

    const navigateForAuthenticatedUser = (roleValue: unknown) => {
      if (!isActive || hasRedirected || typeof roleValue !== 'string') return;
      const dashboardPath = getDashboardPathByRole(roleValue);
      if (!dashboardPath) return;

      let targetPath = dashboardPath;
      if (typeof window !== 'undefined') {
        localStorage.setItem(ROLE_CACHE_KEY, roleValue);
        const savedLastPath = localStorage.getItem(LAST_PATH_CACHE_KEY);
        const safeLast = getSafeLastPathForRole(savedLastPath, roleValue);
        if (safeLast) {
          targetPath = safeLast;
        }
      }

      hasRedirected = true;
      router.replace(targetPath);
    };

    if (typeof window !== 'undefined' && auth.currentUser) {
      const cachedRole = localStorage.getItem(ROLE_CACHE_KEY);
      if (cachedRole) {
        navigateForAuthenticatedUser(cachedRole);
      }
    }

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!isActive) return;

      if (user) {
        if (typeof window !== 'undefined') {
          const cachedRole = localStorage.getItem(ROLE_CACHE_KEY);
          if (cachedRole) {
            navigateForAuthenticatedUser(cachedRole);
          }
        }

        try {
          const userRef = doc(db, 'users', user.uid);
          const userDoc = await getDoc(userRef);

          if (!isActive) return;

          if (userDoc.exists()) {
            const userData = userDoc.data();
            const realRole = userData?.userType || userData?.role;
            if (realRole && getDashboardPathByRole(realRole)) {
              navigateForAuthenticatedUser(realRole);
              return;
            }
          }

          if (typeof window !== 'undefined') {
            localStorage.removeItem(ROLE_CACHE_KEY);
          }
          if (isActive && !hasRedirected) {
            setIsCheckingAuth(false);
          }
        } catch (err) {
          console.error("Root Auth Check Error:", err);
          if (isActive && !hasRedirected) {
            setIsCheckingAuth(false);
          }
        }
      } else {
        if (typeof window !== 'undefined') {
          localStorage.removeItem(ROLE_CACHE_KEY);
          localStorage.removeItem(LAST_PATH_CACHE_KEY);
        }
        if (isActive && !hasRedirected) {
          setIsCheckingAuth(false);
        }
      }
    });

    return () => {
      isActive = false;
      unsubscribe();
    };
  }, [router]);

  const handleJobSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      await addDoc(collection(db, 'messages'), {
        senderId: 'GUEST_USER',
        senderName: jobFormData.fullName,
        senderRole: 'job_seeker',
        senderEmail: jobFormData.email,
        receiverId: SUPER_ADMIN,
        subject: `${t('طلب توظيف')} : ${jobFormData.fullName}`,
        content: `${t('الاسم')}: ${jobFormData.fullName}\n${t('الهاتف')}: ${jobFormData.phone}\n${t('الايميل')}: ${jobFormData.email}\n${t('موجز الخبرات')}: ${jobFormData.summary}`,
        type: 'job_application',
        isRead: false,
        createdAt: serverTimestamp() 
      });
      window.alert(t('تم استلام طلبك بنجاح، وسنتواصل معك قريباً.'));
      setJobFormData({ fullName: '', phone: '', email: '', summary: '' });
      setActiveModal(null);
      setIsSubmitting(false);
    } catch (error) {
      window.alert(t('حدث خطأ أثناء الإرسال، حاول مرة أخرى.'));
      setIsSubmitting(false);
    }
  };

  const modalData = {
    features: { 
      title: t('أهم المميزات'), 
      content: (
        <div 
          className={`grid grid-cols-1 sm:grid-cols-2 gap-3 py-2 ${language === 'ar' ? 'text-right' : 'text-left'}`} 
          dir={language === 'ar' ? 'rtl' : 'ltr'}
        >
          <FeatureCard icon={<Shield size={18} />} title={t('مدفوعات آمنة')} desc={t('نظام دفع إلكتروني آمن وموثوق يضمن كامل حقوقك المالية.')} />
          <FeatureCard icon={<MessageCircle size={18} />} title={t('استشارات فورية')} desc={t('تواصل مباشر ولحظي مع نخبة من المحامين عبر الدردشة الحية.')} />
          <FeatureCard icon={<Scale size={18} />} title={t('عملاء وقضايا جدد')} desc={t('استقبل طلبات استشارات وقضايا جديدة لتوسيع نطاق عملك القانوني')} />
          <FeatureCard icon={<Users2 size={18} />} title={t('تعاون قانوني ذكي')} desc={t('اعثر على زميل لحضور جلسة نيابة عنك أو إنجاز مهام مشتركة بكل سهولة')} />
        </div>
      )
  },

    how: { 
     title: t('كيف يعمل التطبيق؟'), 
    content: (
      <div 
        className={`space-y-3 text-xs font-bold leading-relaxed ${language === 'ar' ? 'text-right' : 'text-left'}`} 
        dir={language === 'ar' ? 'rtl' : 'ltr'}
      >
        <p>1. <strong>{t('انشر طلبك أو استشارتك')}</strong> {t('قم بتسجيل تفاصيل حالتك القانونية أو طلب الخدمة بكل سهولة')}</p>
        <p>2. <strong>{t('تلقي العروض واختيار المحامي')}</strong> {t('سيعرض المحامون القريبون عروض الأسعار المناسبة، واختر الأنسب لك')}</p>
        <p>3. <strong>{t('الدردشة والإنجاز')}</strong> {t('افتح غرفة الدردشة أو التواصل مباشرة مع محامي لإتمام مهمتك و تقييم الخدمة')}</p>
      </div>
    ) 
  },

        contact: { 
          title: t("تواصل معنا"), 
          content: (
            <div 
              className={`space-y-2 text-xs font-bold ${language === 'ar' ? 'text-right' : 'text-left'}`} 
              dir={language === 'ar' ? 'rtl' : 'ltr'}
            >
              <p>{t('نحن هنا لمساعدتك والإجابة عن استفساراتك على مدار الساعة')}</p>
              <p>
                
                <a 
                  href="mailto:contact@lawyerliveai.com" 
                  className="text-indigo-600 hover:underline inline-block font-mono"
                >
                  contact@lawyerliveai.com
                </a>
              </p>
            </div>
          ) 
        },

   about: { 
  title: t("عن التطبيق"), 
  content: (
    <div 
      className={`space-y-2 text-xs leading-relaxed font-bold ${language === 'ar' ? 'text-right' : 'text-left'}`} 
      dir={language === 'ar' ? 'rtl' : 'ltr'}
    >
      <p>{t('منصة محامي لايڤ AI المشروع الرائد لشركة درشوليو تك')} ، {t('وهي أول منصة ذكية ومتكاملة تربط بين المحامين والعملاء و الإدارة لتسهيل ودعم قطاع تكنولوجيا القانون باحترافية عالية')}</p>
    </div>
  )
},
terms: { 
  title: t("الشروط والأحكام"), 
  content: (
    <div 
      className={`space-y-2 font-bold text-xs leading-relaxed ${language === 'ar' ? 'text-right' : 'text-left'}`} 
      dir={language === 'ar' ? 'rtl' : 'ltr'}
    >
      <p>{t('الأخلاق الجيدة - الصدق - الأمانه - الأحترام')}</p>
      <p>{t('الاحترام المتبادل والأخلاق الرفيعة والسلوك المهني القويم هي الركيزة الأساسية للتعامل داخل المنصة')}</p>
      <p>{t('الالتزام التام بالمعايير الأخلاقية والقانونية وحسن المعاملة في كافة الاستشارات والمهمات')}</p>
      <p>{t('يُمنع منعاً باتاً أي تجاوز لفظي أو سلوكي، ويجب الحفاظ على بيئة احترافية يسودها الود')}</p>
      <p 
  className={`text-center text-red-600 font-extrabold text-xs my-2 ${language === 'ar' ? 'text-center' : 'text-center'}`} 
  dir={language === 'ar' ? 'rtl' : 'ltr'}
>
  {t('في حال مخالفة أي مستخدم لما ذكر سيتم حظرة نهائياً')}
</p>
    </div>
  ) 
},
privacy: { 
  title: t("الحماية"), 
  content: (
    <div 
      className={`space-y-2 font-bold text-xs leading-relaxed ${language === 'ar' ? 'text-right' : 'text-left'}`} 
      dir={language === 'ar' ? 'rtl' : 'ltr'}
    >
      <p>{t('نحن نلتزم بالحفاظ على سرية وحماية كافة بياناتك الشخصية والقانونية عبر أحدث تقنيات التشفير لضمان أمانك المطلق')}</p>
    </div>
  ) 
}
  };

  if (isCheckingAuth) {
    return (
      <div className="fixed inset-0 z-50 h-dvh w-screen flex items-center justify-center bg-slate-50 overflow-hidden">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-black"></div>
      </div>
    );
  }

  return (
    <main className="relative h-screen w-full bg-white overflow-hidden">
      <header className="fixed top-0 left-0 right-0 z-[110] h-16 flex items-center px-6 justify-between" dir="rtl">
        <div className="flex items-center gap-4">
            <div className="flex items-center gap-2 animate-pulse">
            </div>
            <button onClick={() => setIsMenuOpen(!isMenuOpen)} className="w-10 h-10 rounded-2xl bg-slate-900 text-white shadow-xl flex items-center justify-center hover:bg-slate-800 transition-transform active:scale-90">
              {isMenuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
            
            <div className="flex items-center gap-1.5">
            </div>
            <button 
          onClick={() => setLanguage(language === 'ar' ? 'en' : 'ar')}
          className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-all shadow-sm"
        >
          <span>🌐</span>
          <span>{language === 'ar' ? 'English' : 'العربية'}</span>
        </button>
        </div>
      </header>

      <div className={`fixed inset-0 z-[120] transition-all duration-500 ${isMenuOpen ? 'visible' : 'invisible'}`}>
        <div className="absolute inset-0 bg-slate-900/20 backdrop-blur-[2px]" onClick={() => setIsMenuOpen(false)} />
        <div className={`absolute right-0 top-0 h-full w-[250px] bg-white shadow-2xl transition-transform duration-500 p-6 ${isMenuOpen ? 'translate-x-0' : 'translate-x-full'}`} dir="rtl">
          <nav className="space-y-1">
          <MenuButton icon={<Sparkles size={16}/>} label={t('أهم المميزات')} onClick={() => { setActiveModal('features'); setIsMenuOpen(false); }} />
<MenuButton icon={<HelpCircle size={16}/>} label={t('كيف يعمل التطبيق؟')} onClick={() => { setActiveModal('how'); setIsMenuOpen(false); }} />
<MenuButton icon={<Users size={16}/>} label={t('من نحن')} onClick={() => { setActiveModal('about'); setIsMenuOpen(false); }} />
<MenuButton icon={<PhoneCall size={16}/>} label={t('تواصل معنا')} onClick={() => { setActiveModal('contact'); setIsMenuOpen(false); }} />
<MenuButton icon={<FileText size={16}/>} label={t('الشروط')} onClick={() => { setActiveModal('terms'); setIsMenuOpen(false); }} />
<MenuButton icon={<ShieldCheck size={16}/>} label={t('الخصوصية')} onClick={() => { setActiveModal('privacy'); setIsMenuOpen(false); }} />
          </nav>
        </div>
      </div>

      <Hero />

      <Dialog open={!!activeModal} onOpenChange={() => setActiveModal(null)}>
        <DialogContent className="sm:max-w-[480px] w-[92vw] rounded-[1.2rem] p-6 border-none bg-white shadow-2xl" dir="rtl">
            <DialogHeader className="flex flex-col items-center justify-center text-center relative w-full">
              <DialogTitle className="text-lg font-black text-blue-600">
                {activeModal && modalData[activeModal]?.title}
              </DialogTitle>
            </DialogHeader>
            <div className="mt-4">{activeModal && modalData[activeModal]?.content}</div>
        </DialogContent>
      </Dialog>
    </main>
  );
}

function MenuButton({ icon, label, onClick }: any) {
  return (
    <button onClick={onClick} className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-slate-50 text-slate-700 transition-all font-bold text-right group">
      <div className="text-slate-400 group-hover:text-indigo-600">{icon}</div>
      <span className="text-sm">{label}</span>
    </button>
  );
}

function FeatureCard({ icon, title, desc }: any) {
  return (
    <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
      <div className="w-7 h-7 rounded-lg bg-white shadow-sm flex items-center justify-center text-indigo-600 mb-2">{icon}</div>
      <h4 className="text-[11px] font-black text-slate-800 mb-1">{title}</h4>
      <p className="text-[10px] text-slate-500 leading-relaxed">{desc}</p>
    </div>
  );
}