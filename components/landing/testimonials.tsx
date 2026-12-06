'use client';

import { useContext } from 'react';
import Image from 'next/image';
import { Card, CardContent } from '../ui/card';
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from '../ui/carousel';
import { PlaceHolderImages } from '@/lib/placeholder-images';
import { LanguageContext } from '../language-switcher';

const testimonialsData = {
  ar: {
    title: 'يثق بنا المحامون والعملاء',
    description: 'استمع إلى آراء بعض مستخدمي منصتنا.',
    items: [
      {
        id: 'testimonial1',
        name: 'أ. أحمد المصري',
        role: 'محام بالاستئناف',
        quote: '"تطبيق رائع! ساعدني في العثور على زميل لحضور جلسة عاجلة في محافظة أخرى بكل سهولة. أنصح به بشدة."',
      },
      {
        id: 'testimonial2',
        name: 'سارة عبد الله',
        role: 'عميل',
        quote: '"كنت بحاجة ماسة لاستشارة في قضية تجارية. وجدت محامي متخصص في دقائق وقدم لي النصيحة المناسبة. تجربة ممتازة."',
      },
      {
        id: 'testimonial3',
        name: 'أ. فاطمة الشاذلي',
        role: 'محامية',
        quote: '"من خلال Live Lawyer، تمكنت من توسيع قاعدة عملائي والحصول على قضايا جديدة في منطقتي. فكرة مبتكرة ومفيدة جداً."',
      },
    ]
  },
  en: {
    title: 'Trusted by Lawyers and Clients',
    description: 'Listen to what some of our platform users have to say.',
    items: [
      {
        id: 'testimonial1',
        name: 'Ahmed El-Masry, Esq.',
        role: 'Appellate Lawyer',
        quote: '"Great app! It helped me easily find a colleague for an urgent hearing in another governorate. Highly recommended."',
      },
      {
        id: 'testimonial2',
        name: 'Sarah Abdullah',
        role: 'Client',
        quote: '"I desperately needed a consultation on a commercial case. I found a specialized lawyer in minutes who gave me the right advice. Excellent experience."',
      },
      {
        id: 'testimonial3',
        name: 'Fatima El-Shazly, Esq.',
        role: 'Lawyer',
        quote: '"Through Live Lawyer, I was able to expand my client base and get new cases in my area. An innovative and very useful idea."',
      },
    ]
  }
};

export function Testimonials() {
  const langContext = useContext(LanguageContext);
  const lang = langContext?.language || 'ar';
  const t = testimonialsData[lang];

  return (
    <section id="for-lawyers" className="w-full py-12 md:py-24 lg:py-32">
      <div className="container px-4 md:px-6">
        <div className="flex flex-col items-center justify-center space-y-4 text-center">
          <div className="space-y-2">
            <h2 className="text-3xl font-headline tracking-tighter sm:text-5xl">{t.title}</h2>
            <p className="max-w-[900px] text-muted-foreground md:text-xl/relaxed lg:text-base/relaxed xl:text-xl/relaxed">
              {t.description}
            </p>
          </div>
        </div>
        <Carousel
          opts={{ align: 'start', direction: lang === 'ar' ? 'rtl' : 'ltr' }}
          className="w-full max-w-4xl mx-auto mt-12"
        >
          <CarouselContent>
            {t.items.map((testimonial) => {
              // بنجيب الصورة الصح من ملف الـ PlaceHolder اللي تعبنا فيه
              const imageData = PlaceHolderImages.find(img => img.id === testimonial.id) || PlaceHolderImages[0];
              
              return (
                <CarouselItem key={testimonial.id} className="md:basis-1/2 lg:basis-1/2">
                  <div className="p-1">
                    <Card className="h-full">
                      <CardContent className="flex flex-col items-center text-center p-6 space-y-4 justify-between h-full">
                        <blockquote className="text-lg italic">
                          {testimonial.quote}
                        </blockquote>
                        <div className="flex items-center gap-4 mt-auto">
                          <Image
                            src={imageData.imageUrl}
                            alt={`Avatar of ${testimonial.name}`}
                            width={56}
                            height={56}
                            className="rounded-full h-14 w-14 object-cover border-2 border-primary/10"
                            data-ai-hint={imageData.imageHint} // السطر ده دلوقتي هيشتغل لأن imageData فيها imageHint
                          />
                          <div className={lang === 'ar' ? 'text-right' : 'text-left'}>
                            <p className="font-semibold font-headline">{testimonial.name}</p>
                            <p className="text-sm text-muted-foreground">{testimonial.role}</p>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </div>
                </CarouselItem>
              );
            })}
          </CarouselContent>
          <CarouselPrevious />
          <CarouselNext />
        </Carousel>
      </div>
    </section>
  );
}