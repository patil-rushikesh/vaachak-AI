import { expect, test, type Page, type APIRequestContext } from "./fixtures";

const password = "Synthetic-Topic-482!";
async function account(request: APIRequestContext, role: string) {
  const email = `topic-${role}-${Date.now()}@example.invalid`;
  const result = await request.post("/api/auth/register", {
    data: { email, password, name: "Topic Practice", role },
  });
  expect(result.ok()).toBeTruthy();
  return {
    email,
    headers: { Authorization: "Bearer " + (await result.json()).token },
  };
}
async function login(page: Page, email: string, url = "/") {
  await page.goto(url);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page
    .getByRole("button", { name: "Let’s practise", exact: true })
    .click();
}

test("review-only evidence routes to prior work without drafting questions", async ({
  page,
  request,
}) => {
  const teacher = await account(request, "teacher");
  const classroom = await (
    await request.post("/api/classes", {
      headers: teacher.headers,
      data: { name: "Review class" },
    })
  ).json();
  const attention = {
    student_id: 9,
    name: "Demo learner",
    why: "Review previous answers",
    action: "review",
    reason: "declining",
  };
  await page.route("**/api/classes/*/attention", (route) =>
    route.fulfill({ json: { rows: [attention] } }),
  );
  let generations = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && /\/api\/ai\/(items|jobs)$/.test(r.url()))
      generations++;
  });
  await login(
    page,
    teacher.email,
    "/Insights?args=" +
      encodeURIComponent(JSON.stringify({ id: classroom.id })),
  );
  await expect(page.getByText(attention.why)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "See evidence" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Set a follow-up" }),
  ).toHaveCount(0);
  expect(generations).toBe(0);
});

test("generated comprehension passage survives teacher review, publication and learner grading", async ({
  page,
  request,
  browser,
}) => {
  test.skip(
    !process.env.E2E_TOPIC_PROVIDER,
    "Requires isolated backend with a live generation provider",
  );
  test.setTimeout(150000);
  const teacher = await account(request, "teacher"),
    learner = await account(request, "learner");
  const cl = await (
    await request.post("/api/classes", {
      headers: teacher.headers,
      data: { name: "River readers" },
    })
  ).json();
  expect(
    (
      await request.post("/api/classes/join", {
        headers: learner.headers,
        data: { code: cl.code },
      })
    ).ok(),
  ).toBeTruthy();
  await login(
    page,
    teacher.email,
    "/Composer?args=" + encodeURIComponent(JSON.stringify({ classId: cl.id })),
  );
  await page.getByLabel("Title", { exact: true }).fill("River reading");
  await page
    .getByLabel("Instructions", { exact: true })
    .fill(
      "Write an original passage about a river crossing. Ask about a detail, a reason and an inference.",
    );
  await page
    .getByLabel("Topic", { exact: true })
    .fill("Reading comprehension about a river crossing");
  await page.getByRole("button", { name: "B1", exact: true }).click();
  const response = page.waitForResponse(
    (r) => r.url().endsWith("/api/ai/items") && r.request().method() === "POST",
    { timeout: 100000 },
  );
  await page.getByRole("button", { name: "Draft three tasks" }).click();
  const result = await response;
  expect(result.ok()).toBeTruthy();
  const { items } = await result.json();
  expect(items).toHaveLength(3);
  expect(items[0].passage.toLowerCase()).toContain("river");
  expect(new Set(items.map((i: { prompt: string }) => i.prompt)).size).toBe(3);
  const publish = page.getByRole("button", { name: "Publish assignment" });
  await expect(publish).toBeDisabled();
  for (const [index, item] of items.entries()) {
    expect(item.options).toHaveLength(4);
    expect(item.passage).toBe(items[0].passage);
    await page
      .getByRole("switch", { name: `Approve task ${index + 1}`, exact: true })
      .click();
  }
  const published = page.waitForResponse(
    (r) => r.url().endsWith("/assignments") && r.request().method() === "POST",
  );
  await publish.click();
  const saved = await published;
  expect(saved.ok()).toBeTruthy();
  const assignment = (await saved.json()).id;
  const publicItems = await (
    await request.get("/api/assignments/" + assignment, {
      headers: learner.headers,
    })
  ).json();
  expect(publicItems.items[0]).not.toHaveProperty("correct");
  expect(publicItems.items[0]).not.toHaveProperty("answer");
  const session = await browser.newContext({
    baseURL: process.env.E2E_BASE_URL || "http://127.0.0.1:8082",
  });
  try {
    const student = await session.newPage();
    await login(
      student,
      learner.email,
      "/Player?args=" +
        encodeURIComponent(
          JSON.stringify({
            path: "/assignments/" + assignment,
            source: { assignment_id: assignment },
          }),
        ),
    );
    await expect(
      student.getByText(items[0].passage, { exact: true }),
    ).toBeVisible();
    await expect(student.getByRole("radio")).toHaveCount(4);
    await student.getByRole("radio").nth(items[0].correct).click();
    await student.getByRole("button", { name: "Check my answer" }).click();
    await expect(
      student.getByText("100% task score", { exact: true }),
    ).toBeVisible();
  } finally {
    await session.close();
  }
});
