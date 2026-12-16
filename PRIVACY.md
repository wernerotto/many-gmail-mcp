# Privacy

many-gmail-mcp is software you run yourself. Its author runs no service for it and receives
nothing from it.

## What it accesses

Only the Google accounts you connect, and only what each account's settings allow:

- Gmail: creating drafts and sending mail. Searching and reading mail only if you set
  `"read_mail": true`. Checking your "Send mail as" addresses only if you list any.
- Google Calendar: reading events. Creating events and "Busy" copies only if you set
  `"calendar": "book"`.
- The account's email address, to confirm the right account signed in.

## Where data goes

- Requests go from the computer or server where you run it straight to Google's APIs.
- What a tool returns (for example a list of meetings, or the text of an email you asked it to
  read) is handed to the AI assistant you connected, and is then subject to that assistant's
  own privacy terms.
- Nothing is sent to the author or to any other party. There is no analytics or tracking.

## What is stored

- On your computer, in the settings folder (`~/.many-gmail`): your settings, the Google OAuth
  client you created, and one long-lived sign-in per account.
- In hosted mode, the same things in one secret that you create in your own cloud project.
- No mail or calendar content is stored.

## Removing access

Run `many-gmail remove <alias>`, delete the settings folder, and remove the app under
"Third-party apps and services" at https://myaccount.google.com/permissions.

## Google API Services User Data Policy

Use of information received from Google APIs adheres to the
[Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy),
including the Limited Use requirements.

Questions: open an issue at https://github.com/wernerotto/many-gmail-mcp/issues.
