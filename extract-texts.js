const fs = require('fs');
const path = require('path');

function scanDirectory(dir, fileList = []) {
  const files = fs.readdirSync(dir);
  files.forEach(file => {
    const filePath = path.join(dir, file);
    if (fs.statSync(filePath).isDirectory()) {
      scanDirectory(filePath, fileList);
    } else if (filePath.endsWith('.tsx') || filePath.endsWith('.jsx')) {
      fileList.push(filePath);
    }
  });
  return fileList;
}

function extractTexts() {
  const appDir = path.join(__dirname, 'app');
  if (!fs.existsSync(appDir)) {
    console.error('مجلد app غير موجود!');
    return;
  }
  const files = scanDirectory(appDir);
  const extractedWords = new Set();
  const arabicRegex = /[\u0600-\u06FF]+/g;

  files.forEach(file => {
    const content = fs.readFileSync(file, 'utf8');
    const lines = content.split('\n');
    lines.forEach(line => {
      if (line.trim().startsWith('//') || line.trim().startsWith('/*')) return;
      const matches = line.match(arabicRegex);
      if (matches) {
        // تنظيف السطر لاستخراج النص بوضوح
        let cleanLine = line
          .replace(/<[^>]*>?/gm, '')
          .replace(/[{}[\]`'"]/g, '')
          .trim();
        
        if (cleanLine.length > 1 && !cleanLine.includes('import') && !cleanLine.includes('export')) {
          extractedWords.add(cleanLine);
        }
      }
    });
  });

  const result = Array.from(extractedWords).map((text, index) => ({
    id: `txt_${index + 1}`,
    ar: text,
    en: '' // اتركها فارغة لتكتب الترجمة الإنجليزية المقابلة
  }));

  // حفظ النتائج في ملف JSON مؤقت داخل المشروع
  const publicPath = path.join(__dirname, 'public');
  if (!fs.existsSync(publicPath)) {
    fs.mkdirSync(publicPath);
  }
  fs.writeFileSync(path.join(publicPath, 'extracted_translations.json'), JSON.stringify(result, null, 2), 'utf8');
  console.log(`تم استخراج ${result.length} نص وجملة بنجاح وحفظهم في public/extracted_translations.json!`);
}

 extractTexts();