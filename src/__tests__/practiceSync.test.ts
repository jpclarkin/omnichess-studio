import { describe, expect, it } from "vitest";
import { createPracticeLog, memoryStore } from "../services/practiceLog";
import {
  PULL_OVERLAP_MS,
  chunk,
  fromCloudEventRow,
  pullStartIso,
  syncPractice,
  toCloudEventRow,
  type CloudEventRow,
  type CursorStore,
  type PracticeCloud,
} from "../services/practiceSync";
import { defaultPrefs, withDayMinutes, type CoachingPrefs } from "../services/coachingPrefs";
import { mergePrefs, syncCoachingPrefs, type CloudPrefsRow, type PrefsCloud, type PrefsLocal } from "../services/coachingPrefsSync";

function makeLog(device = 0) {
  let t = 1_000_000;
  let n = 0;
  return createPracticeLog(memoryStore(), { now: () => (t += 10), newId: () => `0000000${device}-0000-4000-8000-${String(++n).padStart(12, "0")}` });
}

function fakeCloud(opts: { failUploadAfter?: number } = {}) {
  const rows = new Map<string, CloudEventRow>();
  let clock = 5_000_000;
  let uploads = 0;
  const cloud: PracticeCloud & { rows: typeof rows; batches: number[] } = {
    rows,
    batches: [],
    async upload(batch) {
      if (opts.failUploadAfter !== undefined && uploads >= opts.failUploadAfter) throw new Error("network down");
      uploads++;
      cloud.batches.push(batch.length);
      for (const r of batch) if (!rows.has(r.id)) rows.set(r.id, { ...r, created_at: new Date((clock += 1000)).toISOString() });
    },
    async fetchSince(since, limit) {
      return [...rows.values()]
        .filter((r) => !since || Date.parse(r.created_at!) >= Date.parse(since))
        .sort((a, b) => Date.parse(a.created_at!) - Date.parse(b.created_at!))
        .slice(0, limit);
    },
  };
  return cloud;
}

function memCursor(): CursorStore & { value: string | null } {
  const c = { value: null as string | null, get: () => c.value, set: (v: string) => void (c.value = v) };
  return c;
}

const fb = (i: number) => ({ target: "drill" as const, id: `d${i}`, value: "ok" as const });

describe("row conversion and helpers", () => {
  it("round-trips an event through a cloud row", async () => {
    const log = makeLog();
    const ev = (await log.record("feedback", fb(1)))!;
    const row = toCloudEventRow(ev);
    expect(row).toMatchObject({ id: ev.id, kind: "feedback", occurred_at: new Date(ev.at).toISOString() });
    expect(fromCloudEventRow(row)).toEqual({ id: ev.id, kind: "feedback", payload: ev.payload, at: ev.at });
  });
  it("chunks", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 3)).toEqual([]);
  });
  it("starts pulls slightly before the cursor", () => {
    expect(pullStartIso(null)).toBeNull();
    expect(pullStartIso("garbage")).toBeNull();
    const iso = "2026-12-11T10:00:00.000Z";
    expect(Date.parse(pullStartIso(iso)!)).toBe(Date.parse(iso) - PULL_OVERLAP_MS);
  });
});

