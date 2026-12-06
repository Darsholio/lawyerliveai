
'use client';

import { useContext } from 'react';
import { Button } from '../ui/button';
import { LanguageContext } from '../language-switcher';
import Link from 'next/link';


export function Cta() {
  const langContext = useContext(LanguageContext);
  const lang = langContext?.language || 'ar';

  const texts = {
    ar: {
      title: 'هل أنت مستعد للانضمام؟',
      description: 'انضم إلى شبكة المحامين والعملاء المتنامية. سجل حسابك الآن وابدأ في الاستفادة من خدماتنا.',
      button: 'إنشاء حساب جديد',
    },
    en: {
      title: 'Ready to Join?',
      description: 'Join our growing network of lawyers and clients. Register now and start benefiting from our services.',
      button: 'Create a New Account',
    },
  };

  const t = texts[lang];

  return (
    <section className="w-full py-12 md:py-24 lg:py-32 bg-primary text-primary-foreground">
      <div className="container grid items-center justify-center gap-4 px-4 text-center md:px-6">
        <div className="space-y-3">
          <h2 className="text-3xl font-headline md:text-4xl">
            {t.title}
          </h2>
          <p className="mx-auto max-w-[600px] text-primary-foreground/80 md:text-xl">
            {t.description}
          </p>
        </div>
        <div className="mx-auto w-full max-w-sm space-y-2">
           <Button asChild size="lg" type="submit" variant="secondary" className="w-full bg-accent text-accent-foreground hover:bg-accent/90">
             <Link href="/signup?type=client">{t.button}</Link>
          </Button>
        </div>
      </div>
    </section>
  );
}
