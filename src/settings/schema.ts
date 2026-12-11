// كل قيمة ممكن أحمد يبدّلها هون وبس: ألوان، سرعات، أصوات، أي مكتبة بتظهر، عتبات الجودة.
// الكود ما بيحمل أي رقم من هاي — بيقراها من المخزن (store.ts). هاي القيم الأولية بس.

export type Kind = 'bool' | 'range' | 'color' | 'select';

export interface Option {
  value: string;
  label: string;
}

interface Base<T> {
  key: string;
  group: GroupId;
  label: string;
  hint?: string;
  default: T;
}
export interface BoolDef extends Base<boolean> {
  kind: 'bool';
}
export interface RangeDef extends Base<number> {
  kind: 'range';
  min: number;
  max: number;
  step: number;
  unit?: string;
}
export interface ColorDef extends Base<string> {
  kind: 'color';
}
export interface SelectDef extends Base<string> {
  kind: 'select';
  options: Option[];
}
export type Def = BoolDef | RangeDef | ColorDef | SelectDef;

export type GroupId = 'look' | 'color' | 'motion' | 'sound' | 'quality' | 'libs';

export const GROUPS: { id: GroupId; label: string }[] = [
  { id: 'look', label: 'المظهر' },
  { id: 'color', label: 'الألوان' },
  { id: 'motion', label: 'الحركة والتيار' },
  { id: 'sound', label: 'الصوت' },
  { id: 'quality', label: 'الجودة والأداء' },
  { id: 'libs', label: 'أنواع المكتبات الظاهرة' },
];

import { CATALOG, LIBRARY_IDS } from './catalog';

export { LIBRARY_IDS };
export type LibraryId = string;

const libColor = (l: { id: string; name: string; color: string }): ColorDef => ({
  key: `color.lib.${l.id}`,
  group: 'color',
  kind: 'color',
  label: `مكتبة: ${l.name}`,
  default: l.color,
});
const productColor = (l: { id: string; name: string; color: string }): ColorDef => ({
  key: `color.product.${l.id}`,
  group: 'color',
  kind: 'color',
  label: `منتج: ${l.name}`,
  default: l.color,
});
const libVisible = (l: { id: string; name: string }): BoolDef => ({
  key: `lib.${l.id}.visible`,
  group: 'libs',
  kind: 'bool',
  label: l.name,
  default: true,
});

