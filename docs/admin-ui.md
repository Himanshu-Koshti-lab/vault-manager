# Admin UI

What each screen of the admin UI does, and how to create credentials for a new service.

| Admin login | Applications |
|---|---|
| ![Admin login](screenshots/01-login.png) | ![Applications](screenshots/02-applications.png) |

## Screens

| Screen | What you can do |
|---|---|
| **Login** | Sign in with username and password. The session (a JWT) lasts 60 minutes. With the Spring profile `dev`, a **Sign in as admin** button signs in without a password |
| **Applications** | See the totals (applications, secrets, secrets per environment) and each application's secret count per environment. Create an application here or with **+** in the sidebar. With none yet, the page shows one card with **Create your first application** |
| **Application** | Pick the environment (**dev**, **qa**, **prod**) in the header, then a tab. **Secrets:** add, update with a new value (the version goes up), delete. Values always show as `••••••`. **Credentials:** generate, disable or enable, revoke. **Connect:** what a service needs (vault URL, application, environment, credentials) and a `curl` example. **Danger zone** at the bottom: delete the application. The URL keeps the environment and tab (`?env=prod&tab=credentials`) |
| **Audit log** | Every sign-in, change and client read, grouped by day. Search; filter by actor, environment and action; show 10, 25, 50 or 100 rows per page. The URL keeps the page and filters |
| **Account** | Change the admin password |

## Values are write-only

No endpoint ever returns a stored value to the UI. When you update a secret, the form starts empty and the old
value is never loaded. **Show typed** shows only what you are typing, so you can check for typos.

| Secrets for one environment | Updating a secret |
|---|---|
| ![Secrets](screenshots/03-secrets-dev.png) | ![Update secret](screenshots/04-update-secret.png) |

## Credentials for a new service

1. Create the application, for example `payment-service`.
2. Pick the environment in the header, for example **prod**, and add the secrets on the **Secrets** tab.
3. On the **Credentials** tab, click **Generate credential**.
4. **Copy the client secret now.** It is stored as a BCrypt hash and can't be shown again. If you lose it, revoke
   the credential and generate a new one.
5. Give the service three values: the **vault URL**, the **client ID** and the **client secret**. The **Connect**
   tab lists them, with a `curl` example to try.

The whole handover process, from request to go-live, is in [onboarding.md](onboarding.md).

| New credential (secret shown once) | Audit log |
|---|---|
| ![Credential created](screenshots/05-credential-created.png) | ![Audit log](screenshots/06-audit-log.png) |

The credential in the screenshot was revoked straight after it was taken.

| Connect tab | Empty vault |
|---|---|
| ![Connect tab](screenshots/12-connect.png) | ![Overview with no applications](screenshots/10-empty-overview.png) |

## Before anything is deleted

Deleting a secret, revoking a credential and deleting an application each open a dialog that says what will happen;
the action runs only when you confirm. Deleting an application also asks you to type its name. The result shows in a
toast at the bottom for 5 seconds. Every one of these is written to the audit log.

| Revoke a credential | Delete an application |
|---|---|
| ![Revoke confirmation](screenshots/11-confirm-revoke.png) | ![Delete confirmation with the name typed](screenshots/13-confirm-delete-app.png) |

## Look and feel

The UI uses the same console design as Red Skull and PGaas, with its own accent:
- A sidebar in PGaas's order: the applications with their secret count per environment (`+` creates one), then
  Admin (Audit log). The brand and the Applications header go back to the overview. `«` or
  <kbd>Ctrl</kbd>+<kbd>B</kbd> folds it into a narrow rail of icons; the choice is remembered in the browser.
- A top bar with where you are (`← Applications / payment-service`) and, at the right, your avatar: the profile
  menu with the signed-in admin, the **Dark / Light** switch, **Account** and **Sign out** (Escape or a click
  elsewhere closes it). The status bar shows the backend's health
  (`/actuator/health`, every 30 s) and the minutes left in your session, in amber from 5 minutes.
- An application page has the environment switch in its header and three tabs: **Secrets**, **Credentials** and
  **Connect** (what a service needs, and a `curl` example). Deleting the application is in the danger zone at the
  bottom.
- Destructive actions (delete secret, revoke credential, delete application) ask in a dialog first; deleting an
  application asks you to type its name. What happened shows in a toast for 5 seconds.
- Charcoal surfaces and one accent, an ocean-blue scale from `#0077b6` to `#caf0f8` (`--accent` in `frontend/src/styles.css`).
  The status colours are the shared ones: green ok, amber warning, rose error.
- Dark and light themes: the switch is in the profile menu (your avatar, top right) and on the
  sign-in page. The first visit follows the system
  setting.

Environments are colour-coded: dev sky, qa violet, prod rose. The font (JetBrains Mono) is bundled, so the UI loads
nothing from third-party servers.

| Light theme | Sidebar folded (Ctrl+B) |
|---|---|
| ![Applications in the light theme](screenshots/08-applications-light.png) | ![Prod secrets, light theme, sidebar folded](screenshots/09-secrets-prod-light-collapsed.png) |

![Profile menu: admin, theme, Account, Sign out](screenshots/14-profile-menu.png)

*See also:* [onboarding.md](onboarding.md) · [api.md](api.md#admin)
