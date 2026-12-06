import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.LawyerliveAI.app',
  appName: 'LawyerliveAI',
  webDir: 'public',
  server: {
    url: 'https://lawyerliveai.com', // أو رابط الاستضافة بتاعك هنا
    cleartext: true
  }
};

export default config;