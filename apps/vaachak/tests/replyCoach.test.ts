import { afterEach, expect, it, vi } from "vitest";
import { coachReply, dailyScene, scenes } from "../src/features/replyCoach";

afterEach(() => vi.unstubAllGlobals());
const scene = scenes[0];
const coach = () => coachReply(scene, "Where?", new AbortController().signal);
const guide = { label: "Practice guide", tip: scene.cue };

it("rotates through the full deck by local calendar day, including across a year boundary", () => {
  const week = Array.from({ length: 7 }, (_, i) =>
    dailyScene(new Date(2026, 11, 29 + i)),
  );
  expect(new Set(week).size).toBe(7);
  expect(dailyScene(new Date(2026, 11, 29, 23, 59))).toBe(week[0]);
  expect(dailyScene(new Date(2027, 0, 5))).toBe(week[0]);
});
it.each(["unavailable", "downloadable", "downloading"])(
  "uses the guide for %s models without creating a session",
  async (state) => {
    const create = vi.fn();
    vi.stubGlobal("LanguageModel", { availability: async () => state, create });
    expect(await coach()).toEqual(guide);
    expect(create).not.toHaveBeenCalled();
  },
);
it("runs without a model API", async () => {
  vi.stubGlobal("LanguageModel", undefined);
  expect(await coach()).toEqual(guide);
});
it.each(["", "x".repeat(321), "failure", "Ask when to meet."])(
  "validates output and releases the session",
  async (output) => {
    const session = {
      destroy: vi.fn(),
      prompt: vi.fn(async (_text: string) => {
        if (output === "failure") throw Error("inference unavailable");
        return output;
      }),
    };
    vi.stubGlobal("LanguageModel", {
      availability: async () => "available",
      create: async () => session,
    });
    expect(await coach()).toEqual(
      output === "Ask when to meet."
        ? { label: "On-device AI suggestion", tip: output }
        : guide,
    );
    expect(JSON.parse(session.prompt.mock.calls[0][0] as string)).toMatchObject(
      { draft: "Where?", goal: scene.task },
    );
    expect(session.destroy).toHaveBeenCalledOnce();
  },
);
