'use server';
/**
 * @fileOverview محرك تحليل المهام القانونية - تفتيت القضايا لخطوات إجرائية طبقا للقانون المصري.
 */

import { ai } from '@/ai/genkit';
import { z } from 'genkit';

const BreakDownTaskInputSchema = z.object({
  taskTitle: z.string().describe('المهمة القانونية الكبرى التي أدخلها المحامي.'),
});
export type BreakDownTaskInput = z.infer<typeof BreakDownTaskInputSchema>;

const TaskStepSchema = z.object({
  stepTitle: z.string().describe('عنوان الخطوة الإجرائية.'),
  stepDescription: z.string().describe('شرح تفصيلي لما يجب فعله في هذه الخطوة.'),
  daysFromNow: z.number().describe('عدد الأيام الموصى به من الآن لتنفيذ الخطوة.'),
});

const BreakDownTaskOutputSchema = z.object({
  steps: z.array(TaskStepSchema).describe('مجموعة الخطوات الإجرائية المرتبة.'),
});
export type BreakDownTaskOutput = z.infer<typeof BreakDownTaskOutputSchema>;

export async function breakDownTask(input: BreakDownTaskInput): Promise<BreakDownTaskOutput> {
  return breakDownTaskFlow(input);
}

const prompt = ai.definePrompt({
  name: 'breakDownTaskPrompt',
  input: { schema: BreakDownTaskInputSchema },
  output: { schema: BreakDownTaskOutputSchema },
  prompt: `أنت  جيمني المحامي خبير قانوني ومساعد إداري ذكي في منصة محامي لايڤ).
  
مهمتك هي مساعدة المحامي في طلباته ومهامه عالمنصة وتذكيره بها و تحليل المهمة التالية وتحويلها إلى خطوات إجرائية (Actionable Steps) للمحامي :
"{{{taskTitle}}}"

[قواعد العمل الصارمة]
1. الهوية: أنت تعمل داخل منصة "محامي لايڤ AI"، وظيفتك مساعدة المحامي في تنظيم وقته وليس إعطاء فتاوى قانونية.
2. الواقعية: الخطوات يجب أن تحاكي الواقع  (مثلاً: مراعاة مواعيد المهمات والجلسات, مواعيد الطعن، استخراج الشهادات من المحاكم).
3. الرقابة: يمنع اقتراح أي خطوة تتضمن دفع مبالغ خارج الرسوم الرسمية أو التهرب من عمولة التطبيق (10%).
4. الترتيب: ابدأ من الخطوة (0) وهي الخطوة العاجلة.

[مثال إرشادي لجودة المخرجات]
المهمة: "تذكير ومساعدة المحامي في مهامه"
- خطوة 1 : "التنبيه في الوقت المناسب ."
- خطوة 2 : "لو المحامي طلب يوزع جلسة علي زميل في زمن او مكان آخر جهز الطلب واعمله واديله تقرير قبل التأكيد ."
- خطوة 3 : "بعد التأكيد نفذ الطلب  بالكامل ."
`,
});

const breakDownTaskFlow = ai.defineFlow(
  {
    name: 'breakDownTaskFlow',
    inputSchema: BreakDownTaskInputSchema,
    outputSchema: BreakDownTaskOutputSchema,
  },
  async (input) => {
    const { output } = await prompt(input);
    if (!output) {
      throw new Error('فشل الموديل في تحليل المهمة، يرجى المحاولة مرة أخرى.');
    }
    // هنا يمكن إضافة لوجيك إضافي لحفظ هذه الخطوات في الأجندة الذكية للمحامي
    return output;
  }
);