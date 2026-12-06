
'use client';

import { useContext } from 'react';
import { Card, CardHeader, CardTitle, CardDescription } from '../ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../ui/dialog';
import { Users, Scale, ShieldCheck, MessageCircle } from 'lucide-react';
import { LanguageContext } from '../language-switcher';

const featuresData = {
  ar: {
    sectionTitle: 'أهم الميزات',
    title: 'مصمم خصيصاً للمجتمع القانوني',
    description: 'نقدم مجموعة من الأدوات التي تسهل عمل المحامين وتوفر للعملاء وصولاً سهلاً للخدمات القانونية.',
    items: [
      {
        icon: <Users className="w-8 h-8 text-primary" />,
        title: 'تواصل بين المحامين',
        description: 'هل تحتاج إلى زميل لحضور جلسة؟ اعثر على محامين متاحين في الموقع المطلوب فوراً بسعر محدد من التطبيق.',
        detailed: {
            title: "خدمة البحث عن زميل (محامي لمحامي)",
            points: [
                "عندما يكون لديك جلسة في محافظة بعيدة أو جدولك مزدحم، يمكنك نشر طلب لمهمة محددة.",
                "يقوم التطبيق بتحديد سعر الخدمة بشكل موحد لضمان الشفافية والعدالة.",
                "يستقبل المحامون المتواجدون في النطاق الجغراfi المطلوب إشعارًا بالطلب وسعره، ويمكن لمن يرغب قبول المهمة.",
                "نظام دفع آمن يضمن حقوق الطرفين بعد إتمام العمل.",
            ]
        }
      },
      {
        icon: <Scale className="w-8 h-8 text-primary" />,
        title: 'عملاء جدد لقضاياك',
        description: 'استقبل طلبات من عملاء، وتواصل معهم وحدد أتعابك بما لا يقل عن الحد الأدنى الذي يضمنه التطبيق.',
        detailed: {
            title: "استقبال قضايا جديدة (عميل لمحامي)",
            points: [
                "يستطيع العملاء نشر طلباتهم بسهولة على التطبيق.",
                "ستصلك إشعارات بالطلبات التي تتناسب مع تخصصك وموقعك.",
                "تواصل مع العميل عبر الدردشة لمناقشة التفاصيل وتحديد أتعابك، مع الالتزام بالحد الأدنى الذي يحدده التطبيق للحفاظ على قيمة المهنة.",
                "بعد الاتفاق، يتم تأمين الأتعاب عبر التطبيق لحين إنجاز العمل المتفق عليه.",
            ]
        }
      },
      {
        icon: <MessageCircle className="w-8 h-8 text-primary" />,
        title: 'استشارات قانونية فورية',
        description: 'قدم استشارات مدفوعة عبر التطبيق من خلال الدردشة أو المكالمات الصوتية.',
        detailed: {
            title: "الاستشارات القانونية المدفوعة",
            points: [
                "هل لديك وقت فراغ؟ استثمره في تقديم استشارات قانونية سريعة.",
                "يمكن للعملاء طلب استشارة مدفوعة معك لمدة زمنية محددة.",
                "تتم الاستشارة عبر الدردشة النصية أو المكالمات الصوتية مباشرة من التطبيق، مما يوفر لك مصدر دخل إضافي بمرونة تامة.",
                "في حال تم الاتفاق على خدمة أوسع بعد الاستشارة، يتم تطبيق رسوم إضافية بسيطة.",
            ]
        }
      },
      {
        icon: <ShieldCheck className="w-8 h-8 text-primary" />,
        title: 'مدفوعات آمنة وعمولة',
        description: 'نظام دفع آمن يضمن حقوقك، مع عمولة 10% للتطبيق على كل عملية ناجحة.',
        detailed: {
            title: "نظام المدفوعات والعمولة",
            points: [
                "نحن نضمن لك بيئة عمل آمنة وموثوقة. يتم حجز أتعاب المهمة أو الاستشارة بشكل مسبق.",
                "لا يتم تحويل المبلغ للمحامي المُنفذ إلا بعد تأكيد إنجاز العمل بنجاح.",
                "يتقاضى التطبيق عمولة ثابتة وشفافة بنسبة 10% على كل عملية ناجحة، مما يساعدنا على تطوير المنصة وتقديم أفضل خدمة ممكنة للجميع.",
            ]
        }
      },
    ]
  },
  en: {
    sectionTitle: 'Key Features',
    title: 'Designed Specifically for the Legal Community',
    description: 'We offer a suite of tools that facilitate lawyers\' work and provide clients with easy access to legal services.',
    items: [
      {
        icon: <Users className="w-8 h-8 text-primary" />,
        title: 'Lawyer-to-Lawyer Connect',
        description: 'Need a colleague for a hearing? Instantly find available lawyers at the required location for an app-set price.',
        detailed: {
            title: "Find a Colleague Service (Lawyer-to-Lawyer)",
            points: [
                "When you have a hearing in a distant province or a busy schedule, you can post a request for a specific task.",
                "The app sets a standard service price to ensure transparency and fairness.",
                "Lawyers within the required geographical area receive a notification with the request and its price, and anyone interested can accept the task.",
                "A secure payment system ensures the rights of both parties after the work is completed.",
            ]
        }
      },
      {
        icon: <Scale className="w-8 h-8 text-primary" />,
        title: 'New Clients for Your Cases',
        description: 'Receive requests from clients, communicate with them, and set your fees, with a minimum guaranteed by the app.',
        detailed: {
            title: "Receiving New Cases (Client-to-Lawyer)",
            points: [
                "Clients can easily post their requests on the app.",
                "You will receive notifications for requests that match your specialty and location.",
                "Communicate with the client via chat to discuss details and set your fees, adhering to the minimum set by the app to maintain professional value.",
                "After agreement, the fees are secured through the app until the agreed-upon work is completed.",
            ]
        }
      },
      {
        icon: <MessageCircle className="w-8 h-8 text-primary" />,
        title: 'Instant Legal Consultations',
        description: 'Offer paid consultations through the app via chat or voice calls.',
        detailed: {
            title: "Paid Legal Consultations",
            points: [
                "Have some free time? Invest it in providing quick legal consultations.",
                "Clients can request a paid consultation with you for a specific duration.",
                "The consultation is conducted via text chat or voice calls directly from the app, providing you with an additional flexible income source.",
                "If a broader service agreement is reached after the consultation, a small additional fee is applied.",
            ]
        }
      },
      {
        icon: <ShieldCheck className="w-8 h-8 text-primary" />,
        title: 'Secure Payments & Commission',
        description: 'A secure payment system that guarantees your rights, with a 10% commission for the app on each successful transaction.',
        detailed: {
            title: "Payment System and Commission",
            points: [
                "We guarantee a safe and reliable working environment. Task or consultation fees are held in escrow.",
                "The amount is not transferred to the performing lawyer until the successful completion of the work is confirmed.",
                "The app charges a fixed and transparent 10% commission on each successful transaction, which helps us develop the platform and provide the best possible service for everyone.",
            ]
        }
      },
    ]
  }
};


