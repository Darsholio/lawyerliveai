/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  
  // بنعرف الـ env هنا عشان الـ Next.js يحقنها جوه الـ Client-side bundle
  env: {
    NEXT_PUBLIC_FIREBASE_API_KEY: "AIzaSyBCp_pC2Pl_Kr_VToN0f3RDzqPDXd05CJA"
  },
  
  images: {
    unoptimized: true,
  },
  
  typescript: {
    ignoreBuildErrors: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  webpack: (config) => {
    config.externals.push('@opentelemetry/instrumentation');
    return config;
  },
};

module.exports = nextConfig;