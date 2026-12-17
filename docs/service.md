# Running it as a shared service

`many-gmail serve-service` runs the same tools for many people at once. Each person signs in
with Google, adds up to five Google accounts on an accounts page, chooses what each may do,
and connects their assistant. Lutenant runs one as **One Calendar by Lutenant**.

This is different from [hosting it for yourself](hosting.md), where the server holds one
owner's sign-ins behind an access key.

## How it works

- **Who you are:** signing in asks Google only for your identity (`openid email`). Your record
  id is a hash of your Google id.
- **Your accounts:** each account is added separately, and Google is asked for exactly the
  access chosen for it. A grant that comes back smaller than asked is refused and withdrawn.
- **Your assistant:** it connects with OAuth and gets a token tied to you. Every request runs
  with your record only, in your time zone (taken from your first calendar, changeable).
- **Storage:** one record per person, encrypted as a whole (AES-256-GCM) before it is stored.
  No mail or calendar content is stored. Removing an account or deleting the record also
  withdraws the sign-in at Google.
- **Ending access:** "Disconnect every assistant" makes every token issued so far worthless.

## What it needs

| Variable | Meaning |
| --- | --- |
| `ONE_CALENDAR_URL` | The public address, without a path |
| `ONE_CALENDAR_SECRET` | At least 32 random characters. Signs tokens and encrypts records; changing it ends every session and makes stored records unreadable |
| `ONE_CALENDAR_TASK_KEY` | Optional, at least 32 random characters. With it, people can switch on automatic busy blocks: have a scheduler `POST /tasks/busy` with the header `x-task-key` (and any body, e.g. `{}`) about every half hour |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | A Google OAuth **Web application** client whose redirect address is `<ONE_CALENDAR_URL>/google/callback` |
| `ONE_CALENDAR_PROJECT` | The Google Cloud project whose Firestore database holds the records |
| `ONE_CALENDAR_STORE=memory` | Instead of a database: keep records in memory, for trying it out |

On Google Cloud Run the service signs in to Firestore as its own service account, which needs
the `roles/datastore.user` role.

## Before other people use it

Google limits an unverified app to 100 people and shows them a warning. To lift that, the
Google project needs verification, and because Gmail access is a restricted scope, a yearly
security assessment by a Google-approved assessor. The service serves the pages verification
asks for: a home page at `/`, a privacy policy at `/privacy` and terms at `/terms`. Edit them
in `src/service-pages.mjs` to name whoever runs the service.
