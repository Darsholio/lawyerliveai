import * as admin from 'firebase-admin';
import * as fs from 'fs';
import * as path from 'path';

const DEFAULT_PROJECT_ID = 'studio-4874747706-60478';

function tryParseServiceAccount(rawValue: string): admin.ServiceAccount | null {
  let clean = rawValue.trim();
  if (!clean) return null;

  if (
    (clean.startsWith('"') && clean.endsWith('"')) ||
    (clean.startsWith("'") && clean.endsWith("'"))
  ) {
    clean = clean.slice(1, -1).trim();
  }

  try {
    const parsed = JSON.parse(clean);
    if (parsed && typeof parsed === 'object') {
      if (typeof parsed.private_key === 'string') {
        parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
      }
      return parsed as admin.ServiceAccount;
    }
  } catch {
    // نكمل للمحاولات التالية
  }

  try {
    const normalizedNewlines = clean.replace(/\r?\n/g, '\\n');
    const parsed = JSON.parse(normalizedNewlines);
    if (parsed && typeof parsed === 'object') {
      if (typeof parsed.private_key === 'string') {
        parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
      }
      return parsed as admin.ServiceAccount;
    }
  } catch {
    // نكمل للمحاولة الثالثة
  }

  const projectMatch = clean.match(/"project_id"\s*:\s*"([^"]+)"/);
  const emailMatch = clean.match(/"client_email"\s*:\s*"([^"]+)"/);
  const keyMatch = clean.match(/"private_key"\s*:\s*"([\s\S]*?)"\s*(?:,|\})/);

  if (projectMatch && emailMatch && keyMatch) {
    return {
      projectId: projectMatch[1],
      clientEmail: emailMatch[1],
      privateKey: keyMatch[1].replace(/\\n/g, '\n'),
    };
  }

  return null;
}

function readServiceAccountFromLocalEnvFiles(): admin.ServiceAccount | null {
  const cwd = process.cwd();
  const candidateEnvFiles = [
    path.join(cwd, '.env.local'),
    path.join(cwd, '.env'),
    path.join(cwd, 'src', '.env.local'),
    path.join(cwd, 'src', '.env.production'),
    path.join(cwd, 'src', '.env'),
  ];

  for (const envFilePath of candidateEnvFiles) {
    try {
      if (!fs.existsSync(envFilePath)) continue;
      const content = fs.readFileSync(envFilePath, 'utf8');

      // البحث عن FIREBASE_SERVICE_ACCOUNT_JSON سواء في سطر واحد أو متعدد الأسطر
      const match = content.match(
        /(?:^|\r?\n)\s*FIREBASE_SERVICE_ACCOUNT_JSON\s*=\s*([\s\S]*?)(?=(?:\r?\n[A-Z0-9_]+\s*=)|$)/
      );
      if (match && match[1]) {
        const parsed = tryParseServiceAccount(match[1]);
        if (parsed) {
          return parsed;
        }
      }
    } catch {
      // نتجاوز أي ملف غير قابل للقراءة ونكمل باقي المسارات
    }
  }

  return null;
}

export function getAdminDb() {
  if (admin.apps.length > 0) {
    return admin.firestore();
  }

  const serviceAccountEnv = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const parsedAccount =
    (serviceAccountEnv ? tryParseServiceAccount(serviceAccountEnv) : null) ||
    readServiceAccountFromLocalEnvFiles();

  if (parsedAccount) {
    admin.initializeApp({
      credential: admin.credential.cert(parsedAccount),
      projectId:
        (parsedAccount as any).projectId ||
        (parsedAccount as any).project_id ||
        DEFAULT_PROJECT_ID,
    });
    return admin.firestore();
  }

  const projectId =
    process.env.FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    process.env.GCLOUD_PROJECT ||
    DEFAULT_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');

  if (projectId && clientEmail && privateKey) {
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId,
        clientEmail,
        privateKey,
      }),
      projectId,
    });
    return admin.firestore();
  }

  const rawPreview = serviceAccountEnv
    ? `present(len=${serviceAccountEnv.trim().length}, first=${JSON.stringify(serviceAccountEnv.trim()[0] || '')})`
    : 'missing';

  throw new Error(
    `[FROM_LIB_FIREBASE_ADMIN] Service account not loaded on server [FIREBASE_SERVICE_ACCOUNT_JSON=${rawPreview}].`
  );
}