"""The entrypoint runs migrations with the migration account and checks the start on every host.

Migrations change tables, so they use DB_MIGRATION_USER (the database owner) when it is set;
the website connects with DB_USER, a limited account. The startup checks follow the profile
Django itself uses, so they also run where DEPLOYMENT_PROFILE is unset (Render).
"""

import os
import shutil
import subprocess
import tempfile
from pathlib import Path
from unittest import skipIf

from django.test import SimpleTestCase

from config.test_entrypoint_jobs import _block

# A stand-in `python`: `python -c ...` (the profile question) prints FAKE_PROFILE; every other
# call is recorded with the database user it ran as.
FAKE_PYTHON = """#!/bin/sh
if [ "$1" = "-c" ]; then
  echo "${FAKE_PROFILE:-development}"
  exit 0
fi
echo "user=${DB_USER:-} password=${DB_PASSWORD:-} $*" >> "$CALLS_LOG"
"""


class EntrypointDbRolesStaticTests(SimpleTestCase):
    def test_migrations_and_cache_table_use_the_migration_account(self):
        block = _block("database migrations")
        for command in ("python manage.py migrate --noinput", "python manage.py createcachetable"):
            self.assertIn(f'DB_USER="$migration_user" DB_PASSWORD="$migration_password" {command}', block)

    def test_startup_checks_follow_the_profile_django_uses(self):
        block = _block("startup checks")
        self.assertIn("print(settings.DEPLOYMENT_PROFILE)", block)
        self.assertNotIn("${DEPLOYMENT_PROFILE", block)


@skipIf(os.name == "nt" or shutil.which("sh") is None, "needs a POSIX shell")
class EntrypointDbRolesBehaviourTests(SimpleTestCase):
    def _run(self, *blocks: str, env_vars: dict[str, str]):
        """Run the blocks, then `python after-blocks`; returns (exit code, calls, stderr)."""
        with tempfile.TemporaryDirectory() as tmp:
            log = Path(tmp) / "calls.log"
            fake = Path(tmp) / "python"
            fake.write_text(FAKE_PYTHON)
            fake.chmod(0o755)
            env = {
                key: value
                for key, value in os.environ.items()
                if not key.startswith(("DB_", "DEPLOYMENT_PROFILE", "PACKAGE_SCAN", "SKIP_STARTUP"))
            }
            env.update({"PATH": f"{tmp}:{env['PATH']}", "CALLS_LOG": str(log)})
            env.update(env_vars)
            body = "\n".join(_block(name) for name in blocks)
            script = f"set -eu\n{body}\npython after-blocks\n"
            result = subprocess.run(
                ["sh", "-c", script], env=env, capture_output=True, text=True, timeout=20
            )
            calls = log.read_text().splitlines() if log.exists() else []
            return result.returncode, calls, result.stderr

    # --- database migrations -------------------------------------------------------------

    def test_one_account_setup_still_works_as_before(self):
        code, calls, _ = self._run(
            "database migrations", env_vars={"DB_USER": "owner", "DB_PASSWORD": "owner-pw"}
        )
        self.assertEqual(code, 0)
        self.assertEqual(
            calls,
            [
                "user=owner password=owner-pw manage.py migrate --noinput",
                "user=owner password=owner-pw manage.py createcachetable",
                "user=owner password=owner-pw after-blocks",
            ],
        )

    def test_migrations_use_the_migration_account_and_the_site_keeps_the_limited_one(self):
        code, calls, _ = self._run(
            "database migrations",
            env_vars={
                "DB_USER": "app_runtime", "DB_PASSWORD": "runtime-pw",
                "DB_MIGRATION_USER": "owner", "DB_MIGRATION_PASSWORD": "owner-pw",
            },
        )
        self.assertEqual(code, 0)
        self.assertEqual(
            calls,
            [
                "user=owner password=owner-pw manage.py migrate --noinput",
                "user=owner password=owner-pw manage.py createcachetable",
                # Everything after the migrations (and Gunicorn) still uses the limited account.
                "user=app_runtime password=runtime-pw after-blocks",
            ],
        )

    def test_a_migration_user_without_its_password_stops_the_start(self):
        code, calls, stderr = self._run(
            "database migrations",
            env_vars={"DB_USER": "app_runtime", "DB_PASSWORD": "runtime-pw", "DB_MIGRATION_USER": "owner"},
        )
        self.assertNotEqual(code, 0)
        self.assertEqual(calls, [])
        self.assertIn("DB_MIGRATION_PASSWORD is empty", stderr)

    # --- startup checks -------------------------------------------------------------------

    def _checks(self, **env_vars):
        code, calls, stderr = self._run("startup checks", env_vars=env_vars)
        commands = [call.split(" ", 2)[2] for call in calls]
        return code, commands, stderr

    def test_production_runs_the_checks_even_without_the_shell_variable(self):
        # FAKE_PROFILE stands for what settings.py reports; DEPLOYMENT_PROFILE is not set.
        code, commands, _ = self._checks(FAKE_PROFILE="production", DB_RUNTIME_USER="app_runtime",
                                         DB_MIGRATION_USER="owner")
        self.assertEqual(code, 0)
        self.assertEqual(
            commands,
            ["manage.py check_cutover --profile production", "manage.py check_db_runtime_role",
             "after-blocks"],
        )

    def test_staging_gets_the_staging_gate(self):
        _, commands, _ = self._checks(FAKE_PROFILE="staging", DB_RUNTIME_USER="app_runtime")
        self.assertIn("manage.py check_cutover --profile staging", commands)

    def test_one_account_setup_warns_instead_of_stopping(self):
        code, commands, stderr = self._checks(FAKE_PROFILE="production")
        self.assertEqual(code, 0)
        self.assertNotIn("manage.py check_db_runtime_role", commands)
        self.assertIn("WARNING: the website connects to the database", stderr)

    def test_scanner_is_checked_only_when_one_is_configured(self):
        _, without, _ = self._checks(FAKE_PROFILE="production", DB_RUNTIME_USER="app_runtime")
        _, with_scanner, _ = self._checks(
            FAKE_PROFILE="production", DB_RUNTIME_USER="app_runtime", PACKAGE_SCAN_HOST="clamav"
        )
        self.assertNotIn("manage.py check_package_scanner --check-signatures", without)
        self.assertIn("manage.py check_package_scanner --check-signatures", with_scanner)

    def test_development_and_the_escape_hatch_run_no_checks(self):
        for env_vars in ({"FAKE_PROFILE": "development"},
                         {"FAKE_PROFILE": "production", "SKIP_STARTUP_CUTOVER": "true"}):
            with self.subTest(**env_vars):
                code, commands, _ = self._checks(**env_vars)
                self.assertEqual(code, 0)
                self.assertEqual(commands, ["after-blocks"])
