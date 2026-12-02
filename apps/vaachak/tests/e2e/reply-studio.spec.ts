import { expect, test } from "./fixtures";

for (const mode of ["guide", "installed model", "stalled model"] as const) {
  test(`guest writes, revises and compares a reply with the ${mode}`, async ({
    page,
  }) => {
    await page.addInitScript((mode) => {
      Object.defineProperty(globalThis, "LanguageModel", {
        configurable: true,
        value: {
          availability: () =>
            mode === "stalled model"
              ? new Promise(() => {})
              : Promise.resolve(
                  mode === "guide" ? "downloadable" : "available",
                ),
          create: async () => ({
            prompt: async (input: string) =>
              "Clarify what you mean by " + JSON.parse(input).draft,
            destroy() {},
          }),
        },
      });
    }, mode);
    await page.goto("/");
    await page
      .getByRole("button", { name: "Try a free 2-minute sample" })
      .click();
    await page.getByRole("button", { name: "Try this reply" }).click();
    const cue = page.getByRole("button", { name: "Get a coaching cue" });
    await expect(cue).toBeDisabled();
    await page.getByLabel("Your first draft").fill("Maybe tomorrow.");
    await cue.click();
    await expect(
      page.getByText(
        mode === "installed model"
          ? "On-device AI suggestion"
          : "Practice guide",
        { exact: true },
      ),
    ).toBeVisible({ timeout: 15000 });
    if (mode === "installed model")
      await expect(
        page.getByText("Clarify what you mean by Maybe tomorrow."),
      ).toBeVisible();
    const compare = page.getByRole("button", { name: "Compare my drafts" });
    await expect(compare).toBeDisabled();
    await page
      .getByLabel("Your second draft")
      .fill("Would tomorrow at four work?");
    await compare.click();
    await expect(
      page.getByText("Maybe tomorrow.", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Would tomorrow at four work?", { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Try another scene" }).click();
    await page.getByRole("button", { name: "Try this reply" }).click();
    await expect(page.getByLabel("Your first draft")).toHaveValue("");
  });
}

test("signed-in learner can start Reply Studio from Today", async ({
  request,
  page,
}) => {
  const email = `studio-${Date.now()}@example.invalid`;
  const password = "Studio-learner-2026!";
  expect(
    (
      await request.post("/api/auth/register", {
        data: { name: "Studio Learner", email, password, role: "learner" },
      })
    ).ok(),
  ).toBeTruthy();
  await page.goto("/");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Let’s practise" }).click();
  await page.getByRole("button", { name: "Try this reply" }).click();
  await expect(page.getByLabel("Your first draft")).toBeVisible();
});
