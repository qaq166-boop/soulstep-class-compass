<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Parent authentication
- Keep teacher email/password authentication on the existing generated Auth client; parent activation uses teacher-created links and Auth lifecycle validation, not public profile phone values.
- Require a verified, active stable parent identity and password-authenticated session for child-data RLS and parent RPCs; SMS-only sessions must never authorize existing child records.
- Phone/password recovery stays fail-closed: a forgotten password is reset only through `admin_reset_parent_password` (teacher verifies identity in person; recorded in `parent_password_resets`, checked by the auth guard in the same transaction). The guard also lets the account owner change their own password when the database session is theirs and password-authenticated (`auth.uid() = id` and `parent_password_session()`); never add an SMS-only reset, a signed-out reset, or any other bypass, and never relax the phone-change block.
- Test migrations with in-memory PGlite fixtures only; never create real students or modify managed Auth users to exercise tests.
- Invitation claims: `registerParent` writes the claim hash to both `app_metadata` and `user_metadata`; the database trigger accepts either source. Keep this contract covered by the PGlite tests, and never weaken one-time/expiry checks to make registration pass.

## Class sessions
- `class_sessions` is written only by SECURITY DEFINER database functions (generation, leave, roll call, single-class changes); never grant table writes to app roles, because status changes carry balance and deadline rules.

## Billing periods
- Period renewal (balance reset and class generation) happens lazily through the `renew_due_periods` RPC that `src/lib/queries.ts` calls before reads; keep it idempotent per period instead of adding a scheduled job, so no one has to trigger it by hand.
