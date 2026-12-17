# Hosting it yourself

The local server is all most people need. Host it only if you want to use it from an assistant
that cannot start a program on your computer, such as Claude in the browser or on a phone.

Hosted mode serves the same tools over HTTPS. Think before you turn it on: the server holds
sign-ins that can send mail from your accounts, on a public address.

## How it is protected

- Nothing is served without a token. A token is only issued to someone who types your
  **access key** on the server's approval page. Use a long random key and keep it in a
  password manager.
- Ten wrong keys from one address lock that address out for 15 minutes.
- Tokens last an hour and renew for up to 60 days. **Changing the access key ends every
  session at once**: that is how you cut everything off.
- The server stores nothing. Settings and sign-ins are read-only, from one secret.
- Accounts are still connected on your own computer; the hosted server cannot add one.

Give hosted accounts the least they need: `"mail": "draft"` instead of `send` means a stolen
session can only leave drafts.

## Deploy to Google Cloud Run

You need the `gcloud` command, a Google Cloud project with billing on, and your accounts
already connected locally (`many-gmail status`). Cloud Run scales to zero, so a personal server
normally stays inside the free allowance.

```sh
PROJECT=your-project-id
REGION=europe-west1
NUMBER=$(gcloud projects describe $PROJECT --format='value(projectNumber)')
URL=https://many-gmail-$NUMBER.$REGION.run.app

gcloud services enable run.googleapis.com cloudbuild.googleapis.com secretmanager.googleapis.com --project $PROJECT

# A service account that can do nothing except read the two secrets.
gcloud iam service-accounts create many-gmail --project $PROJECT
SA=many-gmail@$PROJECT.iam.gserviceaccount.com

# The access key: generated here, shown once. Save it in your password manager.
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))" | tee /dev/stderr \
  | tr -d '\n' | gcloud secrets create many-gmail-access-key --data-file=- --project $PROJECT

# Your settings and sign-ins, straight into a secret (never onto the screen).
many-gmail bundle | gcloud secrets create many-gmail-bundle --data-file=- --project $PROJECT

for S in many-gmail-access-key many-gmail-bundle; do
  gcloud secrets add-iam-policy-binding $S --project $PROJECT \
    --member serviceAccount:$SA --role roles/secretmanager.secretAccessor
done

gcloud run deploy many-gmail --source . --project $PROJECT --region $REGION \
  --service-account $SA --allow-unauthenticated --max-instances 1 --memory 256Mi \
  --set-secrets MANY_GMAIL_BUNDLE=many-gmail-bundle:latest,MANY_GMAIL_ACCESS_KEY=many-gmail-access-key:latest \
  --set-env-vars MANY_GMAIL_URL=$URL,TZ=Europe/London
```

Set `TZ` to your own time zone: working hours and day boundaries follow it.
`--allow-unauthenticated` only lets requests reach the server; the server itself refuses
everything without a token.

Check it: `curl $URL/health` prints `ok`, and `curl -X POST $URL/mcp` answers 401.

## Add it to your assistant

In Claude: Settings > Connectors > Add custom connector, and give it `https://…run.app/mcp`.
You are sent to the approval page; enter the access key once.

## Keeping it current

- After connecting an account again or editing `config.json`:

  ```sh
  many-gmail bundle | gcloud secrets versions add many-gmail-bundle --data-file=- --project $PROJECT
  gcloud run services update many-gmail --region $REGION --project $PROJECT --update-secrets MANY_GMAIL_BUNDLE=many-gmail-bundle:latest
  ```

- To end every session, add a new version of `many-gmail-access-key` the same way.
- To take it down: `gcloud run services delete many-gmail`, then delete the two secrets.

## Environment variables

| Variable | Meaning |
| --- | --- |
| `MANY_GMAIL_URL` | The server's public address, without a path. Required. Several addresses, separated by spaces, are all served, so you can add your own domain without cutting off assistants connected at the old address |
| `MANY_GMAIL_ACCESS_KEY` | The owner's key, at least 24 characters. Required |
| `MANY_GMAIL_BUNDLE` | Output of `many-gmail bundle` |
| `TZ` | Time zone for working hours and dates, e.g. `Europe/Lisbon` |
| `PORT` | Port to listen on. Default 8080 |