describe("syncPractice", () => {
  it("uploads unsent events in batches of 200 and marks them sent", async () => {
    const log = makeLog();
    for (let i = 0; i < 450; i++) await log.record("feedback", fb(i));
    const cloud = fakeCloud();
    const res = await syncPractice(cloud, log, memCursor());
    expect(cloud.batches).toEqual([200, 200, 50]);
    expect(res.uploaded).toBe(450);
    expect(cloud.rows.size).toBe(450);
    expect(await log.unsent()).toHaveLength(0);
    expect(await log.count()).toBe(450); // pulling its own rows back adds nothing
    expect(res.downloaded).toBe(0);
  });

  it("is idempotent: a second run uploads nothing and duplicates nothing", async () => {
    const log = makeLog();
    await log.record("feedback", fb(1));
    const cloud = fakeCloud();
    const cursor = memCursor();
    await syncPractice(cloud, log, cursor);
    const again = await syncPractice(cloud, log, cursor);
    expect(again).toEqual({ uploaded: 0, downloaded: 0 });
    expect(cloud.rows.size).toBe(1);
  });

  it("keeps unsent events when an upload fails, and retries later", async () => {
    const log = makeLog();
    for (let i = 0; i < 250; i++) await log.record("feedback", fb(i));
    const flaky = fakeCloud({ failUploadAfter: 1 });
    await expect(syncPractice(flaky, log, memCursor())).rejects.toThrow("network down");
    expect(await log.unsent()).toHaveLength(50); // first batch of 200 landed, the rest wait
    expect(await log.count()).toBe(250); // nothing lost locally
    const ok = fakeCloud();
    for (const r of flaky.rows.values()) ok.rows.set(r.id, r);
    const res = await syncPractice(ok, log, memCursor());
    expect(res.uploaded).toBe(50);
    expect(ok.rows.size).toBe(250);
  });

  it("keeps engine_match events local when the cloud rejects the new kind, without breaking sync", async () => {
    const log = makeLog();
    await log.record("feedback", fb(1));
    await log.record("engine_match", { matched: true, strict: false, goal: 3, streak: 1, source: "game", phase: "opening", ms: 100 });
    const cloud = fakeCloud();
    const upload = cloud.upload;
    cloud.upload = async (batch) => {
      if (batch.some((r) => r.kind === "engine_match")) throw new Error('new row violates check constraint "practice_events_kind_check"');
      return upload(batch);
    };
    const res = await syncPractice(cloud, log, memCursor());
    expect(res.uploaded).toBe(1);
    expect((await log.unsent()).map((e) => e.kind)).toEqual(["engine_match"]);
    expect(await log.count()).toBe(2);
  });

  it("keeps eval_guess local when only that kind is rejected, still uploading engine_match", async () => {
    const log = makeLog();
    await log.record("engine_match", { matched: true, strict: false, goal: 3, streak: 1, source: "game", phase: "opening", ms: 100 });
    await log.record("eval_guess", { mode: "quick", truthPawns: 1, result: "correct", streak: 1, source: "game", phase: "opening", ms: 100 });
    const cloud = fakeCloud();
    const upload = cloud.upload;
    cloud.upload = async (batch) => {
      if (batch.some((r) => r.kind === "eval_guess")) throw new Error('violates check constraint "practice_events_kind_check"');
      return upload(batch);
    };
    const res = await syncPractice(cloud, log, memCursor());
    expect(res.uploaded).toBe(1);
    expect((await log.unsent()).map((e) => e.kind)).toEqual(["eval_guess"]);
  });

  it("uploads engine_match events once the cloud accepts them", async () => {
    const log = makeLog();
    await log.record("engine_match", { matched: false, strict: true, goal: 3, streak: 0, source: "puzzle", phase: "endgame", ms: 100 });
    const cloud = fakeCloud();
    expect((await syncPractice(cloud, log, memCursor())).uploaded).toBe(1);
    expect(await log.unsent()).toHaveLength(0);
  });

  it("merges events from another device by id and sets the cursor", async () => {
    const other = makeLog(1);
    await other.record("drill_attempt", { drillId: "g:1", correct: true, firstTry: true, hintsUsed: 0, ms: 900, revealed: false });
    const cloud = fakeCloud();
    await syncPractice(cloud, other, memCursor());

    const mine = makeLog();
    await mine.record("feedback", fb(9));
    const cursor = memCursor();
    const res = await syncPractice(cloud, mine, cursor);
    expect(res).toEqual({ uploaded: 1, downloaded: 1 });
    expect((await mine.all()).map((e) => e.kind).sort()).toEqual(["drill_attempt", "feedback"]);
    expect((await mine.unsent()).length).toBe(0);
    expect(cursor.value).not.toBeNull();
    expect((await syncPractice(cloud, mine, cursor)).downloaded).toBe(0);
  });

  it("ignores malformed cloud rows", async () => {
    const log = makeLog();
    const cloud = fakeCloud();
    cloud.rows.set("x", { id: "x", kind: "nonsense", payload: {}, occurred_at: "2026-01-01T00:00:00Z", created_at: "2026-01-01T00:00:00Z" });
    const res = await syncPractice(cloud, log, memCursor());
    expect(res.downloaded).toBe(0);
    expect(await log.count()).toBe(0);
  });
});

