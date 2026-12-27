export const STEPS = ["车架", "涂装", "底盘", "总装", "调试", "终检", "包装入库"] as const;

export type Step = (typeof STEPS)[number];

export function nextStep(step: string): string {
  const index = STEPS.indexOf(step as Step);
  if (index < 0 || index === STEPS.length - 1) return "完成";
  return STEPS[index + 1];
}
