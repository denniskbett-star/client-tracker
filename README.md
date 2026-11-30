# Client Detail Tracker

A live checklist for copywriters, designers and client service, so the small things clients ask for are never missed again.

- **New job:** pick a client and job type. The checklist fills itself in from that client's rulebook plus the agency checklists for each role.
- **Feedback carry-over:** log a feedback round and each point becomes a checklist item for *every* format (portrait, landscape, resizes).
- **Check my work:** paste copy or upload an image/PDF and see what breaks the client's rules before it goes out.
- **Rulebooks:** each client's standing instructions, with *why* and *where it came from*, so new team members learn fast.
- **Filters:** by client, role, open/overdue/done, plus search.

## Where things live

| Part | What it does | Where |
|---|---|---|
| Website (this folder) | The screens the team uses | GitHub Pages |
| Database + logins | Jobs, rules and ticks, shared live | Supabase |
| `supabase/functions/check-asset` | AI check, holds the API key safely | Supabase Edge Functions |
| Client rulebooks | Client-confidential rules | **Only** in Supabase, never in this repository |

> This repository is public on the free GitHub plan. Never commit client rulebooks, passwords or API keys. The Supabase "anon" key in `config.js` is meant to be public. The database only lets signed-in people with an agency email see anything.

## Setup

1. **Supabase project:** supabase.com → New project. Open the SQL Editor, paste `supabase/schema.sql` and run it. Then run the private `rulebooks-seed.sql` (kept off GitHub).
2. **Sign-in:** Authentication → URL Configuration → set *Site URL* to your GitHub Pages address.
3. **Connect the website:** Project Settings → API. Copy the Project URL and anon key into `config.js`.
4. **AI check (optional):** Edge Functions → deploy `check-asset` from `supabase/functions/check-asset/index.ts`. Under Secrets, add `ANTHROPIC_API_KEY`. Each check costs a few US cents.
5. **Publish:** GitHub repository → Settings → Pages → Deploy from branch → `main` / root.

Without step 3 the site runs in **demo mode**: data stays in the visitor's own browser.
