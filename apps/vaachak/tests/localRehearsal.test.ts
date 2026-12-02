import { afterEach, expect, it, vi } from "vitest";
import { localSuggestion } from "../src/features/replyCoach";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});
function setup(hostname = "127.0.0.1") {
  vi.stubEnv("EXPO_PUBLIC_LOCAL_REHEARSAL", "1");
  vi.stubGlobal("window", { location: { hostname } });
  vi.stubGlobal("LanguageModel", undefined);
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
const run = () =>
  localSuggestion(
    "Ask one question",
    { firstAnswer: "I wrote a checklist." },
    new AbortController().signal,
    true,
  );

it("sends only the supplied rehearsal context to the loopback model", async () => {
  const fetch = setup();
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      done: true,
      message: { content: " How did that checklist help? " },
    }),
  });
  expect(await run()).toBe("How did that checklist help?");
  const [url, options] = fetch.mock.calls[0];
  expect(url).toBe("http://127.0.0.1:11434/api/chat");
  expect(options.credentials).toBe("omit");
  const body = JSON.parse(options.body);
  expect(body.model).toBe("qwen2.5:3b");
  expect(JSON.parse(body.messages[1].content)).toEqual({
    firstAnswer: "I wrote a checklist.",
  });
});
it.each(["", "classroom.example", "localhost.other.example"])(
  "does not access loopback from host %s",
  async (host) => {
    const fetch = setup(host);
    expect(await run()).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  },
);
it("requires explicit local build configuration", async () => {
  const fetch = setup();
  vi.stubEnv("EXPO_PUBLIC_LOCAL_REHEARSAL", "");
  expect(await run()).toBeUndefined();
  expect(fetch).not.toHaveBeenCalled();
});
it.each([
  { done: false, message: { content: "partial" } },
  { done: true, done_reason: "length", message: { content: "half" } },
  { done: true, message: { content: "x".repeat(321) } },
  { done: true, message: null },
])("uses the guide for unusable model output", async (data) => {
  setup().mockResolvedValue({ ok: true, json: async () => data });
  expect(await run()).toBeUndefined();
});
it("returns control if the local server stalls", async () => {
  vi.useFakeTimers();
  setup().mockReturnValue(new Promise(() => {}));
  const result = run();
  await vi.advanceTimersByTimeAsync(10000);
  expect(await result).toBeUndefined();
});
