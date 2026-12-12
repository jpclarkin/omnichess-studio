import { busyNoteSlot } from "./busyNote";

export function BusyNoteSlot({ busy }: { busy: boolean }) {
  const s = busyNoteSlot(busy);
  return (
    <p className={s.className} aria-live={s.ariaLive} title={s.title}>
      {s.text}
    </p>
  );
}
