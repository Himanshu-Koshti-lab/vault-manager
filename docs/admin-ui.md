# Admin UI

What each screen of the admin UI does, and how to create credentials for a new service.

| Admin login | Applications |
|---|---|
| ![Admin login](screenshots/01-login.png) | ![Applications as cards](screenshots/02-applications.png) |

## Screens

| Screen | What you can do |
|---|---|
| **Login** | Sign in with username and password. The session (a JWT) lasts 60 minutes. With the Spring profile `dev`, a **Sign in as admin** button signs in without a password |
| **Applications** | See the totals (applications, secrets, secrets per environment) and every application as a card with its secret count per environment. Search by name or description, sort by name, most secrets or newest (both kept in the URL). **New application** creates one. With none yet, the page shows one card with **Create your first application** |
| **Application** | Pick the environment (**dev**, **qa**, **prod**) in the header, then a tab. **Secrets:** add, update with a new value (the version goes up), delete. Values always show as `••••••`. **Credentials:** generate, disable or enable, revoke. **Connect:** what a service needs (vault URL, application, environment, credentials) and a `curl` example. **Danger zone** at the bottom: delete the application. The URL keeps the environment and tab (`?env=prod&tab=credentials`) |
| **Audit log** | Every sign-in, change and client read. Search; filter by actor, environment and action; sort by time (newest or oldest first); show 10, 25, 50 or 100 rows per page. Paging, sorting and filtering run on the server, and the URL keeps them |
| **Account** | From the avatar menu at the top right: change the admin password, or sign out |

## Tables

Secrets and credentials are data grids: click a column header to sort, use its menu to filter, the search icon to
search every column, and the toolbar to hide columns or export the rows as CSV (keys and metadata only: values never
reach the browser). Row actions are icon buttons with a label for screen readers.

| Sorted by last update, searched for `DB_` | Prod secrets |
|---|---|
| ![Secrets sorted and searched](screenshots/05-secrets-sorted-filtered.png) | ![Prod secrets](screenshots/06-secrets-prod.png) |

## Values are write-only

No endpoint ever returns a stored value to the UI. When you update a secret, the form starts empty and the old
value is never loaded. The eye button shows only what you are typing, so you can check for typos.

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

| New credential (secret shown once, with copy buttons) | Credentials |
|---|---|
| ![Credential created](screenshots/08-credential-created.png) | ![Credentials for dev](screenshots/07-credentials.png) |

The credential in the screenshot is from a local dev vault and was deleted straight after it was taken.

| Audit log | Account |
|---|---|
| ![Audit log](screenshots/09-audit-log.png) | ![Account page](screenshots/14-account.png) |

| Connect tab | Empty vault |
|---|---|
| ![Connect tab](screenshots/12-connect.png) | ![Overview with no applications](screenshots/10-empty-overview.png) |

## Before anything is deleted

Deleting a secret, revoking a credential and deleting an application each open a dialog that says what will happen;
the action runs only when you confirm. Deleting an application also asks you to type its name. The result shows in a
snackbar at the bottom for 5 seconds. Every one of these is written to the audit log.

| Revoke a credential | Delete an application |
|---|---|
| ![Revoke confirmation](screenshots/11-confirm-revoke.png) | ![Delete confirmation with the name typed](screenshots/13-confirm-delete-app.png) |

## Look and feel

The UI is built with [Material UI](https://mui.com/material-ui/) (MUI 9 and its MIT data grid), in the Material
Design style (Roboto, pill buttons, rounded dialogs) with a minimal palette. The theme is in `frontend/src/theme.js`.
- A top app bar: the brand (back to the overview), **Applications** and **Audit log**, the vault's health
  (`/actuator/health`, every 30 s), the minutes left in your session (amber from 5 minutes), the theme toggle and the
  avatar menu (Account, Sign out). On a phone the navigation shows icons only.
- Applications as a grid of cards; an application page with breadcrumbs, the environment switch in its header and
  three tabs: **Secrets**, **Credentials** and **Connect**. Deleting the application is in the danger zone at the
  bottom.
- Destructive actions (delete secret, revoke credential, delete application) ask in a dialog first; deleting an
  application asks you to type its name. What happened shows in a snackbar for 5 seconds.
- A minimal, soft palette (`PALETTE` in `frontend/src/theme.js`): slate surfaces, one muted slate-blue accent
  (`#a9b6d3` dark, `#4b5a7a` light), pastel status colours, and flat cards with hairline borders instead of shadows.
  Environments are colour-coded everywhere, in soft tones: dev blue, qa violet, prod rose.
- Dark and light themes: the dark theme is soft charcoal (`#1f2229`), not black. The toggle is in the app bar and
  on the sign-in page. The first visit follows the system setting; the choice is kept in the browser.

Fonts (Roboto, and JetBrains Mono for keys and ids) are bundled, so the UI loads nothing from third-party servers.

| Light theme | Light theme: audit log |
|---|---|
| ![Applications in the light theme](screenshots/16-applications-light.png) | ![Audit log in the light theme](screenshots/18-audit-log-light.png) |
| **Account menu** | **Phone (412 px)** |
| ![Avatar menu with Account and Sign out](screenshots/15-account-menu.png) | ![Applications on a phone](screenshots/19-applications-phone.png) |

*See also:* [onboarding.md](onboarding.md) · [api.md](api.md#admin)
