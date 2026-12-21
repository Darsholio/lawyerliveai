import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LEGAL_SERVICES, getLegalServiceBySlug } from '@/lib/legal-services';
import { ServiceClientView } from '@/components/services/ServiceClientView';

type ParamsInput = { slug: string } | Promise<{ slug: string }>;

export async function generateStaticParams() {
  return LEGAL_SERVICES.map((service) => ({ slug: service.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: ParamsInput;
}): Promise<Metadata> {
  const { slug } = await params;
  const service = getLegalServiceBySlug(slug);
  if (!service) return {};

  const url = `https://lawyerliveai.com/services/${service.slug}`;

  return {
    title: service.ar.metaTitle,
    description: service.ar.metaDescription,
    alternates: { canonical: url },
    openGraph: {
      title: service.ar.metaTitle,
      description: service.ar.metaDescription,
      url,
      siteName: 'LawyerLiveAI | محامي لايڤ AI',
      locale: 'ar_EG',
      type: 'website',
    },
  };
}

export default async function ServiceDetailPage({
  params,
}: {
  params: ParamsInput;
}) {
  const { slug } = await params;
  const service = getLegalServiceBySlug(slug);
  if (!service) notFound();

  return <ServiceClientView service={service} />;
}