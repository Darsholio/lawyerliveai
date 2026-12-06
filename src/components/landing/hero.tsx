
'use client';

import { Button } from '@/components/ui/button';
import { ArrowRight } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';

export function Hero() {
  return (
    <section className="bg-background text-foreground">
      <div className="container mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-center min-h-screen pt-20 pb-10">
          <div className="text-center md:text-right">
            <h1 className="text-4xl md:text-5xl lg:text-6xl font-headline font-bold leading-tight mb-4">
              منصة محامي لايڤ
            </h1>
            <p className="text-lg md:text-xl text-muted-foreground mb-8">
              نوصلك بمحامين في أي مكان، ونوفر للمحامين شبكة دعم واسعة لإنجاز أعمالهم بسهولة وكفاءة.
            </p>
            <div className="flex justify-center md:justify-start gap-4">
              <Button asChild size="lg" className="group">
                <Link href="/signup?type=client">
                  أنا عميل
                  <ArrowRight className="mr-2 h-5 w-5 transition-transform group-hover:translate-x-1" />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/signup?type=lawyer">
                  أنا محامي
                </Link>
              </Button>
            </div>
          </div>
          <div className="relative h-64 md:h-auto md:aspect-square">
            <Image
              src="https://picsum.photos/seed/hero/800/800"
              alt="Live Lawyer Illustration"
              fill
              className="object-cover rounded-lg shadow-xl"
              data-ai-hint="legal gavel balance"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