export function Features() {
  const langContext = useContext(LanguageContext);
  const lang = langContext?.language || 'ar';
  const t = featuresData[lang];

  return (
    <section id="features" className="w-full py-12 md:py-24 lg:py-32">
      <div className="container px-4 md:px-6">
        <div className="flex flex-col items-center justify-center space-y-4 text-center">
          <div className="space-y-2">
            <div className="inline-block rounded-lg bg-muted px-3 py-1 text-sm">{t.sectionTitle}</div>
            <h2 className="text-3xl font-headline tracking-tighter sm:text-5xl">
              {t.title}
            </h2>
            <p className="max-w-[900px] text-muted-foreground md:text-xl/relaxed lg:text-base/relaxed xl:text-xl/relaxed">
              {t.description}
            </p>
          </div>
        </div>
        <div className="mx-auto grid max-w-5xl items-start gap-8 sm:grid-cols-2 md:gap-12 lg:max-w-none lg:grid-cols-4 mt-12">
          {t.items.map((feature, index) => (
            <Dialog key={index}>
              <DialogTrigger asChild>
                <Card className="cursor-pointer hover:shadow-lg transition-shadow duration-300 h-full">
                  <CardHeader className="gap-4">
                    <div className="bg-primary/10 p-3 rounded-full w-fit">
                      {feature.icon}
                    </div>
                    <CardTitle className="font-headline">{feature.title}</CardTitle>
                    <CardDescription>{feature.description}</CardDescription>
                  </CardHeader>
                </Card>
              </DialogTrigger>
              <DialogContent className="sm:max-w-[425px] text-right" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
                <DialogHeader>
                  <DialogTitle className="font-headline text-2xl">{feature.detailed.title}</DialogTitle>
                  <DialogDescription asChild>
                     <ul className="list-disc list-inside space-y-2 mt-4 text-base">
                        {feature.detailed.points.map((point, i) => (
                            <li key={i}>{point}</li>
                        ))}
                    </ul>
                  </DialogDescription>
                </DialogHeader>
              </DialogContent>
            </Dialog>
          ))}
        </div>
      </div>
    </section>
  );
}
