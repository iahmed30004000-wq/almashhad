// السلالم: أنصاف النغمات من الأساس. الاختيار من الإعدادات.
export const SCALES: Record<string, number[]> = {
  pentatonic: [0, 2, 4, 7, 9],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  hijaz: [0, 1, 4, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
};

export function scaleSteps(name: string): number[] {
  return SCALES[name] ?? SCALES.pentatonic;
}
