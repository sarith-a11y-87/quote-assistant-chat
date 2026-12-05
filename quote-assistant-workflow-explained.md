# Quote Assistant – n8n Workflow Explained

A simple guide to what each node in the **Quote Assistant (chat site)** workflow does and why it is there.

> **In one sentence:** a salesperson types a request in the chat site, n8n works out the product and details with AI, checks every rule in code, asks for anything missing, and finally returns the real price from the ERP, in US dollars.

---

## 1. The big picture

```mermaid
flowchart LR
    U["👤 Salesperson"] --> C["💬 Chat site<br/>(React, localhost:5173)"]
    C -- "login / refresh / logout only" --> B["🏢 ERP dev backend<br/>(Spring Boot)"]
    C -- "every chat message + user token" --> N["⚙️ n8n workflow<br/>(localhost:5678)"]
    N -- "catalogue, fields, price<br/>(same user token)" --> B
    N -- "reads messages" --> AI["🧠 Gemini AI"]
    N -- "remembers each chat" --> DB[("🗄️ State DB<br/>PostgreSQL")]
```

| Part | Job |
| --- | --- |
| **Chat site** | Where the salesperson signs in and chats. It only signs in with the ERP and sends messages to n8n. |
| **ERP backend** | The source of truth: login, product catalogue, field rules and the price calculation. |
| **n8n workflow** | The "brain" that runs the conversation, step by step. |
| **Gemini AI** | Reads free text such as "zebra, 48 3/8 by 60, inside mount" and turns it into data. |
| **State DB** | n8n's notebook: it remembers each chat's answers between messages. |

**Golden rule:** the AI only *reads* messages. Code checks every rule, and the **price always comes from the ERP**, so the AI can never invent a price.

---

## 2. The workflow at a glance

```mermaid
flowchart TD
    subgraph R["📥 Receiving the message"]
        N1["1. Webhook"] --> N2["2. Load State"] --> N3["3. Init Turn"]
    end

    subgraph P["🔎 Finding the product"]
        N4["4. Get Product Types"] --> N5{"5. Product known?"}
        N5 -- "no" --> N6["6. Extract Product (AI)"]
        N7(["7. Gemini (Product)"]) -. "AI brain" .-> N6
        N6 --> N8["8. Check Product"] --> N9{"9. Product OK?"}
    end

    subgraph D["📝 Collecting the details"]
        N10["10. Get Field Definitions"] --> N11["11. Extract Fields (AI)"]
        N12(["12. Gemini (Fields)"]) -. "AI brain" .-> N11
        N11 --> N13["13. Validate Attributes"] --> N14{"14. Ready to price?"}
    end

    subgraph G["💲 Getting the price"]
        N15["15. Get Price"]
    end

    subgraph E["🛟 Handling problems"]
        N16["16. Handle Error"]
    end

    subgraph O["📤 Replying"]
        N17["17. Prepare Reply"] --> N18["18. Save State"] --> N19["19. Send Response"]
    end

    N3 --> N4
    N5 -- "yes" --> N10
    N9 -- "yes" --> N10
    N9 -- "no: ask which product" --> N17
    N14 -- "yes" --> N15
    N14 -- "no: ask or confirm" --> N17
    N15 --> N17

    N4 -. "error" .-> N16
    N6 -. "error" .-> N16
    N10 -. "error" .-> N16
    N11 -. "error" .-> N16
    N15 -. "error" .-> N16
    N16 --> N17
```

Every message enters at **node 1** and leaves at **node 19** with exactly **one** JSON answer. Dotted "error" lines go to the safety net (node 16).

---

## 3. What each node does

### 📥 Receiving the message

| # | Node | What it does | Why it's needed |
| --- | --- | --- | --- |
| 1 | **Webhook** | The front door. It receives each chat message from the chat site, along with the salesperson's login token. | Without it, the chat site has no way to reach n8n. |
| 2 | **Load State** | Opens the notebook. It looks up this chat's earlier answers in the database. | n8n forgets everything between messages, so it must reload what was said before. |
| 3 | **Init Turn** | Gets ready. It reads the token, the message and the saved answers, and starts over if the message is "new quote". | Puts everything in one place for the next nodes, and creates a reference number (`correlationId`) for tracing. |

### 🔎 Finding the product

