# POC finder

Search people at a company through Apollo, reveal emails and phones after a cost confirmation, and download the results as Excel.

- `public/` is the page.
- `netlify/functions/` is the server side. It holds the Apollo key and checks the password.
- Revealed contacts are stored in Netlify Blobs, not in this repository.

## Before you start

You need an Apollo API key. In Apollo, open Settings, then Integrations, then API keys. Create a master key, or a key allowed to use:

- `mixed_people/api_search`
- `people/bulk_match`
- `webhook_result/show`
- `users/api_profile`

## Deploy

1. Create a **private** GitHub repository and upload everything in this folder. Keep the folder structure. Do not upload `node_modules` or any `.env` file.
2. In Netlify, choose Add new project, then Import an existing project, then GitHub, and pick the repository. The build settings come from `netlify.toml`.
3. In Project configuration, open Environment variables and add:
   - `APOLLO_API_KEY`: your Apollo key
   - `APP_PASSWORD`: a password of at least 12 characters for opening the site
   - `ALLOWED_IP`: the allowed public IP address (see below)
4. Open Deploys and trigger a new deploy, so the variables take effect.
5. Open the site, sign in, and reveal **one** email first to confirm it works.

Do not use Netlify's drag and drop upload. It skips the install step that the functions need.

## Restrict access by IP address

Netlify routes all paths through `netlify/edge-functions/ip-allowlist.js` before
the password check. Set `ALLOWED_IP` to your public IP in Netlify. Missing
or incorrect values block access. Update the variable and redeploy whenever
your public IP changes. Keep actual addresses out of this repository.

## Costs

Searching is free. A reveal costs 1 credit per person matched, plus 8 for each mobile number found, at Apollo's published API prices. Your plan may differ.
The number shown on the page is `PHONE` in the first lines of `public/app.js`.

## Changing things

- Role buttons: `ROLES` in `public/app.js`
- Default company: the `dom` field in `public/index.html`
- Changing `APP_PASSWORD` or the Apollo key signs everyone out.

Anyone with the password can spend credits and see every revealed contact.
