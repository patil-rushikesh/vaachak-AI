import { expect, test, Page } from "./fixtures";
import { tracks } from "../../src/features/rehearsals";

async function open(page: Page, title: string) {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Try a free 2-minute sample" })
    .click();
  await page.getByRole("button", { name: "Practise a conversation" }).click();
  await page.getByRole("button", { name: title, exact: true }).click();
}
for (const track of tracks) {
  test(
    track.title + " completes offline with a follow-up, transfer and retry",
    async ({ page, context }) => {
      await page.addInitScript(() =>
        Object.defineProperty(globalThis, "LanguageModel", {
          value: undefined,
          configurable: true,
        }),
      );
      await open(page, track.title);
      await context.setOffline(true);
      await expect(
        page.getByText(track.opening, { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Send opening answer" }),
      ).toBeDisabled();
      const field = page.getByLabel("Your response", { exact: true });
      await field.fill("I checked the plan with my team.");
      await page.getByRole("button", { name: "Send opening answer" }).click();
      await expect(page.getByText(track.follow, { exact: true })).toBeVisible();
      await field.fill("We agreed to ask everyone before changing it.");
      await page.getByRole("button", { name: "Get my coaching cue" }).click();
      await expect(page.getByText(track.tip, { exact: true })).toBeVisible();
      await expect(
        page.getByText(track.transfer, { exact: true }),
      ).toBeVisible();
      await field.fill("Could we try meeting after lunch?");
      await page.getByRole("button", { name: "Finish rehearsal" }).click();
      await expect(
        page.getByText(track.example, { exact: true }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Review conversation" }).click();
      await expect(
        page.getByText("I checked the plan with my team.", { exact: true }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Retry the last situation" })
        .click();
      await expect(field).toHaveValue("");
      await field.fill("What time would work for you?");
      await page.getByRole("button", { name: "Finish rehearsal" }).click();
      await page
        .getByRole("button", { name: "Pick another rehearsal" })
        .click();
      await expect(
        page.getByRole("button", { name: "Back to Reply Studio" }),
      ).toBeVisible();
    },
  );
}

test("partner and coach receive the actual conversation turns", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(globalThis, "LanguageModel", {
      value: {
        availability: async () => "available",
        create: async () => ({
          prompt: async (raw: string) => {
            const data = JSON.parse(raw);
            if (!data.secondAnswer)
              return "Why did you choose " + data.firstAnswer + "?";
            return (
              "Explain how " + data.secondAnswer + " answers " + data.followUp
            );
          },
          destroy() {},
        }),
      },
      configurable: true,
    }),
  );
  await open(page, "Interview practice");
  await page.getByLabel("Your response").fill("paired review");
  await page.getByRole("button", { name: "Send opening answer" }).click();
  await expect(
    page.getByText("Why did you choose paired review?"),
  ).toBeVisible();
  await page.getByLabel("Your response").fill("shared ownership");
  await page.getByRole("button", { name: "Get my coaching cue" }).click();
  await expect(
    page.getByText(
      "Explain how shared ownership answers Why did you choose paired review?",
    ),
  ).toBeVisible();
  await expect(page.getByText("On-device AI", { exact: true })).toBeVisible();
});

test("a spoken answer can be recorded, replayed and submitted without typing", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["microphone"]);
  await open(page, "Talk it through");
  await page.getByRole("button", { name: "Record a take" }).click();
  await expect(page.getByText(/Recording · [1-9]/)).toBeVisible();
  await page.getByRole("button", { name: "Stop rehearsal recording" }).click();
  await page.getByRole("button", { name: "Play recording" }).click();
  await page.getByRole("button", { name: "Send opening answer" }).click();
  await expect(page.getByText(tracks[1].follow, { exact: true })).toBeVisible();
});
test("microphone denial keeps typed speaking practice available", async ({
  page,
}) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("Denied", "NotAllowedError");
    };
  });
  await open(page, "Talk it through");
  await page.getByRole("button", { name: "Record a take" }).click();
  await expect(page.getByText(/Microphone access is off/)).toBeVisible();
  await page
    .getByLabel("Your response")
    .fill("First, we each bring a question.");
  await expect(
    page.getByRole("button", { name: "Send opening answer" }),
  ).toBeEnabled();
});

test("leaving while the AI is thinking discards the old conversation", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(globalThis, "LanguageModel", {
      configurable: true,
      value: { availability: () => new Promise(() => {}) },
    }),
  );
  await open(page, "Interview practice");
  await page.getByLabel("Your response").fill("A synthetic interview answer");
  await page.getByRole("button", { name: "Send opening answer" }).click();
  await expect(page.getByText("Preparing your next turn…")).toBeVisible();
  await page.getByRole("button", { name: "Leave rehearsal" }).click();
  await page.getByRole("button", { name: "Practise a conversation" }).click();
  await page.getByRole("button", { name: "Chat repair", exact: true }).click();
  await expect(page.getByLabel("Your response")).toHaveValue("");
});

test("leaving during microphone permission releases a late stream", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["microphone"]);
  await page.addInitScript(() => {
    const media = navigator.mediaDevices;
    const acquire = media.getUserMedia.bind(media);
    media.getUserMedia = async (constraints) => {
      const stream = await acquire(constraints);
      const state = window as Window & {
        pendingMic?: { stream: MediaStream; release: () => void };
      };
      await new Promise<void>((release) => {
        state.pendingMic = { stream, release };
      });
      return stream;
    };
  });
  await open(page, "Talk it through");
  await page.getByRole("button", { name: "Record a take" }).click();
  await page.waitForFunction(() => "pendingMic" in window);
  await page.getByRole("button", { name: "Leave rehearsal" }).click();
  await page.evaluate(() =>
    (
      window as unknown as { pendingMic: { release: () => void } }
    ).pendingMic.release(),
  );
  await page.waitForFunction(() =>
    (
      window as unknown as { pendingMic: { stream: MediaStream } }
    ).pendingMic.stream
      .getTracks()
      .every((t) => t.readyState === "ended"),
  );
  await expect(
    page.getByRole("button", { name: "Try this reply" }),
  ).toBeVisible();
});