| # | Node | What it does | Why it's needed |
| --- | --- | --- | --- |
| 4 | **Get Product Types** | Asks the ERP for the list of products and their sub-types. | The assistant may only offer products that really exist and are active. |
| 5 | **Product known?** | Checks whether the product was already chosen earlier in this chat. If yes, it skips straight to the fields. | Saves time and an AI call on every later message. |
| 6 | **Extract Product (AI)** | Uses AI to read the message and work out which product it mentions, e.g. "zebra" means *Zebra / Dual Shade*. | People don't type exact product names; AI understands everyday wording. |
| 7 | **Gemini (Product)** | The AI brain that node 6 uses. | Node 6 needs a language model to do its reading. |
| 8 | **Check Product** | Checks the product exists and is active, and that the sub-type belongs to it. If something is wrong, it writes a question back. | Your rule: check the main category first, then the sub-category, and ask again if either is wrong. |
| 9 | **Product OK?** | If the product is valid, carries on; if not, sends the question to the salesperson. | A simple fork in the road. |

### 📝 Collecting the details

| # | Node | What it does | Why it's needed |
| --- | --- | --- | --- |
| 10 | **Get Field Definitions** | Asks the ERP which details this product needs (size, fabric, colour, control and so on) and which options are allowed. | Each product has different fields and rules; reading them live means new fabrics or rules work without changing the workflow. |
| 11 | **Extract Fields (AI)** | Uses AI to pull the details out of the message, e.g. "48 3/8 by 60, inside mount". | Lets salespeople type naturally instead of filling a form. |
| 12 | **Gemini (Fields)** | The AI brain that node 11 uses. | Node 11 needs a language model to do its reading. |
| 13 | **Validate Attributes** | The rule checker (see below). | Guarantees every value is correct before any price is requested. |
| 14 | **Ready to price?** | If the salesperson has confirmed everything, goes to pricing; otherwise sends the question or summary. | Pricing only happens after a "yes". |

**What node 13 (Validate Attributes) checks:**

- ✅ every value against the ERP's rules (required fields, allowed and active options, whole numbers, fractions)
- ✅ fills in defaults (e.g. quantity 1, "No Wrap")
- ✅ selects an option automatically when there is only one choice
- ✅ sets the **chain length from the height**:

  | Height (inches) | Chain length |
  | --- | --- |
  | up to 40 | 20 |
  | over 40, up to 60 | 30 |
  | over 60, up to 80 | 40 |
  | over 80, up to 100 | 50 |
  | over 100 | 60 |

- ✅ accepts **inches only** (cm, mm or feet are never converted; it asks again)
- ✅ decides what happens next: **ask** for missing details, **confirm** with a summary, or **price**

### 💲 Getting the price

| # | Node | What it does | Why it's needed |
| --- | --- | --- | --- |
| 15 | **Get Price** | Sends the confirmed details to the ERP's **simulate** API and gets the real unit price and line total, in US dollars. | The ERP is the only place prices are calculated, so prices always match the quote screen. |

### 🛟 Handling problems

| # | Node | What it does | Why it's needed |
| --- | --- | --- | --- |
| 16 | **Handle Error** | The safety net. If anything fails (the API is down, the token has expired, the AI fails), it writes a friendly message and adds an alert. It also keeps the salesperson's answers. | Nothing crashes, nothing is lost, and someone is told when a person needs to act. |

### 📤 Replying

| # | Node | What it does | Why it's needed |
| --- | --- | --- | --- |
| 17 | **Prepare Reply** | Packs the answer: the reply text, stage, price, alert and reference number. | Every path ends here, so the chat site always receives the same shape of answer. |
| 18 | **Save State** | Writes the updated answers back to the database, ready for the next message. | So the next message carries on where this one stopped. |
| 19 | **Send Response** | Sends the answer back to the chat site. | Closes the loop for the salesperson. |

---

## 4. One message, step by step

