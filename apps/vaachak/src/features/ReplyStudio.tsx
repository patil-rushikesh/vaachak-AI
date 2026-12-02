import { Rehearsal } from "./Rehearsal";
import React, { useEffect, useRef, useState } from "react";
import { Button, Card, Field, Label, Pill, Row, Title } from "../components/ui";
import { colors } from "../theme";
import { coachReply, dailyScene, scenes } from "./replyCoach";

export function ReplyStudio() {
  const [rehearsal, setRehearsal] = useState(false);
  const [index, setIndex] = useState(() => dailyScene(new Date()));
  const [stage, setStage] = useState<"intro" | "write" | "revise" | "done">(
    "intro",
  );
  const [draft, setDraft] = useState("");
  const [revision, setRevision] = useState("");
  const [busy, setBusy] = useState(false);
  const [coach, setCoach] = useState({ label: "", tip: "" });
  const request = useRef<AbortController | null>(null);
  const scene = scenes[index];

  useEffect(
    () => () => {
      request.current?.abort();
      request.current = null;
    },
    [],
  );

  async function getCue() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const result = await coachReply(scene, draft.trim(), controller.signal);
      if (request.current === controller) {
        setCoach(result);
        setRevision(draft);
        setStage("revise");
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  if (rehearsal) return <Rehearsal close={() => setRehearsal(false)} />;
  return (
    <Card style={{ backgroundColor: "#F1F4FF", borderColor: "#CCD6F4" }}>
      <Row style={{ justifyContent: "space-between" }}>
        <Title small>Reply Studio</Title>
        <Pill
          tone="blue"
          text={
            stage === "intro"
              ? "2 min · Writing"
              : stage === "write"
                ? "1 of 2 · Draft"
                : stage === "revise"
                  ? "2 of 2 · Revise"
                  : "Practice complete"
          }
        />
      </Row>
      <Title small>{scene.title}</Title>
      <Card
        style={{
          alignSelf: "flex-start",
          borderBottomLeftRadius: 3,
          backgroundColor: colors.paper,
        }}
      >
        <Label>{scene.message}</Label>
      </Card>
      <Label>{scene.task}</Label>
      {stage === "intro" && (
        <Button title="Try this reply" onPress={() => setStage("write")} />
      )}
      {stage === "write" && (
        <>
          <Field
            label="Your first draft"
            multiline
            value={draft}
            disabled={busy}
            onChangeText={(v) => setDraft(v.slice(0, 500))}
          />
          <Button
            title="Get a coaching cue"
            busy={busy}
            disabled={!draft.trim() || busy}
            onPress={getCue}
          />
        </>
      )}
      {stage === "revise" && (
        <>
          <Pill text={coach.label} />
          <Label>{coach.tip}</Label>
          <Label muted>One possible reply</Label>
          <Label>{scene.example}</Label>
          <Field
            label="Your second draft"
            multiline
            value={revision}
            onChangeText={(v) => setRevision(v.slice(0, 500))}
          />
          <Button
            title="Compare my drafts"
            disabled={!revision.trim() || revision.trim() === draft.trim()}
            onPress={() => setStage("done")}
          />
        </>
      )}
      {stage === "done" && (
        <>
          <Label muted>First draft</Label>
          <Label>{draft.trim()}</Label>
          <Label muted>Second draft</Label>
          <Label>{revision.trim()}</Label>
          <Label>Which change helped you {scene.skill.toLowerCase()}?</Label>
        </>
      )}
      {(stage === "intro" || stage === "done") && (
        <Button
          title="Practise a conversation"
          kind="secondary"
          icon="chatbubbles-outline"
          onPress={() => setRehearsal(true)}
        />
      )}
      {!busy && (
        <Button
          title="Try another scene"
          kind="quiet"
          onPress={() => {
            setIndex((index + 1) % scenes.length);
            setDraft("");
            setRevision("");
            setStage("intro");
          }}
        />
      )}
    </Card>
  );
}
