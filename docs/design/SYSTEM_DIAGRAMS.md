# VaachakAI system diagrams

Implementation baseline [8176522](https://github.com/patil-rushikesh/vaachak-AI/commit/81765227b9de6de029b4e3dbe34da8df36be84bb). This guide follows the Expo and FastAPI application and the deployment described in the repository. Deployment diagrams describe configuration, not a live inventory.

**The most important design boundary is where a practice turn ends.** A rehearsal turn ends on the learner's device. A submitted classroom or course attempt creates durable evidence on the server and can affect review, progress and teacher insights. A generated teaching draft has a third lifecycle. It becomes learner-facing content only through teacher publication.

| Question | View |
|---|---|
| What can each person accomplish? | [Learner use cases](#1-learner-use-cases) · [Teaching and operations use cases](#2-teaching-and-operations-use-cases) |
| What runs where, and who owns the data? | [Deployment](#3-deployment-and-trust-boundaries) · [Components](#4-components-and-data-ownership) |
| How does identity reach the application? | [Sign-in and restoration](#5-sign-in-and-session-restoration) |
| How do the two local learning features work? | [Reply Studio](#6-reply-studio) · [Conversation Rehearsal](#7-conversation-rehearsal) |
| What happens after a learner submits or a teacher requests AI content? | [Attempt and recovery](#8-assessed-attempt-and-recovery) · [Authoring and publication](#9-teacher-generation-and-publication) |

## 1. Learner use cases

People appear outside the product boundary. Rounded nodes represent user goals. A solid association connects an actor to a use case. A dashed arrow is an optional continuation. These diagrams describe capabilities. The sequence views below establish execution order.

```mermaid
flowchart LR
  G[Guest] --- Sample
  G --- Studio
  L[Signed-in learner] --- Studio
  L --- Join
  L --- Course
  L --- Personal
  L --- Journal
  L --- Goals
  L --- Account
  subgraph Client["Vaachak learning experience"]
    Sample([Try a short sample])
    Studio([Write and revise a daily reply])
    Role([Rehearse an interview, explanation or chat])
    Voice([Record and replay a private take])
    Join([Join a class and open assigned work])
    Course([Enrol and work through lessons])
    Personal([Start or resume a practice session])
    Attempt([Submit an answer and receive feedback])
    Journal([Review attempts and recommended practice])
    Goals([Set goals, preferences and reminders])
    Account([Manage, export or erase account data])
    Studio -. choose a rehearsal .-> Role
    Role -. interview or speaking track .-> Voice
    Join -. attempt task .-> Attempt
    Course -. attempt task .-> Attempt
    Personal -. attempt task .-> Attempt
    Journal -. retry eligible task .-> Attempt
  end
```

[Open scalable diagram](diagrams/learner-use-cases.svg)

The free sample is the guest entry. Signed-in learners reach Studio from Today. Recording in a rehearsal supports self-listening. Submitting audio in Player follows the server assessment path in view 8. Public quiz downloads support a limited offline activity. Pending submission tracking stores identifiers and does not preserve unsent audio or answer text. [Learner routes](../../apps/vaachak/src/features/routes.tsx) · [Guest entry](../../apps/vaachak/src/features/AuthScreen.tsx) · [Downloads](../../apps/vaachak/src/features/Downloads.tsx) · [Pending submissions](../../apps/vaachak/src/api/pending.ts)

## 2. Teaching and operations use cases

```mermaid
flowchart LR
  T[Teacher] --- Class
  T --- Course
  T --- Edit
  T --- Knowledge
  T --- Evidence
  O[Deployment operator] --- Health
  O --- Maintain
  subgraph Product["Classroom, authoring and operations"]
    Class([Create or archive classes and manage membership])
    Course([Organize units and lessons and assign courses])
    Edit([Create and autosave learning tasks])
    Draft([Request AI-generated draft items])
    Publish([Review tasks and publish an assignment])
    Knowledge([Review, publish or withdraw teaching notes])
    Evidence([Inspect class and learner evidence])
    Follow([Choose a targeted follow-up])
    Health([Check API, database, media and storage readiness])
    Maintain([Run migrations, retention and recovery procedures])
    Edit -. optional assistance .-> Draft
    Edit -. reviewed tasks .-> Publish
    Draft -. import items for review .-> Edit
    Evidence -. teacher decision .-> Follow
    Follow -. compose activity .-> Edit
  end
```

[Open scalable diagram](diagrams/teaching-use-cases.svg)

The teacher role controls authoring routes. Class ownership and learner membership constrain the records each request can access. A teacher reviewing a job receives draft items. Composer tracks review per item and edits clear that item's review flag. The operator uses deployment configuration and administration tools, outside the teacher UI. [Composer](../../apps/vaachak/src/features/Composer.tsx) · [Classroom API](../../classroom_web/server/main.py) · [Operations guide](../../deploy/backend/README.md)

## 3. Deployment and trust boundaries

```mermaid
flowchart TB
  subgraph Device["Learner or teacher device"]
    Web["Browser running Expo web"]
    Native["Installed Expo native client"]
    Local["Reply Studio and rehearsal state"]
    BrowserAI["Optional installed browser model"]
    Ollama["Optional Ollama on loopback port 11434"]
    Web --> Local
    Native --> Local
    Local -. supported browser .-> BrowserAI
    Local -. opted-in localhost rehearsal build .-> Ollama
  end
  CDN["Vercel web hosting"] -->|static bundle| Web
  subgraph Render["Render API container · configured single instance"]
    API["FastAPI API process"]
    Runner["Inline generation runner"]
    API -->|wake worker| Runner
  end
  Web -->|HTTPS API and bearer token| API
  Native -->|HTTPS API and bearer token| API
  DB[("Neon PostgreSQL")]
  Bucket[("Private S3-compatible audio")]
  Provider["Groq transcription and chat models"]
  Mail["Optional SMTP recovery service"]
  API -->|domain records and job admission| DB
  Runner -->|lease, result and status| DB
  API -->|private objects| Bucket
  API -. eligible assessments or synchronous drafts .-> Provider
  Runner -. queued draft generation .-> Provider
  API -. password recovery .-> Mail
```

[Open scalable diagram](diagrams/deployment.svg)

| Operating concern | Implementation consequence |
|---|---|
| Local development | SQLite and a local audio directory substitute for hosted persistence. Compose can run a separate worker. The durable jobs table coordinates generation in both worker modes. |
| Device AI availability | The default client uses an already available English browser model when supported. Only an opted-in rehearsal build served at localhost or 127.0.0.1 can call the local Ollama endpoint. Bundled examples and cues keep practice usable without inference. |
| Hosted availability | Render's blueprint specifies one instance, an inline runner and readiness at `/api/ready`. Readiness checks storage, database/schema and media capability. Provider readiness is configuration-only. A sleeping instance can delay queued work. |
| Platform scope | The active product uses Expo clients and FastAPI. Retained Dart libraries and Supabase migrations have their own CI coverage and architecture history. |

[Render blueprint](../../render.yaml) · [Local deployment](../../deploy/backend/compose.yaml) · [Readiness handler](../../classroom_web/server/operations.py) · [Model selection](../../apps/vaachak/src/features/replyCoach.ts) · [Earlier architecture](../LEGACY_ARCHITECTURE.md)

## 4. Components and data ownership

```mermaid
flowchart TB
  subgraph App["Expo application"]
    Nav["Router and AuthProvider"]
    Learn["Today, Player, Courses, Growth"]
    Teach["Classes, Composer, Knowledge, Insights"]
    Studio["Reply Studio, Rehearsal and replyCoach"]
    Cache["Query cache and API client"]
    Nav --> Learn & Teach
    Learn --> Studio
    Learn & Teach --> Cache
  end
  subgraph Server["FastAPI modules in one application"]
    Gate["Authentication, resource checks and request correlation"]
    Tasks["Classes, courses, knowledge and revisioned drafts"]
    Submit["Submission reservation and attempt orchestration"]
    Grade["Quiz grading, feedback, knowledge retrieval and AI adapter"]
    Review["Progress, recommendations and attention"]
    Jobs["Generation admission, budgets and leased jobs"]
    Gate --> Tasks & Submit & Review & Jobs
    Submit --> Grade
  end
  Cache -->|typed HTTP operations| Gate
  Tasks --> Content[("Membership, courses, assignments and teaching units")]
  Submit --> Attempts[("Submissions, attempts and task snapshots")]
  Submit --> Audio["AudioStore adapter"]
  Grade -->|published teaching context| Content
  Review -->|eligible scored evidence| Attempts
  Jobs --> Queue[("Generation usage and job rows")]
```

[Open scalable diagram](diagrams/components.svg)

Cylinder groups are logical record families in one SQL database. Media bytes live behind AudioStore. The API authorizes downloads and resolves the private object. The client owns transient recorder state and rehearsal text. Native session credentials use SecureStore, web credentials live in tab memory, and practice-session position can be recovered from the server. [API contract](../../postman/openapi.json) · [Audio storage](../../classroom_web/server/audio_store.py) · [Evidence](../../classroom_web/server/evidence.py) · [Insights](../../classroom_web/server/insights.py)

## 5. Sign-in and session restoration

```mermaid
sequenceDiagram
  actor U as User
  participant C as AuthProvider
  participant S as Native SecureStore
  participant A as Auth API
  participant D as SQL database
  U->>C: Sign in or register
  C->>A: POST auth/login or auth/register
  A->>D: Validate account or registration and create session
  A-->>C: Token and user including role
  opt Native client
    C->>S: Store session token
  end
  C->>C: Install bearer token, clear query cache and route by role
  opt Native app restarts with token
    C->>S: Read token
    C->>A: GET /api/me with bearer token
    alt Valid session
      A-->>C: Restore user
    else Unauthorized
      C->>C: Clear session, cached data and downloads
      C->>S: Remove token
    end
  end
  U->>C: Sign out
  C->>A: POST /api/auth/logout
  Note over C,S: Client clears local session even if logout request fails
```

[Open scalable diagram](diagrams/authentication.svg)

On web, a fresh page load requires authentication again. A non-authentication error during native restoration is surfaced as a recoverable startup error. [Auth provider](../../apps/vaachak/src/providers/Auth.tsx) · [API client](../../apps/vaachak/src/api/client.ts)

## 6. Reply Studio

```mermaid
sequenceDiagram
  actor L as Guest or learner
  participant S as Reply Studio
  participant C as Local coaching adapter
  participant M as Installed browser model
  L->>S: Open sample or Today
  S->>S: Select scene using local calendar day
  L->>S: Write first draft and request a cue
  S->>C: Scene, goal and draft with cancellation signal
  alt Supported browser model already available
    C->>M: Create English session and request one suggestion
    M-->>C: Generated suggestion
    C->>C: Validate output length and release session
  end
  alt Usable suggestion before deadline
    C-->>S: Labelled AI suggestion
  else Unavailable, invalid, failed or timed out
    C-->>S: Bundled scene-specific cue
  end
  S-->>L: Cue, worked example and editable draft
  L->>S: Revise wording and compare drafts
  S-->>L: First draft, second draft and reflection question
```

[Open scalable diagram](diagrams/reply-studio.svg)

Reply Studio and the rehearsal below share the bounded local suggestion adapter. The ten-second deadline keeps a stalled model from blocking the learner. Leaving the component cancels pending work. Neither loop submits a scored attempt. [Reply Studio](../../apps/vaachak/src/features/ReplyStudio.tsx) · [Coaching adapter](../../apps/vaachak/src/features/replyCoach.ts)

## 7. Conversation Rehearsal

```mermaid
sequenceDiagram
  actor L as Learner
  participant R as Rehearsal session
  participant V as Device recorder
  participant C as Local coaching adapter
  participant M as Selected local model
  L->>R: Choose interview, explanation or chat repair
  R-->>L: Opening prompt in partner role
  opt Interview or speaking track
    L->>V: Grant microphone access and record
    V-->>L: Replay take locally before submitting
    Note over L,V: Permission denial leaves typing available
  end
  loop Opening answer then follow-up answer
    L->>R: Submit typed words or a recorded take
    alt Typed words available
      R->>C: Goal, role and available conversation turns
      C->>M: Request partner question or coaching tip when available
      M-->>C: Candidate text
      C-->>R: Valid suggestion or fallback signal
    else Voice-only turn
      R->>R: Select bundled follow-up or cue
    end
    R-->>L: Show follow-up after turn one, coaching cue after turn two
  end
  R-->>L: Present a new situation for the same skill
  L->>R: Respond before seeing example
  R-->>L: Worked example, conversation review and retry
```

[Open scalable diagram](diagrams/conversation-rehearsal.svg)

The first generation uses the opening and the learner's first answer. The second also receives the actual follow-up, second answer and coaching focus. Only typed text enters inference. The app shows “Rehearsed aloud” in review for a voice-only answer. Audio is temporary and turn-local. A cancelled generation cannot populate a newly opened session. [Rehearsal state and recorder use](../../apps/vaachak/src/features/Rehearsal.tsx) · [Track definitions](../../apps/vaachak/src/features/rehearsals.ts) · [Live local-model acceptance tests](../../apps/vaachak/tests/e2e/local-model.spec.ts)

## 8. Assessed attempt and recovery

```mermaid
sequenceDiagram
  participant P as Learner Player
  participant A as Attempts API
  participant D as SQL evidence store
  participant B as AudioStore
  participant F as Feedback and provider adapter
  P->>P: Retain user-scoped submission UUID
  P->>A: POST /api/attempts with task version and answer
  A->>D: Check identity, replay hash, task access and version
  alt Existing completed submission with matching hash
    D-->>A: Prior attempt ID
    A-->>P: Original attempt result
  else New authorized submission
    A->>D: Commit processing reservation before provider I/O
    alt Choice, fill or listen quiz
      A->>A: Validate selected option and grade
    else Reading, constructed or free response
      opt Uploaded audio or confirmed transcription
        A->>B: Save validated upload or copy preview audio
        opt Audio has no supplied transcript
          A->>F: Request server transcription
        end
      end
      A->>F: Evaluate using target, words and available context
      F-->>A: Feedback with scoring basis or unscored result
    end
    alt Evaluation completed
      A->>D: Commit attempt, provenance and completed submission
      A-->>P: Attempt feedback and score status
    else Processing exception
      A->>D: Roll back pending changes
      A->>B: Discard newly created audio if present
      A->>D: Mark submission failed
      A-->>P: Recoverable error
    end
  end
  opt Response lost or submission state uncertain
    P->>A: GET /api/me/submissions/{client_uuid}
    A->>D: Resolve identity for authenticated learner
    A-->>P: Reconciliation status or absence
  end
```

[Open scalable diagram](diagrams/attempt-recovery.svg)

Reusing an identity with different input returns a conflict. A completed replay can recover historical evidence even after the task changes. A logical retry of a learning task has its own submission identity and must refer to a compatible earlier attempt. Reading comparison uses transcript evidence. Missing ASR can reject the submission before grading. Unscored evidence is excluded from scored progress. [Submit handler](../../classroom_web/server/main.py) · [Identity reservation](../../classroom_web/server/evidence.py) · [Feedback](../../classroom_web/server/feedback.py) · [Pending-submission UI](../../apps/vaachak/src/components/PendingSubmissions.tsx)

## 9. Teacher generation and publication

```mermaid
sequenceDiagram
  actor T as Teacher
  participant C as Composer
  participant A as Teacher API
  participant D as SQL database
  participant W as Generation worker
  participant G as Groq
  T->>C: Request draft items for topic and level
  C->>A: POST /api/ai/jobs with client UUID
  A->>D: Check teacher, existing identity and request hash
  alt Matching replay
    A-->>C: Existing job without new budget charge
  else New admitted job
    A->>D: Check pending cap, reserve rolling budget and commit queued job
    A->>W: Wake runner in inline mode
    A-->>C: Job state
    W->>D: Acquire lease and commit before provider call
    W->>G: Generate candidate items
    G-->>W: Candidate content or provider failure
    W->>W: Parse and validate candidate items
    W->>D: Write completed items or failure for matching lease
  end
  C->>A: Read own job status and results
  A-->>C: Items requiring review, pending state or failure
  opt Teacher imports completed items
    T->>C: Edit and approve individual tasks
    C->>A: Autosave serialized draft revisions
    T->>C: Publish reviewed assignment
    C->>C: Wait for pending draft writes
    C->>A: Submit assignment to authorized class
    A->>D: Persist assignment
    A-->>C: Assignment identity
    C->>A: Remove saved editor draft after publication
  end
```

[Open scalable diagram](diagrams/teacher-publication.svg)

The worker leases a job for ten minutes. An expired lease requeues interrupted work while retries remain. A lease match protects the final write. The default rolling daily budget admits up to 50 generations across teachers and 10 per teacher, shared with synchronous drafting. Provider failures consume the reserved budget. Two queued or running jobs per teacher is a separate admission limit. A teacher can still author manually when generation is unavailable. [Job lifecycle](../../classroom_web/server/generation_jobs.py) · [Budget reservation](../../classroom_web/server/generation_budget.py) · [Worker](../../classroom_web/server/inline_worker.py) · [Publication workflow](../../apps/vaachak/src/features/Composer.tsx)
