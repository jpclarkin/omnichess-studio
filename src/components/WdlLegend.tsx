import React from "react";

/** Key for the "white% / draw% / black%" columns in opening book lists. */
export const WdlLegend: React.FC<{ className?: string }> = ({ className = "" }) => (
  <div className={`flex items-center justify-end gap-3 text-[10px] text-slate-400 px-1 ${className}`} aria-label="Column key: White wins, Draw, Black wins">
    <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm bg-slate-100 border border-slate-400" />White wins</span>
    <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm bg-slate-500" />Draw</span>
    <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm bg-slate-900 border border-slate-500" />Black wins</span>
  </div>
);
