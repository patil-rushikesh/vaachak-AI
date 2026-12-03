import type { Item } from "../api/types";

type EditorItem = Item & { reviewed?: boolean };
const stem = (item: Item) => item.prompt || item.text || item.answer || "";
const normalize = (text: string) =>
  text.trim().toLowerCase().replace(/\s+/g, " ");
const choices = (item: Item) =>
  JSON.stringify((item.options || []).map(normalize).sort());

export function assignmentDraftRequest(
  topic: string,
  count: number,
  level: string,
  title: string,
  instructions: string,
  focus: string | undefined,
  items: Item[],
) {
  let context = [
    title && "Assignment: " + title.slice(0, 250),
    focus && "Follow-up evidence: " + focus.slice(0, 400),
    instructions &&
      "Teacher instructions or source: " + instructions.slice(0, 2400),
  ]
    .filter(Boolean)
    .join("\n");
  const marker = "\nExisting tasks to avoid (JSON):\n";
  const previous: { stem: string; options: string[] }[] = [];
  for (const item of items) {
    const entry = { stem: stem(item), options: item.options || [] };
    if (!entry.stem) continue;
    if (
      context.length +
        marker.length +
        JSON.stringify([...previous, entry]).length <=
      4000
    )
      previous.push(entry);
  }
  if (previous.length) context += marker + JSON.stringify(previous);
  return { topic: topic.trim(), count, level, context };
}

export function appendGenerated(
  current: EditorItem[],
  draft: Item[],
): EditorItem[] {
  const merged = [...current];
  const stems = new Set(current.map((item) => normalize(stem(item))));
  const sets = new Set(
    current.filter((item) => item.options?.length).map(choices),
  );
  for (const item of draft) {
    if (merged.length >= 20) break;
    const key = normalize(stem(item));
    if (stems.has(key) || (item.options?.length && sets.has(choices(item))))
      continue;
    merged.push({ ...item, reviewed: false });
    stems.add(key);
    if (item.options?.length) sets.add(choices(item));
  }
  return merged;
}
