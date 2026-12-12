import { useState } from "react";
import { BookOpen, ChevronDown, ChevronUp, ExternalLink, Library, Newspaper, PlayCircle, Puzzle } from "lucide-react";
import { ageLabel, RESOURCES_CHECKED_ON, resourcesFor, type ResourceKind } from "../../data/resources";
import type { FocusId } from "../../services/coachPlan";

const KIND_ICON: Record<ResourceKind, typeof BookOpen> = { article: Newspaper, video: PlayCircle, interactive: Puzzle, book: Library };
const KIND_LABEL: Record<ResourceKind, string> = { article: "Article", video: "Video", interactive: "Practice", book: "Book" };

/** Collapsed-by-default "Learn more" list of vetted reading, videos and practice for a focus area. */
export function ResourceList({ focusId }: { focusId: FocusId }) {
  const [open, setOpen] = useState(false);
  const items = resourcesFor(focusId);
  if (!items.length) return null;
  const age = ageLabel(RESOURCES_CHECKED_ON);
  return (
    <div className="border-t border-[#232733] pt-2">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center justify-between text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
      >
        <span>Learn more ({items.length})</span>
        {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>
      {open && (
        <div className="mt-2">
          <ul className="space-y-2">
            {items.map((r) => {
              const Icon = KIND_ICON[r.kind];
              const body = (
                <>
                  <Icon className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" aria-label={KIND_LABEL[r.kind]} />
                  <span className="min-w-0">
                    <span className="block text-sm text-sky-300 group-hover:text-sky-200">
                      {r.title} {r.url && <ExternalLink className="inline w-3 h-3 align-baseline" aria-hidden />}
                    </span>
                    <span className="block text-[11px] text-slate-500">
                      {r.source} · {r.level === "beginner" ? "Beginner" : "Intermediate"} · {r.free ? "Free" : "Paid or library"}
                    </span>
                    <span className="block text-xs text-slate-400">{r.note}</span>
                    {r.kind === "book" && r.url?.includes("openlibrary.org") && (
                      <span className="block text-[11px] text-slate-500">Open Library may ask you to confirm you&apos;re human.</span>
                    )}
                  </span>
                </>
              );
              return (
                <li key={r.id}>
                  {r.url ? (
                    <a href={r.url} target="_blank" rel="noopener noreferrer" className="group flex gap-2">{body}</a>
                  ) : (
                    <div className="flex gap-2">{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
          <p className={`text-[11px] mt-2 ${age.stale ? "text-amber-400/90" : "text-slate-500"}`}>
            Links were checked on {RESOURCES_CHECKED_ON}; sites change, so tell me if one is broken. {age.text}.
            {age.hint && ` ${age.hint}`}
          </p>
        </div>
      )}
    </div>
  );
}
