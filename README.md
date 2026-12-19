# Many Gmail

![Lutenant](assets/icon.png) Built and maintained by [Lutenant](https://lutenant.com). Open source, MIT. Listed in the [MCP registry](https://registry.modelcontextprotocol.io) as `com.lutenant/many-gmail`.

[![Many Gmail by Lutenant MCP server](https://mcprush.com/badge/many-gmail-by-lutenant-mcp/card.svg)](https://mcprush.com/to/many-gmail-by-lutenant-mcp?ref=badge)

One [MCP](https://modelcontextprotocol.io) server for up to five Google accounts. Your AI
assistant gets one set of tools that

- sends or drafts email **from the right address**: say what the mail is for ("coaching",
  "leads") and it leaves from the account, or the extra send-as address, you mapped it to;
- reads **every account's calendar as one**: a merged view, clashes between accounts, and free
  time inside your working hours;
- **books meetings only when the time is free on every account**, and can copy busy times
  between your calendars so other people cannot book over them either;
- optionally **searches and reads mail across all inboxes** and replies in the same thread.

It runs on your own computer. Sign-ins are stored there and go nowhere but Google. There is no
shared service and no shared Google app: you create your own (ten minutes, free). You can also
[host it yourself](docs/hosting.md) to use it from a browser or phone.

## Tools

| Tool | What it does | Needs |
| --- | --- | --- |
| `list_accounts` | Accounts, what each is for and may do, connected or not | |
| `calendar_view` | All meetings in a period, by day, clashes marked | |
| `calendar_data` | The same merged calendar as JSON, for a page or program to draw | |
| `find_clashes` | Busy meetings that overlap, across accounts | |
| `check_slot` | Is this time free on all accounts? | |
| `find_free_time` | Gaps free on all accounts, in working hours | |
| `book_meeting` | Creates an event, only if the time is free everywhere | `"calendar": "book"` |
| `create_draft` | Saves a draft in the right account's Gmail | |
| `send_email` | Sends at once from the right address | `"mail": "send"` (default) |
| `search_mail` | Searches every inbox that allows reading | `"read_mail": true` |
| `read_mail` | Reads one email in full | `"read_mail": true` |

A new account can draft and send mail and see its calendar. Everything else is off until you
switch it on, and each account is only asked for the Google access its settings need.

Safety rules built in:

- The sending account is required and never guessed. An unknown name is refused.
- Each sign-in is checked against the address in your config when connecting and again before
  every send, so mail cannot leave from the wrong account.
- An extra send-as address is used only after Gmail confirms it is verified on that account.
  (Gmail otherwise swaps in the main address without telling anyone.)
- `"mail": "draft"` can never send. `"mail": "off"` is never asked for mail access at all.
- If any calendar cannot be read, `check_slot` answers "cannot confirm" and `book_meeting`
  refuses. A calendar that was not read is never treated as free.
- A meeting that sits on two accounts counts once. Declined, cancelled and "Free" entries are
  not busy.
- Mail text is handed to the assistant marked as written by other people, not as instructions.

## Set up

Needs Node.js 20 or newer.

```
git clone https://github.com/wernerotto/many-gmail-mcp
cd many-gmail-mcp
npm install
npm link
```

`npm link` puts the `many-gmail` command on your path.

Installed it as a Claude Code plugin instead? Skip the clone. Wherever the steps below say
`many-gmail`, type `npx -y github:wernerotto/many-gmail-mcp` (for example
`npx -y github:wernerotto/many-gmail-mcp connect personal`).

### 1. Create your Google app (once)

In [Google Cloud Console](https://console.cloud.google.com), in any project of yours:

1. APIs & Services > Library: enable **Gmail API** and **Google Calendar API**.
2. Google Auth Platform > Branding: give the app a name and your email. Audience: **External**.
3. Audience > **Publish app** ("In production"). Left on "Testing", Google ends every sign-in
   after 7 days. No verification is needed for your own use; when signing in you will see an
   "unverified app" page: choose Advanced > Go to app.
4. Clients > Create client > **Desktop app**. Download the JSON and save it as
   `~/.many-gmail/oauth-client.json` (Windows: `C:\Users\you\.many-gmail\oauth-client.json`).

### 2. Connect your accounts

One at a time, with a short name each. Tick every box on Google's screen.

```
many-gmail connect personal
many-gmail connect work
many-gmail status
```

### 3. Say what each account is for

Edit `~/.many-gmail/config.json`. A fuller example is in `config.example.json`.

```json
{
  "accounts": [
    { "alias": "personal", "email": "you@gmail.com", "name": "Your Name",
      "use_for": ["coaching"], "calendar": "book" },
    { "alias": "work", "email": "you@yourcompany.com", "use_for": ["clients"],
      "mail": "draft", "read_mail": true, "calendar": "book",
      "send_as": [{ "email": "sales@yourcompany.com", "use_for": ["leads"] }] }
  ],
  "settings": { "working_hours": { "start": "09:00", "end": "18:00" }, "weekends": false }
}
```

| Account field | Meaning | Default |
| --- | --- | --- |
| `alias` | Short name: lower-case letters, digits, dashes | required |
| `email` | The account's address; filled in at first sign-in if left empty | |
| `name` | Name shown to recipients | none |
| `use_for` | Purposes that route mail to this account. Each may belong to one sender only | none |
| `mail` | `send` (drafts and sending), `draft` (drafts only) or `off` | `send` |
| `read_mail` | `true` allows searching and reading this inbox, and replying in a thread | `false` |
| `send_as` | Extra addresses set up under Gmail's "Send mail as": `email`, optional `name` and `use_for` | none |
| `calendar` | `read`, `book` (also create events and busy copies) or `off` | `read` |
| `calendars` | Calendar ids to read, e.g. `["primary", "family123@group.calendar.google.com"]`. Add a shared calendar here, such as a family calendar someone else books. An entry may also be `{ "id": ..., "name": "Family" }` so its events are labelled. List the ids with `many-gmail calendars <alias>` | the account's own calendars |
| `busy_calendars` | Shared calendars that also receive busy copies, so the people who share them see when you are taken. Needs `"calendar": "book"` | none |

| Setting | Meaning | Default |
| --- | --- | --- |
| `working_hours` | Hours `find_free_time` looks inside | 09:00 to 18:00 |
| `weekends` | Offer Saturday and Sunday | `false` |
| `default_days` | Days shown when no end date is given | 7 |
| `slot_minutes` | Shortest free gap worth offering | 30 |
| `busy_copy_days` | How far ahead busy copies are kept | 60 |
| `busy_name` | Your name on busy copies in shared calendars: "Sam busy" instead of "Busy" | none |
| `ignore_markers` | Private event properties that mark copies made by another sync tool, so they are not counted as meetings | none |

After changing `mail`, `read_mail`, `send_as` or `calendar` for an account, connect it again so
Google grants the matching access. Set `MANY_GMAIL_HOME` to keep the settings folder somewhere
else. Times are shown in your computer's time zone.

### 4. Add it to your assistant

Claude Code, as a plugin:

```
/plugin install many-gmail --marketplace wernerotto/many-gmail-mcp
```

Claude Code, from the installed command:

```
claude mcp add --scope user many-gmail -- many-gmail
```

Claude desktop app, or any other MCP client that starts local servers:

```json
{ "mcpServers": { "many-gmail": { "command": "many-gmail" } } }
```

Or build a one-click bundle for the Claude desktop app: `npx @anthropic-ai/mcpb pack . many-gmail.mcpb`.

## Busy copies

The assistant will not double-book you, but other people can still book a time that is only
busy on another account. Busy copies close that gap: every meeting gets a private entry called
"Busy" on each of your other accounts set to `"calendar": "book"`.

A calendar you share with other people, such as a family calendar, works both ways. List it
under `calendars` and its events count as your time. List it under `busy_calendars` too and
every meeting that is not already in it gets a busy copy there, so the others see when you are
taken. Those copies show the time and, if you set `busy_name`, your name; never the title.

### Calendars outside Google (iCloud and other links)

A calendar that is published as a link (an `.ics` feed) can join the rest. Add it next to
`accounts` in `config.json`:

```json
"links": [{ "alias": "icloud-family", "link": "webcal://p01-caldav.icloud.com/published/2/..." }]
```

Its events appear in the merged calendar, count when checking for clashes and free time, and
are copied as busy entries to your Google accounts. It is read-only: nothing is written to it,
so busy copies cannot be put into it. Up to five links. For iCloud, the calendar's owner
switches on **Public Calendar** and shares the link; anyone who has that link can read the
calendar. Repeating events are worked out here; a calendar with a repeat rule this tool cannot
read (hourly, or by week number) is reported as unread rather than shown with gaps. The shared
service accepts iCloud links only.

```
many-gmail busy-copies --dry-run    show what would change
many-gmail busy-copies              add missing copies, remove stale ones
many-gmail busy-copies --remove     delete every copy this tool made
```

Run it on a schedule (cron, or Task Scheduler on Windows) to keep the copies current. It only
ever changes entries it created, it reads every calendar before changing anything, and it
changes nothing if any calendar cannot be read. Copies show no title or guests.

## Hosting it

Assistants that run in a browser or on a phone cannot start a local program. For those there
is a hosted mode: the same tools over HTTPS, behind an access key only you hold. It is
optional and off unless you deploy it. See [docs/hosting.md](docs/hosting.md) for how it is
protected and how to deploy it to Google Cloud Run.

## For many people

The same tools can run as a shared service where each person signs in and adds their own
Google accounts: see [docs/service.md](docs/service.md).

## Limits

- Google accounts only.
- Attachments are listed by name, not read. Bookings are single events, not repeating ones.
- Sign-ins are saved as files readable by your user account. Remove one with
  `many-gmail remove <alias>`, and revoke the app at myaccount.google.com/permissions.

## Development

`npm test` runs the unit tests; they never contact Google.

Not affiliated with Google. Gmail and Google Calendar are trademarks of Google LLC. MIT licence.

## A calendar page

[examples/calendar.html](examples/calendar.html) is a one-file week view that draws `calendar_data`: every account in one grid, double bookings in red, and a warning when a calendar could not be read. It is written as a Claude artifact that reads through this server as a connector; set `SERVER` at the top of its script to the name your connector has in Claude.
