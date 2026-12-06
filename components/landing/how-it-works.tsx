'use client';

import { useContext } from 'react';
import Image from 'next/image';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../ui/dialog';
import { LanguageContext } from '../language-switcher';

const stepsData = {
  ar: {
    title: 'كيف يعمل التطبيق؟',
    description: 'ثلاث خطوات بسيطة للحصول على الخدمة القانونية التي تحتاجها.',
    items: [
      {
        id: 'how-it-works-1',
        title: '١. انشر طلبك',
        description: 'سواء كنت عميلًا تبحث عن محامٍ أو محاميًا يحتاج إلى مساعدة، صف طلبك في دقائق.',
        detailed: {
          title: "الخطوة الأولى: نشر الطلب",
          points: [
            "حدد نوع الخدمة التي تحتاجها (قضية، استشارة، أو مهمة لمحامٍ آخر).",
            "املأ التفاصيل بوضوح: صف الحالة، حدد التخصص المطلوب (إن وجد)، والموقع.",
            "مثال: محامٍ من الإسكندرية لديه جلسة في القاهرة، ينشر طلب 'حضور جلسة' ويحدد المحكمة والتاريخ."
          ]
        }
      },
      {
        id: 'how-it-works-2',
        title: '٢. اختر المحامي المناسب',
        description: 'يصل طلبك للمحامين المؤهلين والمتاحين، اختر الأنسب منهم لبدء التواصل.',
        detailed: {
          title: "الخطوة الثانية: اختيار المحامي والتواصل",
          points: [
            "فور نشر طلبك، يتم إرسال إشعارات للمحامين المتوافقين مع معاييرك (التخصص والموقع).",
            "يمكنك مراجعة الملفات الشخصية للمحامين المتاحين وتقييماتهم وخبراتهم.",
            "اختر المحامي الأنسب لك لبدء محادثة آمنة عبر التطبيق لمناقشة التفاصيل."
          ]
        }
      },
      {
        id: 'how-it-works-3',
        title: '٣. اتفق وأنجز مهمتك',
        description: 'اتفق على الأتعاب وأنجز مهمتك بأمان. التطبيق يضمن حقوقك المالية عبر نظام دفع آمن.',
        detailed: {
          title: "الخطوة الثالثة: الاتفاق والإنجاز",
          points: [
            "بعد التواصل، يتم الاتفاق على الأتعاب (للقضايا) أو قبول السعر المحدد (لمهام الزملاء).",
            "يتم حجز المبلغ المتفق عليه لضمان حقوق الطرفين.",
            "بعد إنجاز المهمة وتأكيدك، يتم تحويل المبلغ للمحامي. كل شيء يتم بشفافية وأمان."
          ]
        }
      },
    ]
  },
  en: {
    title: 'How Does It Work?',
    description: 'Three simple steps to get the legal service you need.',
    items: [
      {
        id: 'how-it-works-1',
        title: '1. Post Your Request',
        description: 'Whether you\'re a client looking for a lawyer or a lawyer needing assistance, describe your request in minutes.',
        detailed: {
          title: "Step 1: Post the Request",
          points: [
            "Specify the type of service you need (case, consultation, or a task for another lawyer).",
            "Fill in the details clearly: describe the situation, specify the required specialty (if any), and the location.",
            "Example: A lawyer from Alexandria has a hearing in Cairo, posts a 'hearing attendance' request, and specifies the court and date."
          ]
        }
      },
      {
        id: 'how-it-works-2',
        title: '2. Choose the Right Lawyer',
        description: 'Your request reaches qualified and available lawyers. Choose the most suitable one to start communication.',
        detailed: {
          title: "Step 2: Choose and Communicate",
          points: [
            "Once your request is posted, notifications are sent to lawyers who match your criteria (specialty and location).",
            "You can review the profiles, ratings, and experience of available lawyers.",
            "Choose the most suitable lawyer to start a secure chat through the app to discuss the details."
          ]
        }
      },
      {
        id: 'how-it-works-3',
        title: '3. Agree and Get It Done',
        description: 'Agree on the fees and get your task done securely. The app guarantees your financial rights through a secure payment system.',
        detailed: {
          title: "Step 3: Agree and Accomplish",
          points: [
            "After communication, fees are agreed upon (for cases) or the set price is accepted (for colleague tasks).",
            "The agreed amount is held in escrow to ensure the rights of both parties.",
            "After the task is completed and you confirm, the amount is transferred to the lawyer. Everything is done with transparency and security."
          ]
        }
      },
    ]
  }
};

export function HowItWorks() {
  const langContext = useContext(LanguageContext);
  const lang = langContext?.language || 'ar';
  const t = stepsData[lang];

  return (
    <section id="for-clients" className="w-full py-12 md:py-24 lg:py-32 bg-muted">
      <div className="container px-4 md:px-6">
        <div className="flex flex-col items-center justify-center space-y-4 text-center">
          <div className="space-y-2">
            <h2 className="text-3xl font-headline tracking-tighter sm:text-5xl">{t.title}</h2>
            <p className="max-w-[900px] text-muted-foreground md:text-xl/relaxed lg:text-base/relaxed xl:text-xl/relaxed">
              {t.description}
            </p>
          </div>
        </div>
        <div className="mx-auto grid gap-12 lg:grid-cols-3 lg:gap-16 mt-12">
          {t.items.map((step, index) => {
            const image = {
              imageUrl: "/next.svg",
              description: `صورة للخطوة ${index + 1}`,
              imageHint: "placeholder"
            };
            return (
              <Dialog key={step.id}>
                <DialogTrigger asChild>
                  <div className="flex flex-col items-center text-center gap-4 cursor-pointer group">
                    <Image
                      src={image.imageUrl}
                      alt={image.description}
                      width={200}
                      height={200}
                      className="rounded-full object-cover aspect-square border-4 border-primary/20 shadow-lg group-hover:scale-105 transition-transform duration-300"
                      data-ai-hint={image.imageHint}
                    />
                    <div className="space-y-2">
                      <h3 className="text-2xl font-headline">{step.title}</h3>
                      <p className="text-muted-foreground">{step.description}</p>
                    </div>
                  </div>
                </DialogTrigger>
                <DialogContent className="sm:max-w-md" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
                  <DialogHeader>
                    <DialogTitle className="font-headline text-2xl">{step.detailed.title}</DialogTitle>
                    <DialogDescription asChild>
                      <ul className="list-disc list-inside space-y-3 mt-4 text-base text-muted-foreground">
                        {step.detailed.points.map((point, i) => (
                          <li key={i}>{point}</li>
                        ))}
                      </ul>
                    </DialogDescription>
                  </DialogHeader>
                </DialogContent>
              </Dialog>
            );
          })}
        </div>
      </div>
    </section>
  );
}
