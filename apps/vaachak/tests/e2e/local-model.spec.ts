import { expect, test } from "./fixtures";

test.skip(
  process.env.E2E_LOCAL_REHEARSAL !== "1",
  "Requires an opt-in localhost build and installed qwen2.5:3b model",
);

for (const [track, opening, follow] of [
  [
    "Interview practice",
    "I introduced a checklist when our robot build slipped behind schedule.",
    "I asked two teammates to test each motor and we found a loose cable before the demo.",
  ],
  [
    "Talk it through",
    "In our study group everyone writes one question on a card and puts it in a bowl.",
    "We draw one card, discuss the question in pairs and compare explanations.",
  ],
  [
    "Chat repair",
    "I changed slides you spent all evening designing. Can we restore your version?",
    "I will add comments first and wait for approval before changing slides.",
  ],
]) {
  test("real local model completes " + track, async ({ page }) => {
    await page.goto("/");
    await page
      .getByRole("button", { name: "Try a free 2-minute sample" })
      .click();
    await page.getByRole("button", { name: "Practise a conversation" }).click();
    await page.getByRole("button", { name: track, exact: true }).click();
    for (const [message, button] of [
      [opening, "Send opening answer"],
      [follow, "Get my coaching cue"],
    ]) {
      await page.getByLabel("Your response").fill(message);
      const response = page.waitForResponse(
        (r) => r.url() === "http://127.0.0.1:11434/api/chat",
      );
      await page.getByRole("button", { name: button }).click();
      const result = await response;
      expect(result.ok()).toBeTruthy();
      const json = await result.json();
      expect(json.done).toBe(true);
      await expect(
        page.getByText(json.message.content.trim(), { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("On-device AI", { exact: true }),
      ).toBeVisible();
    }
    await page
      .getByLabel("Your response")
      .fill("Can we agree on one small next step?");
    await page.getByRole("button", { name: "Finish rehearsal" }).click();
    await page.getByRole("button", { name: "Review conversation" }).click();
    await expect(page.getByText(opening, { exact: true })).toBeVisible();
    await expect(page.getByText(follow, { exact: true })).toBeVisible();
  });
}
