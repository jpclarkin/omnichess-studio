import { describe, expect, it } from "vitest";
import { autoDoneDrillTasks, type PlanTask } from "./coachPlan";

const task = (id: string, o: Partial<PlanTask> = {}): PlanTask => ({ id, day: 0, kind: "drills", focusId: "hung_material", title: id, detail: "", target: 6, ...o });

describe("autoDoneDrillTasks", () => {
  it("ticks a drills task once the week's solved count reaches its target", () => {
    const solved = (f: string) => (f === "hung_material" ? 6 : 0);
    expect(autoDoneDrillTasks([task("a")], {}, solved)).toEqual(["a"]);
    expect(autoDoneDrillTasks([task("a")], {}, () => 5)).toEqual([]);
  });
  it("lets an explicit tick or untick win", () => {
    expect(autoDoneDrillTasks([task("a")], { a: false }, () => 6)).toEqual([]);
    expect(autoDoneDrillTasks([task("a")], { a: true }, () => 6)).toEqual([]);
  });
  it("only applies to drills tasks that have a target", () => {
    expect(autoDoneDrillTasks([task("a", { kind: "review" }), task("b", { target: undefined })], {}, () => 99)).toEqual([]);
  });
  it("checks each task against its own focus area", () => {
    const tasks = [task("a", { focusId: "hung_material" }), task("b", { focusId: "mates", target: 3 })];
    expect(autoDoneDrillTasks(tasks, {}, (f) => (f === "mates" ? 3 : 1))).toEqual(["b"]);
  });
});
