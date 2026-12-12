import { tcAriaLabel, type TcFilter, type TcOption } from "../../services/timeControlFilter";

interface Props {
  options: TcOption[];
  value: TcFilter;
  onChange: (v: TcFilter) => void;
  /** Disabled on the Plan tab, which always covers all games. */
  disabled?: boolean;
}

/** Time-control selector shown at the top of My Improvement. Only offers time controls with games. */
export function TimeControlSelector({ options, value, onChange, disabled }: Props) {
  if (options.length <= 2) return null; // only All + a single time control: nothing to choose
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs" title={disabled ? "The weekly plan covers all your games." : undefined}>
      <span className="text-slate-400" aria-hidden="true">Time control:</span>
      <div role="group" aria-label="Time control" className="flex gap-1 bg-[#11131a] border border-[#232733] rounded-xl p-1 flex-wrap">
        {options.map((o) => {
          const active = disabled ? o.key === "all" : o.key === value;
          return (
            <button
              key={o.key}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              aria-label={tcAriaLabel(o)}
              title={`${o.analyzed} analyzed of ${o.games} games`}
              onClick={() => onChange(o.key)}
              className={`px-3 py-1 rounded-lg font-semibold ${active ? "bg-[#222736] text-white" : "text-slate-400"} ${disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer hover:text-slate-200"}`}
            >
              {o.label} <span className="text-[10px] text-slate-500">{o.analyzed}</span>
            </button>
          );
        })}
      </div>
      {disabled && <span className="text-slate-500">All games</span>}
    </div>
  );
}