function fakePrefsLocal(initial: CoachingPrefs) {
  const state = { prefs: initial, backups: [] as CoachingPrefs[] };
  const local: PrefsLocal & { state: typeof state } = {
    state,
    load: () => state.prefs,
    save: (p, at) => {
      state.prefs = { ...p, updatedAt: at };
      return null;
    },
    backup: (p) => void state.backups.push(p),
  };
  return local;
}

function fakePrefsCloud(initial: CloudPrefsRow | null) {
  const c: PrefsCloud & { row: CloudPrefsRow | null } = {
    row: initial,
    async fetch() {
      return c.row;
    },
    async upsert(row) {
      c.row = row;
      return row;
    },
  };
  return c;
}

describe("coaching prefs sync", () => {
  const edited = (at: number, mins = 30): CoachingPrefs => ({ ...withDayMinutes(defaultPrefs(), 0, mins), updatedAt: at });

  it("mergePrefs follows last-write-wins", () => {
    expect(mergePrefs(defaultPrefs(), null)).toEqual({ kind: "none" });
    expect(mergePrefs(edited(10), null)).toEqual({ kind: "upload" });
    expect(mergePrefs(defaultPrefs(), { prefs: edited(5), at: 5 })).toEqual({ kind: "download", backupLocal: false });
    expect(mergePrefs(edited(10), { prefs: edited(5, 45), at: 5 })).toEqual({ kind: "upload" });
    expect(mergePrefs(edited(5), { prefs: edited(10, 45), at: 10 })).toEqual({ kind: "download", backupLocal: true });
    expect(mergePrefs(edited(5, 45), { prefs: edited(5, 20), at: 5 })).toEqual({ kind: "download", backupLocal: true }); // tie: cloud wins
    expect(mergePrefs(edited(5), { prefs: edited(9), at: 9 })).toEqual({ kind: "none", adoptAt: 9 });
  });

  it("uploads newer local edits", async () => {
    const local = fakePrefsLocal(edited(100));
    const cloud = fakePrefsCloud(null);
    expect(await syncCoachingPrefs(cloud, local)).toBe("uploaded");
    expect(cloud.row?.at).toBe(100);
  });

  it("downloads a newer cloud copy and backs up the replaced local edit", async () => {
    const local = fakePrefsLocal(edited(100, 30));
    const cloud = fakePrefsCloud({ prefs: edited(200, 90), at: 200 });
    expect(await syncCoachingPrefs(cloud, local)).toBe("downloaded");
    expect(local.state.prefs.availability.minutes[0]).toBe(90);
    expect(local.state.prefs.updatedAt).toBe(200);
    expect(local.state.backups).toHaveLength(1);
    expect(local.state.backups[0].availability.minutes[0]).toBe(30);
  });

  it("a fresh browser adopts the cloud copy without a backup", async () => {
    const local = fakePrefsLocal(defaultPrefs());
    const cloud = fakePrefsCloud({ prefs: { ...edited(200, 15) }, at: 200 });
    expect(await syncCoachingPrefs(cloud, local)).toBe("downloaded");
    expect(local.state.backups).toHaveLength(0);
  });

  it("repairs a damaged cloud row instead of throwing", async () => {
    const local = fakePrefsLocal(defaultPrefs());
    const cloud = fakePrefsCloud({ prefs: "garbage", at: 50 });
    await expect(syncCoachingPrefs(cloud, local)).resolves.toBeDefined();
    expect(local.state.prefs.availability.minutes).toEqual(defaultPrefs().availability.minutes);
  });
});
