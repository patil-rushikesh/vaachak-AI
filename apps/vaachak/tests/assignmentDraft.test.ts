import { expect, it } from "vitest";
import {
  appendGenerated,
  assignmentDraftRequest,
} from "../src/features/assignmentDraft";
import type { Item } from "../src/api/types";
const quiz: Item = {
  kind: "choice",
  prompt: "Where is the key?",
  options: ["Attic", "Desk", "Garden", "Door"],
  correct: 1,
};
it("includes the focus, source, prior work and selected level and lets the model choose formats", () => {
  const payload = assignmentDraftRequest(
    "  Mystery  ",
    3,
    "B1",
    "Missing key",
    "Use the attic scene",
    "Plot development",
    [quiz],
  );
  expect(payload.topic).toBe("Mystery");
  expect(payload.level).toBe("B1");
  for (const text of [
    "Missing key",
    "attic scene",
    "Plot development",
    "Where is the key?",
    "Desk",
  ])
    expect(payload.context).toContain(text);
  expect(payload).not.toHaveProperty("kinds");
});
it("preserves editor changes and skips previous stems and recycled option sets", () => {
  const items = appendGenerated(
    [{ ...quiz, reviewed: true }],
    [
      { ...quiz, prompt: "Where is the KEY? " },
      {
        ...quiz,
        prompt: "Pick a location",
        options: quiz.options!.slice().reverse(),
      },
      { kind: "free", prompt: "Write a different ending." },
    ],
  );
  expect(items).toHaveLength(2);
  expect(items[0].reviewed).toBe(true);
  expect(items[1].reviewed).toBe(false);
});
