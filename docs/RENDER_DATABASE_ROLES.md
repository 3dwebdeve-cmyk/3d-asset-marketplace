# Split the database accounts on Render

The website should not connect to PostgreSQL as the database owner. The owner can create, change
and drop tables, so a future SQL injection bug could destroy data. After this setup:

| Account | Used by | Can |
|---|---|---|
| Owner (the user Render created) | `migrate` and `createcachetable` at each start (`DB_MIGRATION_USER`) | Everything |
| `app_runtime` (new) | The website, background jobs, the monitor (`DB_USER`) | Read, add, change and delete rows. Not create, change or drop tables |

`backend/entrypoint.sh` picks the account for each step. While the three new variables are unset it
keeps using one account and prints a warning at start, so nothing breaks before you finish.

Do the steps **in this order**. Each one is safe to stop after.

## A. Before merging the code (the current version keeps running)

Open Render → the backend service → **Shell**.

**A1. Will the startup checks pass?** The new code runs these on every start, and a failure stops
the start. Run it now while it changes nothing:

```sh
python manage.py check_cutover --profile production
```

Blocking failures must be fixed first (the message names the setting). Warnings are fine.

**A2. Make a password for the new account** and keep it in a password manager. It is shown once:

```sh
python -c "import secrets; print(secrets.token_urlsafe(32))"
```

**A3. Create the account.** `OWNER` keeps the current owner name, so nothing is retyped. Replace
`PASTE-A2-PASSWORD` with the password from A2 (keep the quotes):

```sh
OWNER="$DB_USER"
DB_MIGRATION_USER="$OWNER" DB_MIGRATION_PASSWORD="$DB_PASSWORD" \
  DB_RUNTIME_USER=app_runtime DB_RUNTIME_PASSWORD='PASTE-A2-PASSWORD' \
  python scripts/provision_runtime_role.py
```

It ends with `Runtime role provisioned.` If it fails:

- `permission denied to create role`: Render's database user cannot create users. Stop here; the
  site keeps working with one account.
- `Runtime role already has DDL/admin rights`: the database lets every user create tables in the
  `public` schema (PostgreSQL older than 15). Stop here and ask before changing schema rights.

**A4. Check the new account** (still in the Shell):

```sh
OWNER="$DB_USER"
DB_USER=app_runtime DB_PASSWORD='PASTE-A2-PASSWORD' DB_RUNTIME_USER=app_runtime \
  DB_MIGRATION_USER="$OWNER" python manage.py check_db_runtime_role
```

It must print `runtime database role restricted and usable`.

## B. Merge the code

Merge the pull request and release it as usual. The site starts with the owner account as before;
the deploy log shows the startup checks and one `WARNING: the website connects to the database
with the account that runs migrations`. That warning is expected until step C.

## C. Switch the website to the limited account

Render → the backend service → **Environment**. Change all five in **one** save:

| Name | Value |
|---|---|
| `DB_MIGRATION_USER` | the current value of `DB_USER` (the owner) |
| `DB_MIGRATION_PASSWORD` | the current value of `DB_PASSWORD` (the owner's) |
| `DB_RUNTIME_USER` | `app_runtime` |
| `DB_USER` | `app_runtime` |
| `DB_PASSWORD` | the password from A2 |

Saving redeploys. Copy the owner values into the two `DB_MIGRATION_*` fields **before** changing
`DB_USER` and `DB_PASSWORD`.

## D. Check

In the deploy log:

- `Applying database migrations...` with no error
- `runtime database role restricted and usable`
- no `WARNING: the website connects to the database` line

Then open the site: browse models, sign in, open the admin console.

## Undo

Set `DB_USER` and `DB_PASSWORD` back to the owner values and delete `DB_MIGRATION_USER`,
`DB_MIGRATION_PASSWORD` and `DB_RUNTIME_USER`. The site returns to one account (with the warning).

## Later

- What this protects: a SQL injection bug runs through the website's connection, so it can no
  longer drop or change tables. It does not protect against someone who can run code on the
  server, because the owner password stays in the service's environment for the migrations.
- New tables from future migrations are readable by `app_runtime` automatically (the script sets
  default privileges for tables the owner creates).
- One-off commands that change tables, such as `drop_legacy_notifications_table`, need the owner:
  prefix them in the Shell with `DB_USER="$DB_MIGRATION_USER" DB_PASSWORD="$DB_MIGRATION_PASSWORD"`.
- The startup checks follow the profile Django uses: `DEBUG=False` without `DEPLOYMENT_PROFILE` is
  production. `SKIP_STARTUP_CUTOVER=true` skips them in an emergency; remove it afterwards.
