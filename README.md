# Quote Assistant – test chat site

A small **React + Vite** chat site for testing the **n8n quote workflow** with real ERP sign-in.

> **In one sentence:** a salesperson signs in with their ERP account, describes a window blind
> by typing, tapping or speaking, and the n8n workflow collects the details, checks every rule
> and returns the real price from the ERP.

---

## Contents

1. [The big picture](#1-the-big-picture)
2. [How the browser reaches the servers](#2-how-the-browser-reaches-the-servers)
3. [Inside the chat site](#3-inside-the-chat-site)
4. [Signing in and staying signed in](#4-signing-in-and-staying-signed-in)
5. [What happens when you send a message](#5-what-happens-when-you-send-a-message)
6. [Voice notes](#6-voice-notes)
7. [The n8n workflow](#7-the-n8n-workflow)
8. [Quote stages](#8-quote-stages)
9. [Run it](#9-run-it)
10. [Settings](#10-settings)
11. [Using the chat](#11-using-the-chat)
12. [Errors and alerts](#12-errors-and-alerts)
13. [Security notes](#13-security-notes)
14. [Project files](#14-project-files)

---

## 1. The big picture

```mermaid
flowchart LR
    U["👤 Salesperson"] --> C["💬 Chat site<br/>React · localhost:5173"]
    C -- "sign-in only<br/>login · refresh · logout" --> B["🏢 ERP dev backend<br/>apid.erp.dev.intteq.com"]
    C -- "every message<br/>(text, taps or voice) + token" --> N["⚙️ n8n workflow<br/>localhost:5678"]
    N -- "products, fields, price<br/>(same user token)" --> B
    N -- "understands text,<br/>transcribes voice" --> AI["🧠 Google Gemini"]
    N -- "remembers each chat" --> DB[("🗄️ PostgreSQL<br/>quote_sessions")]
```

| Part | Its job |
| --- | --- |
| **Chat site** (this project) | The screen: sign-in, chat, buttons, voice notes, price card and alerts. It holds **no business rules**. |
| **ERP backend** | The source of truth: sign-in, product catalogue, field rules and the **price**. |
| **n8n workflow** | The "brain" that runs the conversation, one message at a time. |
| **Gemini AI** | Turns everyday wording ("zebra, 48 3/8 by 60, inside") and voice notes into data. |
| **PostgreSQL** | n8n's notebook: keeps each chat's answers between messages. |

**Golden rule:** the AI only *reads* messages. Code checks every rule, and the price always comes
from the ERP, so the AI can never invent a price.

---

## 2. How the browser reaches the servers

The browser only ever talks to `http://localhost:5173`. The Vite dev server
([vite.config.ts](vite.config.ts)) passes on **exactly two kinds** of request and blocks the rest.

```mermaid
flowchart LR
    BR["🌐 Browser"] --> V{"Vite dev server<br/>localhost:5173"}
    V -- "/api/auth/*" --> ERP["ERP dev backend<br/>(login · refresh · logout)"]
    V -- "/n8n/webhook/*<br/>/n8n/webhook-test/*" --> N8N["n8n webhooks<br/>(chat messages)"]
    V -. "anything else in n8n<br/>(editor, REST API)" .-x X["⛔ not reachable"]
    V -- "everything else" --> APP["React app files"]
```

- The `/n8n` prefix is removed before the request reaches n8n.
- If n8n is not running, the proxy answers `502 { "proxyError": "n8n_unreachable" }` and the chat
  shows **"The assistant is offline."**
- The backend's refresh-token cookie is rewritten to `localhost`, so a reload keeps you signed in.

---

## 3. Inside the chat site

### Component map

```mermaid
flowchart TD
    main["main.tsx<br/>tries the refresh cookie, then renders"] --> AP["AuthProvider<br/>(who is signed in)"]
    AP --> App["App.tsx"]
    App -- "not signed in" --> LP["LoginPage"]
    App -- "signed in" --> CP["ChatPage<br/>(the conversation, cancel / undo)"]

    CP --> ML["MessageList"]
    CP --> MI["MessageInput<br/>(text box, 🎤, Send)"]
    CP --> AL["AlertPanel<br/>(Alerts · testing)"]

    ML --> PC["PriceCard"]
    ML --> VB["VoiceBubble<br/>(▶ play-back)"]
    ML --> AC["AnswerCard<br/>(tap to answer)"]
    AC --> EC["EditCard<br/>(Change something)"]

    MI --> VR["useVoiceRecorder hook"]
    VR --> AU["lib/audio.ts<br/>(→ 16 kHz mono WAV)"]
```

### Layers

```mermaid
flowchart LR
    subgraph UI["Screens & components"]
        LP2["LoginPage"]
        CP2["ChatPage + components"]
    end
    subgraph LOGIC["Logic"]
        AC2["auth/AuthContext.tsx"]
        AS["api/assistant.ts<br/>sendMessage · sendVoice"]
        AT["api/auth.ts<br/>login · refresh · logout"]
        H["api/http.ts<br/>axios + token in memory"]
    end
    UI --> LOGIC
    AS --> AT
    AS --> H
    AT --> H
    H --> PROXY["Vite proxy"]
```

| Layer | Files | What it does |
| --- | --- | --- |
| Start-up | `main.tsx`, `App.tsx` | Restores the session from the refresh cookie, then shows Login or Chat |
| Sign-in state | `auth/AuthContext.tsx` | Holds the signed-in user; `signIn` / `signOut` |
| API | `api/http.ts`, `api/auth.ts`, `api/assistant.ts` | All network calls, token refresh, error mapping |
| Pages | `pages/LoginPage.tsx`, `pages/ChatPage.tsx` | The two screens |
| Components | `components/*` | Message list, input, price card, answer and edit cards, voice bubble, alerts |
| Voice | `hooks/useVoiceRecorder.ts`, `lib/audio.ts` | Recording, 60 s limit, WAV conversion |

### Where the code is

```mermaid
pie showData
    title Lines of code in src/ (about 2,540)
    "Components" : 1089
    "Pages" : 595
    "API (auth, chat, http)" : 489
    "Voice hook" : 181
    "Audio helpers" : 86
    "Sign-in context" : 46
    "Start-up files" : 42
```

---

## 4. Signing in and staying signed in

The site uses the **same three calls as the ERP**: `POST /api/auth/login`, `POST /api/auth/refresh`
and `DELETE /api/auth/logout`.

```mermaid
sequenceDiagram
    autonumber
    actor S as Salesperson
    participant C as Chat site
    participant B as ERP backend

    Note over C: Page opens
    C->>B: POST /api/auth/refresh (refresh cookie)
    alt cookie still valid
        B-->>C: new access token → straight to the chat
    else no valid cookie
        B-->>C: 401 → show the sign-in page
        S->>C: username + password
        C->>B: POST /api/auth/login (+ vertical "blinds")
        B-->>C: access token + HttpOnly refresh cookie
    end
    Note over C: Token kept in memory only
    S->>C: Sign out
    C->>B: DELETE /api/auth/logout
    C->>C: forget token and chat session
```

Before **every** chat message the site checks the token. If it has less than **60 seconds** left,
it refreshes it first, because n8n (not the site) calls the ERP with it and cannot refresh it itself.
If several calls need a refresh at the same time, they share one refresh request.

---

## 5. What happens when you send a message

```mermaid
sequenceDiagram
    autonumber
    actor S as Salesperson
    participant C as Chat site
    participant N as n8n
    participant DB as PostgreSQL
    participant AI as Gemini
    participant B as ERP API

    S->>C: "Zebra, bedroom, 48 3/8 by 60, inside mount"
    C->>C: Refresh token if < 60 s left
    C->>N: POST /webhook/quote-assistant<br/>{ sessionId, chatInput } + Bearer token
    N->>DB: Load this chat's saved answers
    N->>B: Product types
    N->>AI: Which product is this?
    N->>B: Field definitions for that product
    N->>AI: Which details were given?
    N->>N: Validate every rule (inches, options, chain length…)
    alt details missing
        N-->>C: Question + buttons / boxes
    else all valid
        N-->>C: Summary to confirm
    else confirmed ("yes")
        N->>B: POST /pricing-rules/simulate
        N-->>C: Unit price + line total (USD)
    end
    N->>DB: Save the answers
    C-->>S: Reply, price card, any alert
    opt n8n says SESSION_EXPIRED
        C->>C: Refresh token and resend once
    end
```

### What is sent and what comes back

| Direction | Shape |
| --- | --- |
| **Typed message** → n8n | JSON `{ sessionId, chatInput }` |
| **Tapped answers** → n8n | JSON `{ sessionId, chatInput, form: { values: [{ fieldKey, value }] } }` |
| **Voice note** → n8n | `multipart/form-data` with `sessionId` and `audio` (WAV) |
| **Every answer** ← n8n | one JSON object, shown below |

```json
{
  "reply": "Price for 1 × Dual Shade:\n• Unit price: $48.00\n• Line total: $48.00",
  "stage": "priced",
  "price": { "unitPrice": 48, "lineTotal": 48, "currency": "USD" },
  "form": null,
  "alert": null,
  "errorClass": null,
  "inputType": "text",
  "transcript": null,
  "correlationId": "c0a8…-1763457000000"
}
```

| Field | Meaning |
| --- | --- |
| `reply` | Text shown to the salesperson |
| `stage` | `collecting`, `awaiting_confirmation`, `priced` or `cancelled` |
| `price` | Only when priced (US dollars) |
| `form` | Buttons or boxes to answer this reply (see [Tap to answer](#tap-to-answer)) |
| `alert` | Only when a person needs to act (shown in the Alerts panel) |
| `errorClass` | e.g. `SESSION_EXPIRED`, so the site can refresh and resend |
| `inputType` / `transcript` | `voice` and what n8n heard, for voice notes |
| `correlationId` | Shown as `ref …` under the reply; find the run in n8n → **Executions** |

**One chat = one `sessionId`.** It is a random ID kept in this tab's `sessionStorage`, so a reload
carries on the same quote. **Cancel** and **New quote** switch to a fresh ID.

---

## 6. Voice notes

```mermaid
flowchart LR
    M["🎤 Microphone"] --> R["MediaRecorder<br/>WebM / Ogg / MP4<br/>(max 60 s)"]
    R --> W["Convert in the browser<br/>16 kHz mono WAV<br/>≈ 32 KB per second"]
    W --> P["Kept in tab memory<br/>for ▶ play-back"]
    W --> U["Upload to n8n<br/>multipart · max 5 MB"]
    U --> T["n8n: Gemini<br/>transcribes"]
    T --> Q["Handled like a<br/>typed message"]
    Q --> B["Your bubble shows<br/>what n8n heard"]
```

1. Click the 🎤 button next to **Send** and allow the microphone when the browser asks.
2. Speak the requirement (up to 60 seconds; it stops by itself at 60 s).
3. Click **Stop & send** (or **Cancel** to throw it away).

Browsers record in different formats, so every recording is converted to WAV, which Gemini
reliably accepts (about 2 MB for 60 s). Your bubble then shows a WhatsApp-style player so you can
listen again, with what n8n heard written underneath.

**Listening again:** every voice note you send stays playable (▶ / ⏸, tap the bar to jump,
← / → keys skip 2 s). Only one note plays at a time, and it plays the exact WAV that was sent.

**Privacy:** recordings live **only in this browser tab's memory**. They go nowhere except to n8n
for transcription, nothing is saved in a database, and they are cleared on **New quote**,
**Sign out**, or when the tab is closed or reloaded.

- The 🎤 button only appears in browsers that can record (current Chrome, Edge, Firefox, Safari).
- The microphone works on `http://localhost` and on https sites only.
- The microphone is switched off as soon as recording stops, is cancelled, or you sign out.
- Notes shorter than 1 second are rejected with a message.

---

## 7. The n8n workflow

The workflow is in [n8n/quote-assistant-workflow.json](n8n/quote-assistant-workflow.json)
(**Quote Assistant (chat + voice)**). It handles typed messages, tapped answers and voice notes
on one webhook. A node-by-node guide is in
[quote-assistant-workflow-explained.md](quote-assistant-workflow-explained.md).

```mermaid
flowchart TD
    W["Webhook<br/>POST /webhook/quote-assistant"] --> IV{"Is voice?"}
    IV -- "yes" --> PA["Prepare Audio"] --> TR["Transcribe<br/>(Gemini)"] --> UT["Use Transcript"] --> LS
    IV -- "no" --> LS["Load State<br/>(PostgreSQL)"]
    LS --> IT["Init Turn<br/>token, message, cancel / undo"]
    IT --> QR{"Quick reply?<br/>cancel · new quote · undo"}
    QR -- "yes: no AI needed" --> PR

    QR -- "no" --> GPT["Get Product Types<br/>(ERP)"] --> PK{"Product known?"}
    PK -- "no" --> EP["Extract Product<br/>(Gemini)"] --> CHK["Check Product"] --> POK{"Product OK?"}
    POK -- "no: ask which product" --> PR
    PK -- "yes" --> GFD
    POK -- "yes" --> GFD["Get Field Definitions<br/>(ERP)"]

    GFD --> TA{"Tapped answers?"}
    TA -- "yes: exact values" --> VA
    TA -- "no" --> EF["Extract Fields<br/>(Gemini)"] --> VA["Validate Attributes<br/>(all rules in code)"]
    VA --> RP{"Ready to price?"}
    RP -- "no: ask or confirm" --> PR
    RP -- "yes" --> GP["Get Price<br/>(ERP simulate)"] --> PR

    HE["Handle Error<br/>friendly message + alert"] --> PR
    PR["Prepare Reply"] --> SS["Save State<br/>(PostgreSQL)"] --> SR["Send Response"]

    PA -. error .-> HE
    UT -. error .-> HE
    GPT -. error .-> HE
    EP -. error .-> HE
    GFD -. error .-> HE
    EF -. error .-> HE
    GP -. error .-> HE
```

Every message enters at **Webhook** and leaves at **Send Response** with exactly **one** JSON
answer. Shortcuts keep it fast:

| Shortcut | What it skips |
| --- | --- |
| **Quick reply?** — *cancel*, *new quote*, *undo*, yes/no to "are you sure?" | All AI and ERP calls |
| **Product known?** — the product was chosen earlier in this chat | The product AI step |
| **Tapped answers?** — values from buttons and boxes | The field AI step |

**ERP calls made by n8n** (all with the salesperson's own token, retried up to 3 times):

| Node | ERP endpoint |
| --- | --- |
| Get Product Types | `GET /product-catalogue/product-types` |
| Get Field Definitions | `GET /field-definitions/sub-type/{code}` |
| Get Price | `POST /pricing-rules/simulate` |

**What Validate Attributes checks:** required fields, allowed and active options, whole numbers
and ⅛-inch fractions, **inches only** (cm, mm or feet are never converted; it asks again),
defaults (e.g. quantity 1), auto-selecting a single possible option, and the chain length from the
height:

```mermaid
xychart-beta
    title "Chain length is set from the height"
    x-axis "Height (inches, up to)" ["≤ 40", "≤ 60", "≤ 80", "≤ 100", "> 100"]
    y-axis "Chain length" 0 --> 70
    bar [20, 30, 40, 50, 60]
```

---

## 8. Quote stages

```mermaid
stateDiagram-v2
    [*] --> collecting: first message
    collecting --> collecting: details missing → ask again
    collecting --> awaiting_confirmation: all details valid → summary
    awaiting_confirmation --> collecting: "Change something"
    awaiting_confirmation --> priced: "yes"
    priced --> collecting: change a detail → re-price
    collecting --> cancelled: Cancel quote
    awaiting_confirmation --> cancelled: Cancel quote
    cancelled --> collecting: Undo / new details
    priced --> [*]: New quote
```

| Stage | Status label in the chat | Meaning |
| --- | --- | --- |
| `collecting` | Collecting details | Still asking for details |
| `awaiting_confirmation` | Waiting for your confirmation | Everything is valid; summary shown |
| `priced` | Priced | Price returned from the ERP |
| `cancelled` | Cancelled | The quote was cleared (Undo can bring it back) |

---

## 9. Run it

**Requirements**

- Node.js 20 or later
- n8n running on `http://localhost:5678` with
  [n8n/quote-assistant-workflow.json](n8n/quote-assistant-workflow.json) imported and **Active**
  (production URL `/webhook/quote-assistant`). Only one workflow can own that path.
- In n8n: set `BASE_URL` in the **Init Turn** node, add **Google Gemini** and **Postgres**
  credentials, and create the state table:

```sql
CREATE TABLE quote_sessions (
  session_id TEXT PRIMARY KEY,
  state JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

**Start the site** (Windows: Command Prompt or PowerShell, in this folder):

```powershell
npm install
```

```powershell
npm run dev
```

Open http://localhost:5173 and sign in with your ERP username and password.

| Script | What it does |
| --- | --- |
| `npm run dev` | Starts the dev server with the proxy on port 5173 |
| `npm run build` | Type-checks and builds into `dist/` |
| `npm run preview` | Serves the built site (note: the proxy only runs with `npm run dev`) |

---

## 10. Settings

Copy [.env.example](.env.example) to `.env.development` and change what you need.

| Setting | Default | Meaning |
| --- | --- | --- |
| `VITE_API_PROXY_TARGET` | `https://apid.erp.dev.intteq.com` | Dev backend, used only for `/api/auth` |
| `VITE_APP_VERTICAL` | `blinds` | Sent with login and refresh, as in the ERP |
| `VITE_N8N_PROXY_TARGET` | `http://localhost:5678` | Your n8n |
| `VITE_N8N_WEBHOOK_PATH` | `/webhook/quote-assistant` | Use `/webhook-test/quote-assistant` while editing in n8n |

Restart `npm run dev` after changing these.

---

## 11. Using the chat

### What the screen shows

```mermaid
flowchart LR
    subgraph Screen["Chat page"]
        direction TB
        H["Header: user · status label · New quote · Cancel quote · Sign out"]
        subgraph Body[" "]
            direction LR
            CH["Conversation<br/>• replies & your messages<br/>• price card<br/>• tap-to-answer cards<br/>• voice players<br/>• ref … under each reply"]
            AP["Alerts (testing)<br/>every alert from n8n<br/>+ chat-site errors"]
        end
        IN["Input: text box · 🎤 · Send"]
        H --> Body --> IN
    end
```

- Assistant replies, with a **price card** when n8n returns `price`
- A **status label**: Collecting details / Waiting for your confirmation / Priced / Cancelled
- **Alerts (testing)** panel on the right: every `alert` n8n returns, plus chat-site errors
- `ref …` under each reply = the `correlationId` to look up the run in n8n → Executions

### Tap to answer

When the assistant asks for details, it also shows them as buttons and boxes in its message:

| Question type | What you see |
| --- | --- |
| **Choices** (cassette type, colour, control…) | Tap one; colours show a colour dot. Tap again to unselect. |
| **Measurements** | A number box with a ⅛-inch fraction list |
| **Yes / No** | Two buttons |
| **Other text** | A small box |
| **Product and type**, **"get the price?"**, **"cancel this quote?"** | One-tap buttons |

- **Send answers** turns on once every *required* question is answered; **Clear** starts the card again.
- Tapped answers are sent as exact values, so n8n **skips the AI step** (faster, no spelling mistakes).
- Typing or a voice note still works at any time; the card then closes.
- An answered card stays in the chat with the chosen answers and an **Answered** badge.

### Change something

On the "Please check this quote" summary, **Change something** opens every detail of the quote,
pre-filled and grouped into sections (Size & mount, Fabric, Cassette, Control & finish, Other details).

- Open a section and change what you need. A changed value shows *● changed · was …*, and its
  section shows **N changed**.
- Choices that depend on another one update by themselves: change the fabric and its colour list
  changes; when only one colour or tier fits, it's set for you (shown as *set by …*).
- Chain length can't be edited: it's set from the height (*updates when saved*).
- **Save changes** sends only what changed; the assistant checks it and shows the updated summary
  before pricing. **Discard changes** closes the editor without changing anything.

### Cancel, new quote and undo

You can stop a quote at any point, even while the assistant is still answering.

```mermaid
flowchart LR
    Q["Quote in progress"] -- "Cancel quote / say 'cancel'" --> C["Cancelled"]
    Q -- "New quote / say 'start over'" --> N["Fresh quote"]
    C -- "Undo / say 'bring it back'" --> Q
    N -- "Undo (before you carry on)" --> Q
```

| What you do | What happens |
| --- | --- |
| Click **Cancel quote** (shown while a quote is in progress) | The quote is cleared and the status shows **Cancelled** |
| Click **New quote** | The quote is cleared and a fresh one starts |
| Type or say *cancel*, *cancel this quote*, *stop*, *forget it* | Same as Cancel quote (answered instantly, no AI call) |
| Type or say *new quote*, *start over*, *reset* | Same as New quote |
| *new quote, roller shade 36 by 72* | Clears the old quote **and** uses the new details straight away |
| Click **Undo**, or type or say *undo* / *bring it back* | The cancelled quote comes back with all its answers |

- **Are you sure?** The site asks first once you've sent 2 or more messages in the quote; the
  assistant asks first when 3 or more answers are saved. Small quotes are cleared straight away.
- *cancel the motor* is **not** treated as cancelling the quote; it's a change to that option.
- Undo works for the last cancelled quote only, and only until you carry on with the new one.
- The buttons start a fresh chat session, so a reply that was still on its way can never bring a
  cancelled quote back.

---

## 12. Errors and alerts

```mermaid
flowchart LR
    F["❌ Something fails"] --> W{"Where?"}
    W -- "in n8n (ERP, AI, audio)" --> HE["Handle Error node"]
    HE --> M["Friendly reply"]
    HE --> A["Alert: severity + team"]
    HE --> K["Saved answers kept"]
    W -- "between browser and n8n" --> CS["Chat site message<br/>offline · timeout · 404 · bad answer"]
    A --> P["Alerts (testing) panel"]
    CS --> P
```

| Error class (from n8n) | Typical cause | Alert | Who should act |
| --- | --- | --- | --- |
| `SESSION_EXPIRED` | Sign-in token expired | none (site refreshes and resends) | — |
| `NETWORK_OR_TIMEOUT` | ERP API unreachable | CRITICAL | Developers |
| `TEMPORARY` | API busy (429/502/503/504) | CRITICAL | Developers |
| `SERVER_ERROR` | API error 500 | WARNING | Developers |
| `BAD_REQUEST` | API rejected the details | WARNING | Developers |
| `FORBIDDEN` | User not allowed | WARNING | Developers |
| `CATALOGUE_NOT_FOUND` | Product setup missing | WARNING | Catalogue team |
| `NO_FIELD_DEFINITIONS` | Product has no options set up | WARNING | Catalogue team |
| `PRICING_NOT_FOUND` | No active price rule | WARNING | Pricing team |
| `BAD_RESPONSE` | Price missing in the API answer | CRITICAL | Developers |
| `TRANSCRIPTION_FAILED` / `TRANSCRIPTION_BUSY` | Gemini could not transcribe | WARNING | Developers |
| `EMPTY_TRANSCRIPT`, `AUDIO_TOO_LARGE`, `BAD_AUDIO` | Unclear, too long or wrong file | none | — |
| `PROCESSING_ERROR` | AI or other problem | WARNING | Developers |

| Chat-site message | Cause |
| --- | --- |
| *The assistant is offline.* | n8n is not running (proxy returns 502) |
| *The assistant workflow isn't listening (HTTP 404).* | Workflow not Active, or wrong webhook path |
| *The assistant is taking too long.* | No answer within 45 seconds |
| *That voice note is too large.* | n8n returned 413 |
| *Your sign-in has expired.* | The refresh cookie no longer works: sign in again |

---

## 13. Security notes

- The access token is kept **in memory only** (never localStorage); a reload restores it through
  the backend's HttpOnly refresh cookie, like the ERP.
- Only the chat session ID is kept in `sessionStorage`.
- Every sign-in/refresh/logout call gives up after 20 seconds; chat calls after 45 seconds.
- The dev server listens on `localhost` only and sends basic protection headers
  (no framing, `nosniff`, `no-referrer`, and the microphone allowed for this site only).
- Only n8n's webhook paths are reachable through the site, not the n8n editor or its REST API.
- n8n passes the user's token on to the ERP for each call and never saves it.
- Recordings are never stored by the site; they exist only in memory until sent.

---

## 14. Project files

```text
quote-assistant-chat/
├── index.html                       Page shell
├── vite.config.ts                   Dev server, proxy rules, security headers
├── .env.example                     Settings to copy into .env.development
├── n8n/
│   └── quote-assistant-workflow.json   The n8n workflow (chat + voice)
├── quote-assistant-workflow-explained.md   Node-by-node guide to the workflow
├── public/images/                   Logos
└── src/
    ├── main.tsx                     Start-up: restore session, render the app
    ├── App.tsx                      Login page or chat page
    ├── index.css                    Tailwind styles
    ├── auth/AuthContext.tsx         Signed-in user, signIn / signOut
    ├── api/
    │   ├── http.ts                  axios instance, token held in memory
    │   ├── auth.ts                  login, refresh, logout, token checks
    │   └── assistant.ts             sendMessage, sendVoice, session IDs, error mapping
    ├── pages/
    │   ├── LoginPage.tsx            Sign-in form
    │   └── ChatPage.tsx             Conversation, stages, cancel / undo
    ├── components/
    │   ├── MessageList.tsx          The conversation
    │   ├── MessageInput.tsx         Text box, 🎤 and Send
    │   ├── AnswerCard.tsx           Tap-to-answer buttons and boxes
    │   ├── EditCard.tsx             "Change something" editor
    │   ├── answerUi.tsx             Shared pieces for the cards
    │   ├── PriceCard.tsx            Unit price and line total
    │   ├── VoiceBubble.tsx          Voice-note player
    │   └── AlertPanel.tsx           Alerts (testing) panel
    ├── hooks/useVoiceRecorder.ts    Microphone recording, 60 s limit
    └── lib/audio.ts                 WAV conversion and voice limits
```

**Tech stack:** React 19 · TypeScript · Vite 8 · Tailwind CSS 4 · axios · jwt-decode.