export const DEFS: Def[] = [
  // ───────── المظهر
  { key: 'look.glow', group: 'look', kind: 'range', label: 'قوة التوهّج', default: 1, min: 0, max: 2, step: 0.05 },
  { key: 'look.exposure', group: 'look', kind: 'range', label: 'الإضاءة العامة', default: 1, min: 0.5, max: 1.8, step: 0.05 },
  { key: 'look.nebula', group: 'look', kind: 'range', label: 'كثافة الضباب الكوني', default: 1, min: 0, max: 2, step: 0.05 },
  { key: 'look.stars', group: 'look', kind: 'range', label: 'كثافة النجوم', default: 1, min: 0.2, max: 1.5, step: 0.05 },
  { key: 'look.filament', group: 'look', kind: 'range', label: 'سطوع الخيوط', default: 1, min: 0.2, max: 2, step: 0.05 },
  { key: 'look.grain', group: 'look', kind: 'range', label: 'حبيبات الفيلم', default: 0.35, min: 0, max: 1, step: 0.05 },
  { key: 'look.vignette', group: 'look', kind: 'range', label: 'تعتيم الأطراف', default: 0.55, min: 0, max: 1, step: 0.05 },
  { key: 'look.aberration', group: 'look', kind: 'range', label: 'انحراف الألوان بالأطراف', default: 0.5, min: 0, max: 1.5, step: 0.05 },
  { key: 'look.paths', group: 'look', kind: 'bool', label: 'إظهار مسارات الفيديو (التيار)', default: true },
  { key: 'look.labels', group: 'look', kind: 'bool', label: 'إظهار الأسماء', default: true },
  { key: 'look.demoBadge', group: 'look', kind: 'bool', label: 'شارة «نموذج · بيانات تجريبية»', default: true },

  // ───────── الألوان
  ...CATALOG.libraries.map(libColor),
  ...[CATALOG.general, ...CATALOG.products].map(productColor),
  { key: 'color.winner', group: 'color', kind: 'color', label: 'لون الرابح', default: '#ffd27a' },
  { key: 'color.refused', group: 'color', kind: 'color', label: 'لون المرفوض (مكرر)', default: '#ff3b4e' },
  { key: 'color.bgDeep', group: 'color', kind: 'color', label: 'لون عمق الكون', default: '#02030a' },
  { key: 'color.nebulaA', group: 'color', kind: 'color', label: 'ضباب الكون (أول)', default: '#2a3bff' },
  { key: 'color.nebulaB', group: 'color', kind: 'color', label: 'ضباب الكون (ثاني)', default: '#a32bd6' },
  { key: 'color.bioA', group: 'color', kind: 'color', label: 'لون الحياة العضوية (أول)', default: '#e0407a' },
  { key: 'color.bioB', group: 'color', kind: 'color', label: 'لون الحياة العضوية (ثاني)', default: '#2fa89a' },
  { key: 'color.path', group: 'color', kind: 'color', label: 'لون تيار مسار الفيديو', default: '#6fe3ff' },
  { key: 'color.spark', group: 'color', kind: 'color', label: 'لون شرارة العصبون', default: '#e9fbff' },

  // ───────── الحركة والتيار
  { key: 'motion.reduce', group: 'motion', kind: 'bool', label: 'حركة مخفّفة', hint: 'بتسكّن الدوران والارتجاج وبتقصّر الانتقالات', default: false },
  { key: 'motion.autoRotate', group: 'motion', kind: 'bool', label: 'دوران تلقائي', default: true },
  { key: 'motion.autoRotateSpeed', group: 'motion', kind: 'range', label: 'سرعة الدوران', default: 0.045, min: 0, max: 0.3, step: 0.005, unit: 'راديان/ث' },
  { key: 'motion.zoomIn', group: 'motion', kind: 'range', label: 'مدة الدخول لمستوى أعمق', default: 2.8, min: 0.8, max: 6, step: 0.1, unit: 'ث' },
  { key: 'motion.zoomOut', group: 'motion', kind: 'range', label: 'مدة الرجوع لمستوى أعلى', default: 2.2, min: 0.8, max: 6, step: 0.1, unit: 'ث' },
  { key: 'motion.inertia', group: 'motion', kind: 'range', label: 'انزلاق التدوير بعد رفع الإصبع', default: 0.93, min: 0.8, max: 0.99, step: 0.005 },
  { key: 'motion.cinema', group: 'motion', kind: 'range', label: 'شدّة المؤثرات السينمائية', hint: 'ضبابية الاندفاع والوميض وميلان الكاميرا وقت الانتقال', default: 1, min: 0, max: 1.6, step: 0.05 },
  { key: 'motion.current', group: 'motion', kind: 'bool', label: 'تيار العصبون (الشرارة)', default: true },
  { key: 'motion.currentSpeed', group: 'motion', kind: 'range', label: 'سرعة التيار', default: 1, min: 0.3, max: 3, step: 0.05 },
  { key: 'motion.spikeEvery', group: 'motion', kind: 'range', label: 'كل قديش العصبون بيطلق شرارة', default: 3.4, min: 1.2, max: 10, step: 0.1, unit: 'ث' },
  { key: 'motion.smoke', group: 'motion', kind: 'bool', label: 'الدخان داخل الخلية', default: true },
  { key: 'motion.smokeSpeed', group: 'motion', kind: 'range', label: 'سرعة الدخان', default: 1, min: 0.2, max: 3, step: 0.05 },
  { key: 'motion.sparks', group: 'motion', kind: 'bool', label: 'الشرارات الجارية على الخيوط', default: true },

  // ───────── الصوت
  { key: 'sound.on', group: 'sound', kind: 'bool', label: 'الصوت', default: false },
  { key: 'sound.master', group: 'sound', kind: 'range', label: 'مستوى الصوت العام', default: 0.7, min: 0, max: 1, step: 0.01 },
  { key: 'sound.ambient', group: 'sound', kind: 'range', label: 'همس الفضاء', default: 0.3, min: 0, max: 1, step: 0.01 },
  { key: 'sound.effects', group: 'sound', kind: 'range', label: 'مؤثرات الانتقال والمفاتيح', default: 0.85, min: 0, max: 1, step: 0.01 },
  { key: 'sound.nerve', group: 'sound', kind: 'range', label: 'صوت تيار العصبون', default: 0.7, min: 0, max: 1, step: 0.01 },
  {
    key: 'sound.scale',
    group: 'sound',
    kind: 'select',
    label: 'سلّم النغمات',
    default: 'pentatonic',
    options: [
      { value: 'pentatonic', label: 'خماسي هادئ' },
      { value: 'dorian', label: 'دوري غامض' },
      { value: 'hijaz', label: 'حجاز' },
      { value: 'lydian', label: 'ليدي مضيء' },
    ],
  },
  { key: 'sound.root', group: 'sound', kind: 'range', label: 'أساس النغمات', default: 146.83, min: 98, max: 220, step: 0.01, unit: 'هرتز' },
  { key: 'sound.reverb', group: 'sound', kind: 'range', label: 'صدى الفضاء', default: 0.55, min: 0, max: 1, step: 0.01 },

  // ───────── الجودة والأداء
  {
    key: 'quality.mode',
    group: 'quality',
    kind: 'select',
    label: 'الجودة',
    default: 'auto',
    options: [
      { value: 'auto', label: 'تلقائي' },
      { value: 'high', label: 'عالية' },
      { value: 'medium', label: 'متوسطة' },
      { value: 'low', label: 'خفيفة' },
    ],
  },
  { key: 'quality.targetFps', group: 'quality', kind: 'range', label: 'هدف الإطارات', default: 60, min: 30, max: 120, step: 5, unit: 'إطار/ث' },
  { key: 'quality.downBelow', group: 'quality', kind: 'range', label: 'انزل درجة إذا نزلت الإطارات تحت', hint: 'نسبة من الهدف', default: 0.82, min: 0.5, max: 0.98, step: 0.01 },
  { key: 'quality.downHold', group: 'quality', kind: 'range', label: 'مدة الهبوط قبل ما ينزل', default: 1.6, min: 0.5, max: 6, step: 0.1, unit: 'ث' },
  { key: 'quality.upAbove', group: 'quality', kind: 'range', label: 'اطلع درجة إذا ثبتت الإطارات فوق', hint: 'نسبة من الهدف', default: 0.97, min: 0.7, max: 1, step: 0.01 },
  { key: 'quality.upHold', group: 'quality', kind: 'range', label: 'مدة الثبات قبل ما يطلع', default: 9, min: 3, max: 30, step: 1, unit: 'ث' },
  { key: 'quality.minFps', group: 'quality', kind: 'range', label: 'أدنى إطارات مقبولة (الجودة الخفيفة)', default: 30, min: 15, max: 45, step: 1, unit: 'إطار/ث' },
  { key: 'perf.p95Ms', group: 'quality', kind: 'range', label: 'فحص الأداء: أقصى زمن إطار مقبول (الأبطأ 5%)', hint: '22 مللي ثانية ≈ 45 إطار؛ 16.7 = 60 إطار', default: 22, min: 8, max: 50, step: 0.5, unit: 'مللي ث' },
  { key: 'perf.dwellSeconds', group: 'quality', kind: 'range', label: 'فحص الأداء: مدة الوقوف بكل مستوى', default: 5, min: 1, max: 15, step: 1, unit: 'ث' },
  { key: 'quality.dprHigh', group: 'quality', kind: 'range', label: 'دقة الشاشة — عالية', default: 2.5, min: 1, max: 4, step: 0.05 },
  { key: 'quality.dprMedium', group: 'quality', kind: 'range', label: 'دقة الشاشة — متوسطة', default: 1.75, min: 1, max: 3, step: 0.05 },
  { key: 'quality.dprLow', group: 'quality', kind: 'range', label: 'دقة الشاشة — خفيفة', default: 1.15, min: 0.6, max: 2, step: 0.05 },
  { key: 'quality.densityMedium', group: 'quality', kind: 'range', label: 'كثافة الجسيمات — متوسطة', default: 0.62, min: 0.1, max: 1, step: 0.02 },
  { key: 'quality.densityLow', group: 'quality', kind: 'range', label: 'كثافة الجسيمات — خفيفة', default: 0.34, min: 0.05, max: 1, step: 0.02 },

  { key: 'quality.bloomHigh', group: 'quality', kind: 'range', label: 'مستويات التوهج — عالية', default: 5, min: 0, max: 6, step: 1 },
  { key: 'quality.bloomMedium', group: 'quality', kind: 'range', label: 'مستويات التوهج — متوسطة', default: 3, min: 0, max: 6, step: 1 },
  { key: 'quality.bloomLow', group: 'quality', kind: 'range', label: 'مستويات التوهج — خفيفة', default: 0, min: 0, max: 6, step: 1 },
  { key: 'quality.smokeHigh', group: 'quality', kind: 'range', label: 'خطوات دخان الخلية — عالية', default: 30, min: 6, max: 40, step: 1 },
  { key: 'quality.smokeMedium', group: 'quality', kind: 'range', label: 'خطوات دخان الخلية — متوسطة', default: 18, min: 6, max: 40, step: 1 },
  { key: 'quality.smokeLow', group: 'quality', kind: 'range', label: 'خطوات دخان الخلية — خفيفة', default: 9, min: 6, max: 40, step: 1 },
  { key: 'quality.tapsHigh', group: 'quality', kind: 'range', label: 'عينات ضبابية الاندفاع — عالية', default: 12, min: 0, max: 14, step: 1 },
  { key: 'quality.tapsMedium', group: 'quality', kind: 'range', label: 'عينات ضبابية الاندفاع — متوسطة', default: 7, min: 0, max: 14, step: 1 },
  { key: 'quality.tapsLow', group: 'quality', kind: 'range', label: 'عينات ضبابية الاندفاع — خفيفة', default: 0, min: 0, max: 14, step: 1 },

  // ───────── المكتبات الظاهرة
  ...CATALOG.libraries.map(libVisible),
];

export type SettingKey = string;

export const DEF_BY_KEY: Map<string, Def> = new Map(DEFS.map((d) => [d.key, d]));

export type Values = Record<string, boolean | number | string>;

export function defaults(): Values {
  const v: Values = {};
  for (const d of DEFS) v[d.key] = d.default;
  return v;
}
