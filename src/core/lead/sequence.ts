export const lastStep = 5;

export function nextStep(step: number): number | null {
  return step + 1 <= lastStep ? step + 1 : null;
}