```mermaid
sequenceDiagram
    autonumber
    actor S as Salesperson
    participant C as Chat site
    participant N as n8n
    participant DB as State DB
    participant AI as Gemini
    participant API as ERP API

    S->>C: "Zebra, bedroom, 4 1/8 by 6 1/4, inside mount"
    C->>C: Refresh token if it expires within 60 s
    C->>N: POST /webhook/quote-assistant (token + sessionId + message)
    N->>DB: Load State (earlier answers)
    N->>API: Get Product Types
    N->>AI: Extract Product
    N->>API: Get Field Definitions
    N->>AI: Extract Fields
    N->>N: Validate Attributes (rules, chain length, inches)
    alt details missing
        N-->>C: Question listing the missing fields
    else complete, waiting for "yes"
        N-->>C: Summary to confirm
    else confirmed ("yes")
        N->>API: Get Price (simulate)
        N-->>C: Unit price + line total in $
    end
    N->>DB: Save State
    C-->>S: Shows reply, price card and any alert
```

---

## 5. The conversation stages

```mermaid
stateDiagram-v2
    [*] --> collecting: first message
    collecting --> collecting: details missing → ask again
    collecting --> awaiting_confirmation: all details valid → show summary
    awaiting_confirmation --> collecting: salesperson changes something
    awaiting_confirmation --> priced: salesperson says "yes"
    priced --> collecting: "make it qty 3" (re-price)
    priced --> [*]: "new quote"
```

| Stage | Shown in the chat as | Meaning |
| --- | --- | --- |
| `collecting` | Collecting details | Still asking for details |
| `awaiting_confirmation` | Waiting for your confirmation | All details valid, summary shown |
| `priced` | Priced | Price returned from the ERP |

---

## 6. What happens when something fails

```mermaid
flowchart LR
    F["❌ A node fails"] --> H["16. Handle Error"]
    H --> M["Friendly message<br/>to the salesperson"]
    H --> A["Alert with severity,<br/>team and details"]
    H --> K["Earlier answers kept"]
    M --> R["17 → 18 → 19<br/>normal reply path"]
    A --> R
    K --> R
```

The API helper inside nodes 4, 10 and 15 **retries temporary problems automatically** (up to 3 tries, waiting 1 s then 2 s) before giving up.

| Error class | Typical cause | Alert | Who should act |
| --- | --- | --- | --- |
| `SESSION_EXPIRED` | Sign-in token expired | none (chat refreshes and resends) | — |
| `NETWORK_OR_TIMEOUT` | ERP API unreachable | CRITICAL | Developers |
| `TEMPORARY` | API busy (429/502/503/504) | CRITICAL | Developers |
| `SERVER_ERROR` | API error 500 | WARNING | Developers |
| `BAD_REQUEST` | API rejected the details | WARNING | Developers |
| `FORBIDDEN` | User not allowed | WARNING | Developers |
| `CATALOGUE_NOT_FOUND` | Product setup missing | WARNING | Catalogue team |
| `NO_FIELD_DEFINITIONS` | Product has no options set up | WARNING | Catalogue team |
| `PRICING_NOT_FOUND` | No active price rule | WARNING | Pricing team |
| `BAD_RESPONSE` | Price missing in the API answer | CRITICAL | Developers |
| `PROCESSING_ERROR` | AI or other problem (e.g. Gemini busy) | WARNING | Developers |

---

## 7. The answer the chat site receives

Every message gets exactly one JSON answer:

```json
{
  "reply": "Price for 1 × Dual Shade:\n• Unit price: $48.00\n• Line total: $48.00 ...",
  "stage": "priced",
  "price": { "unitPrice": 48, "lineTotal": 48, "currency": "USD" },
  "alert": null,
  "errorClass": null,
  "correlationId": "c0a8...-1763457000000"
}
```

| Field | Meaning |
| --- | --- |
| `reply` | Text shown to the salesperson |
| `stage` | `collecting`, `awaiting_confirmation` or `priced` |
| `price` | Filled only when priced (US dollars) |
| `alert` | Filled only when a person needs to act |
| `errorClass` | Used by the chat site, e.g. to refresh the token on `SESSION_EXPIRED` |
| `correlationId` | Reference number to find this run in n8n → Executions |

---

## 8. Quick checks when something seems slow or wrong

| Check | Where |
| --- | --- |
| Total time of a message | n8n → **Executions** (time next to each run) |
| Which node is slow | Click a run; each node shows its own time |
| Find a specific message | Use the `ref` number under the reply in the chat |
| Normal timings | ERP calls < 1 s each, Gemini 1–5 s each, Code nodes milliseconds |
