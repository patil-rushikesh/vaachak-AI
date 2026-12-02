import { test, expect, Page, APIRequestContext } from "./fixtures";

const password = "Synthetic-Regression-482!";
const savedMessage = "Draft saved. You can return from Saved work.";

async function account(api: APIRequestContext, role = "teacher") {
  const email = `regression-${role}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.invalid`;
  const response = await api.post("/api/auth/register", {
    data: { name: "Regression Teacher", email, password, role },
  });
  expect(response.ok()).toBeTruthy();
  const data = await response.json();
  return { ...data, email, headers: { Authorization: `Bearer ${data.token}` } };
}

async function editor(page: Page, api: APIRequestContext) {
  const teacher = await account(api);
  const response = await api.post("/api/classes", {
    headers: teacher.headers, data: { name: "Autosave regression class" },
  });
  expect(response.ok()).toBeTruthy();
  const classroom = await response.json();
  await page.goto(`/Composer?args=${encodeURIComponent(JSON.stringify({ classId: classroom.id }))}`);
  await page.getByLabel("Email", { exact: true }).fill(teacher.email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Let’s practise", exact: true }).click();
  await expect(page.getByLabel("Title", { exact: true })).toBeVisible();
  return { teacher, classroom };
}

test("slow autosave persists edits made during the previous save using consecutive revisions", async ({ page, request }) => {
  const { teacher } = await editor(page, request);
  const writes: any[] = [];
  let release!: () => void;
  let started!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  const firstWrite = new Promise<void>((resolve) => { started = resolve; });
  await page.route("**/api/teacher/drafts/*", async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    writes.push(route.request().postDataJSON());
    const response = await route.fetch();
    if (writes.length === 1) { started(); await held; }
    await route.fulfill({ response });
  });
  try {
    await page.getByLabel("Title", { exact: true }).fill("First title");
    await firstWrite;
    await page.getByLabel("Title", { exact: true }).fill("Latest title");
    // Let the next debounce expire while the first response is still held.
    await page.waitForTimeout(2200);
    await expect(page.getByText(savedMessage, { exact: true })).toHaveCount(0);
    release();
    await expect(page.getByText(savedMessage, { exact: true })).toBeVisible();
    expect(writes.map((w) => w.payload.title)).toEqual(["First title", "Latest title"]);
    expect(writes.map((w) => w.revision)).toEqual([0, 1]);
    const drafts = await (await request.get("/api/teacher/drafts", { headers: teacher.headers })).json();
    expect(drafts).toHaveLength(1);
    expect(drafts[0].payload.title).toBe("Latest title");
    expect(drafts[0].revision).toBe(2);
  } finally { release(); }
});

test("failed autosave keeps changes unsaved and a manual retry saves the current content", async ({ page, request }) => {
  const { teacher } = await editor(page, request);
  await page.route("**/api/teacher/drafts/*", async (route) => {
    await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: "Temporary draft storage outage." }) });
  }, { times: 1 });
  await page.getByLabel("Title", { exact: true }).fill("Recover this draft");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByText(savedMessage, { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByText(savedMessage, { exact: true })).toBeVisible();
  const drafts = await (await request.get("/api/teacher/drafts", { headers: teacher.headers })).json();
  expect(drafts).toHaveLength(1);
  expect(drafts[0].payload.title).toBe("Recover this draft");
});

test("a queued newer snapshot recovers after the preceding save fails", async ({ page, request }) => {
  const { teacher } = await editor(page, request);
  let release!: () => void;
  let started!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  const firstWrite = new Promise<void>((resolve) => { started = resolve; });
  await page.route("**/api/teacher/drafts/*", async (route) => {
    started();
    await held;
    await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: "Temporary draft storage outage." }) });
  }, { times: 1 });
  try {
    await page.getByLabel("Title", { exact: true }).fill("Older snapshot");
    await firstWrite;
    await page.getByLabel("Title", { exact: true }).fill("Newer snapshot");
    await page.waitForTimeout(2200);
    release();
    await expect(page.getByText(savedMessage, { exact: true })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    const drafts = await (await request.get("/api/teacher/drafts", { headers: teacher.headers })).json();
    expect(drafts).toHaveLength(1);
    expect(drafts[0].payload.title).toBe("Newer snapshot");
    expect(drafts[0].revision).toBe(1);
  } finally { release(); }
});

test("publishing cancels pending autosave admission and never recreates the deleted draft", async ({ page, request }) => {
  const { teacher, classroom } = await editor(page, request);
  await page.getByLabel("Title", { exact: true }).fill("Publish original");
  await page.getByRole("button", { name: "+ read", exact: true }).click();
  await page.getByLabel("Sentence to read", { exact: true }).fill("Good morning.");
  await page.getByRole("switch", { name: "Approve task 1", exact: true }).click();
  await expect(page.getByText(savedMessage, { exact: true })).toBeVisible();
  let release!: () => void;
  let started!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  const publishing = new Promise<void>((resolve) => { started = resolve; });
  await page.route(`**/api/classes/${classroom.id}/assignments`, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const response = await route.fetch();
    started();
    await held;
    await route.fulfill({ response });
  });
  try {
    await page.getByLabel("Title", { exact: true }).fill("Publish latest");
    await page.getByRole("button", { name: "Publish assignment", exact: true }).click();
    await publishing;
    await page.waitForTimeout(2200);
    release();
    await expect(page.getByLabel("Title", { exact: true })).toHaveCount(0);
    const drafts = await (await request.get("/api/teacher/drafts", { headers: teacher.headers })).json();
    expect(drafts).toEqual([]);
    const assignments = await (await request.get(`/api/classes/${classroom.id}/assignments`, { headers: teacher.headers })).json();
    expect(assignments).toHaveLength(1);
    expect(assignments[0].title).toBe("Publish latest");
  } finally { release(); }
});

test("blank timezone is rejected visibly and valid preferences restore the progress journey", async ({ page, request }) => {
  const learner = await account(request, "learner");
  await page.goto("/");
  await page.getByLabel("Email", { exact: true }).fill(learner.email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Let’s practise", exact: true }).click();
  await page.getByRole("button", { name: "Open my account", exact: true }).click();
  await page.getByLabel("Timezone", { exact: true }).fill("");
  await page.getByRole("button", { name: "Save preferences", exact: true }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect((await request.get("/api/me/stats", { headers: learner.headers })).status()).toBe(200);
  await page.getByLabel("Timezone", { exact: true }).fill("Asia/Kolkata");
  await page.getByRole("button", { name: "Save preferences", exact: true }).click();
  await expect(page.getByText("Your preferences are saved.", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Progress", exact: true }).click();
  await expect(page.getByText("Your practice journal", { exact: true })).toBeVisible();
});
