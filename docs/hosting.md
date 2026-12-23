# Host your own copy

You can publish the editor from your own copy of this repository. It is a static site. Notes never pass through it.

## Publish on GitHub Pages

1. In [Pages settings](https://github.com/marbinner/markdown/settings/pages), select **GitHub Actions** as the publishing source.
2. Push the included workflow and source to `main`. For this checkout, use `git push -u origin main` with an authenticated Git account.
3. Check [Publish Markdown editor](https://github.com/marbinner/markdown/actions/workflows/pages.yml). After a successful deployment the default URL is [marbinner.github.io/markdown/](https://marbinner.github.io/markdown/). The workflow uses the site's Pages base path and publishes only `dist/`. You can also run the workflow manually.

Use a dedicated hostname for the notebook if you host any untrusted scripts on other Pages sites under the same hostname. [Browser storage is shared across paths on one origin](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Same-origin_policy#cross-origin_data_storage_access). Use a trusted device or a private browser window. Anyone with access to your unlocked profile can open cached notes.

## Enable GitHub sign-in

The site owner sets this up once. The editor uses [GitHub App OAuth with PKCE](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app). The included Cloudflare Worker holds the app’s client secret and exchanges authorization codes and refresh tokens. The browser lists repositories and syncs notes directly with GitHub.

1. [Register a private GitHub App for this Pages site](https://github.com/settings/apps/new?name=marbinner-markdown-sync&url=https%3A%2F%2Fmarbinner.github.io%2Fmarkdown%2F&callback_urls%5B%5D=https%3A%2F%2Fmarbinner.github.io%2Fmarkdown%2F&contents=write&webhook_active=false&public=false&request_oauth_on_install=false). The link [prefills the registration](https://docs.github.com/en/apps/sharing-github-apps/registering-a-github-app-using-url-parameters). Confirm the **Callback URL** (also called **Redirect URI**) under user authorization is `https://marbinner.github.io/markdown/`, including the final slash. Enter it manually if the form left it empty. Keep user token expiration enabled. Leave webhooks and **Request user authorization during installation** off. Grant **Contents** read and write access and restrict installation to your account. Under **Install App**, choose **Only select repositories** and grant access to the private notebooks you want in the picker.

   Only your own account can install a private app. Other people who use your site need an access token instead. To let them sign in as well, open the app’s **Advanced** settings and choose **Make public**. If you also enter the address of the site as **Setup URL** and select **Redirect on update**, GitHub sends them back to the editor after they choose a repository.
2. Check the public **Client ID** and callback in [worker/public.ts](../worker/public.ts). Both the Worker and editor use this registration by default. Generate a client secret in GitHub and store it only in Cloudflare using the interactive prompt below or [Workers & Pages → Settings → Variables and Secrets](https://developers.cloudflare.com/workers/configuration/secrets/#via-the-dashboard) with type **Secret** and name `CLIENT_SECRET`. The public client ID is distinct from the app ID.
3. From this repo, deploy with [Wrangler](https://developers.cloudflare.com/workers/configuration/secrets/). Use a Node version supported by the current Wrangler CLI.

```sh
cd worker
npx wrangler login
npx wrangler deploy
npx wrangler secret put CLIENT_SECRET
```

4. This checkout uses `https://markdown-auth.marbinner.workers.dev` only at `https://marbinner.github.io/markdown/`. No Actions variables are required for this site. For another deployment, configure the matching callback URL, origin and client ID on the Worker and set the following public [Actions variables](https://github.com/marbinner/markdown/settings/variables/actions). Run the Pages workflow and reopen the app after closing all old tabs.

| Variable | Value |
| --- | --- |
| `VITE_AUTH_URL` | Worker origin, e.g. `https://markdown-auth.example.workers.dev`, without `/token` |
| `VITE_CLIENT_ID` | Optional override when using a different registration. Must match the Worker’s `CLIENT_ID`. |
| `VITE_APP_NAME` | The name of your app in its address, `github.com/apps/…`. Needed together with your own client ID. |

The build puts a content security policy into the page that lists the hosts it may reach. The Worker in `VITE_AUTH_URL` is among them, so build again after you change it.

The repository is selected at sign-in. Existing installations can remove the old `VITE_NOTES_REPO` variable and redeploy the Worker. The editor [renews the user token](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/refreshing-user-access-tokens) before expiry and retries once if GitHub rejects an access token early. If GitHub rejects the refresh token, sign in again.

For local OAuth development use a separate registration, match the callback and Worker `APP_URL` to the local URL, and put public variables in an ignored `.env.local` file. Vite exposes all `VITE_*` values to visitors.
