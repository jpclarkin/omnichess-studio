/** Axis tick values for a chart: the top, middle and bottom of the plotted range, as whole numbers. */
export function axisTicks(min: number, max: number): { top: number; mid: number; bottom: number } {
  return { top: Math.round(max), mid: Math.round((min + max) / 2), bottom: Math.round(min) };
}
