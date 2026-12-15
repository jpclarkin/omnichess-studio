import { axisTicks } from "../../services/chartAxis";

/**
 * Y-axis labels for an SVG line chart whose plot runs from `plotTop` to `plotBottom` inside a `viewH`-high viewBox
 * and is rendered `heightClass` tall. Labels sit at the same relative heights as the lines.
 * Decorative: the chart's own aria-label states the range.
 */
export function ChartYAxis({ min, max, viewH, plotTop, plotBottom, heightClass, title }: {
  min: number; max: number; viewH: number; plotTop: number; plotBottom: number; heightClass: string; title: string;
}) {
  const t = axisTicks(min, max);
  const rows: [number, number][] = [[t.top, plotTop], [t.mid, (plotTop + plotBottom) / 2], [t.bottom, plotBottom]];
  return (
    <div className={`relative w-9 shrink-0 text-[10px] text-slate-400 font-mono ${heightClass}`} aria-hidden="true">
      <span className="absolute left-0 -top-3.5 text-[10px] text-slate-500 font-sans whitespace-nowrap">{title}</span>
      {rows.map(([v, at]) => (
        <span key={at} className="absolute right-0 -translate-y-1/2 leading-none" style={{ top: `${(at / viewH) * 100}%` }}>{v}</span>
      ))}
    </div>
  );
}
