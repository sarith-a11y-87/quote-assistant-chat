# Quote Assistant – test chat site

A small React + Vite chat site for testing the n8n quote workflow with real ERP sign-in.

- **Sign-in:** the deployed dev backend (`https://apid.erp.dev.intteq.com`), the same three
  calls as the ERP: `POST /api/auth/login`, `POST /api/auth/refresh`, `DELETE /api/auth/logout`.
- **Chat:** every message (typed or voice) goes only to n8n (`/webhook/quote-assistant`) with the user's token.
- The browser only talks to `http://localhost:5173`; the Vite dev proxy forwards
  `/api/auth` to the dev backend and only `/n8n/webhook/*` and `/n8n/webhook-test/*` to your local n8n
  (the n8n editor and its REST API are not reachable through the site).

## Run it (Windows: Command Prompt or PowerShell, in this folder)

```
npm install
npm run dev
```

Open http://localhost:5173 and sign in with your ERP username and password.

Requirements: Node.js 20 or later, and n8n running on http://localhost:5678 with the
`Quote Assistant (curl)` workflow **Active** (production URL `/webhook/quote-assistant`).
For voice notes, import and activate `n8n/quote-assistant-workflow-voice.json` instead of the text-only one
(only one workflow can own the `/webhook/quote-assistant` path).

## Settings (`.env.development`)

| Setting | Default | Meaning |
| --- | --- | --- |
| `VITE_API_PROXY_TARGET` | `https://apid.erp.dev.intteq.com` | Dev backend, used only for `/api/auth` |
| `VITE_APP_VERTICAL` | `blinds` | Sent with login and refresh, as in the ERP |
| `VITE_N8N_PROXY_TARGET` | `http://localhost:5678` | Your n8n |
| `VITE_N8N_WEBHOOK_PATH` | `/webhook/quote-assistant` | Use `/webhook-test/quote-assistant` while editing in n8n |

Restart `npm run dev` after changing these.

## What the screen shows

- Assistant replies, with a price card when n8n returns `price`
- A status label: Collecting details / Waiting for your confirmation / Priced
- **Alerts (testing)** panel on the right: every `alert` n8n returns, plus chat-site errors
- `ref …` under each reply = the `correlationId` to look up the run in n8n → Executions

## Voice notes

1. Click the 🎤 button next to **Send** and allow the microphone when the browser asks.
2. Speak the requirement (up to 60 seconds; it stops by itself at 60 s).
3. Click **Stop & send** (or **Cancel** to throw it away).

What happens: the recording is converted in the browser to a 16 kHz mono WAV (about 2 MB for 60 s,
5 MB maximum) and sent as `multipart/form-data` with the fields `sessionId` and `audio` and the
`Authorization: Bearer …` header. n8n transcribes it and answers like a typed message; your bubble then
shows a WhatsApp-style player so you can listen again, with what n8n heard written underneath.

**Listening again:** every voice note you send stays playable in the chat (▶ / ⏸, tap the bar to jump,
← / → keys skip 2 s). Only one note plays at a time, and it plays the exact WAV that was sent to n8n.
Recordings are kept **only in this browser tab's memory**: they go nowhere except to n8n for
transcription, and nothing is saved in a database. They are cleared on **New quote**, **Sign out**,
or when the tab is closed or reloaded.
The recordings stay in this tab's memory only and are cleared on **New quote**, Sign out or reload.

- The 🎤 button only appears in browsers that can record (current Chrome, Edge, Firefox, Safari).
- The microphone works on `http://localhost` and on https sites only.
- The microphone is switched off as soon as recording stops, is cancelled, or you sign out.
- Notes shorter than 1 second are rejected with a message.

## Tap to answer

When the assistant asks for details, it also shows them as buttons and boxes in its message:

- **Choices** (cassette type, colour, control…): tap one; colours show a colour dot. Tap again to unselect.
- **Measurements**: a number box with a ⅛-inch fraction list.
- **Yes / No** questions: two buttons. **Other text**: a small box.
- **Send answers** turns on once every *required* question is answered; **Clear** starts the card again.
- **Product and type**, **"get the price?"** and **"cancel this quote?"** questions show one-tap buttons.

Tapped answers are sent as exact values, so n8n skips the AI step for them (faster, no spelling
mistakes). Typing or a voice note still works at any time; the card then closes. An answered
card stays in the chat with the chosen answers and an **Answered** badge.

### Change something

On the "Please check this quote" summary, **Change something** opens every detail of the quote,
pre-filled and grouped into sections (Size & mount, Fabric, Cassette, Control & finish, Other details).

- Open a section, change what you need. A changed value shows *● changed · was …*, and its section
  shows **N changed**.
- Choices that depend on another one update by themselves: change the fabric and its colour list
  changes; when only one colour or tier fits, it's set for you (shown as *set by …*).
- Chain length can't be edited: it's set from the height (*updates when saved*).
- **Save changes** sends only what changed; the assistant checks it and shows the updated summary
  before pricing. **Discard changes** closes the editor without changing anything.

## Cancel, new quote and undo

You can stop a quote at any point, even while the assistant is still answering.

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

## Security notes

- The access token is kept in memory only (never localStorage); a reload restores it through
  the backend's refresh cookie, like the ERP.
- Only the chat session ID is kept in `sessionStorage`.
- Every sign-in/refresh/logout call gives up after 20 seconds; chat calls after 45 seconds.
- The dev server listens on `localhost` only and sends basic protection headers
  (no framing, `nosniff`, `no-referrer`, and the microphone allowed for this site only).
- Recordings are never stored by the site; they exist only in memory until sent.
