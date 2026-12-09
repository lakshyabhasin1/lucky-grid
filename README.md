# Lucky Grid — learning / deployment starter

A React + Vite virtual-coin game with Supabase Auth and PostgreSQL game logic. The project is designed to be pushed to GitHub and hosted on GitHub Pages.

> **Virtual coins only.** This starter has no deposits, withdrawals, cash prizes or real-money wagering. Do not add cash-like features without qualified legal review and compliant payment/provider arrangements.

## Features

- Email/password signup and login; unique username
- 1,000 virtual coins automatically granted on signup
- 3×3 grid, one winning square
- 5× total winning payout (includes stake return; net profit = 4× stake)
- 100-coin daily reward automatically credited on first login, once per UTC day
- Player's recent games and coin transactions
- Admin-only player overview, all-player game history and manual coin refill
- Row Level Security (RLS); balances and outcomes are changed only by database functions
- Vercel SPA rewrite

## Important limitations / before production

This is a **starter project**, not a security-audited production gambling platform. The random draw currently uses PostgreSQL `random()` inside the database. For high-stakes or regulated use, do not deploy this as-is; obtain independent security review and use a reviewed random-number/audit design. The expected player return is 5/9 = 55.56% of stake; theoretical house edge is 44.44%. Daily rewards/refills do not change the odds.

Email confirmation may be enabled by default in Supabase. If it is enabled, users must confirm email before they can log in. Configure the Auth email templates and Site URL in Supabase.

The admin dashboard uses the player's Auth UUID for refills. It is intentionally not a public player-facing action. Only promote your own account after signing up.

## 1. Run locally

1. Install Node.js LTS.
2. Unzip this project.
3. Open a terminal in this folder.
4. Run `npm install`.
5. Copy `.env.example` to `.env.local`.
6. Fill in the Supabase Project URL and publishable/anon key.
7. Run `npm run dev` and open the local URL printed in the terminal.

Never put a Supabase service-role key or database password in `.env.local`, GitHub, or browser code.

## 2. Create Supabase backend

1. Create a Supabase project.
2. Open **SQL Editor → New query**.
3. Paste the full contents of `supabase/schema.sql` and run it.
4. In **Project Settings → API** (or API Keys), copy the Project URL and publishable key.
5. Put them in `.env.local`:
   - `VITE_SUPABASE_URL=...`
   - `VITE_SUPABASE_ANON_KEY=...`
6. In **Authentication → URL Configuration**, set your local Site URL during local testing, and later add your deployed Vercel URL to allowed redirect URLs as appropriate.
7. Create your own account through the website.
8. In Supabase → **Authentication → Users**, copy your account UUID.
9. In SQL Editor, run this once, replacing the placeholder:
   ```sql
   update public.profiles
   set is_admin = true
   where id = 'YOUR-USER-UUID';
   ```
10. Sign out and sign back in. The Admin tab should appear.

Do not make other users admins. Do not expose the SQL editor or service-role key.

## 3. GitHub

Recommended if only selected people should see the source: create a **Private** repository and invite those GitHub accounts as collaborators. A Public repository lets everyone view and copy the source. The live website can be shared separately.

Before pushing, ensure `.env.local` is not tracked. `.gitignore` excludes `.env` and `.env.local`. Commit `.env.example` only; it contains placeholders.

## 4. Deploy to GitHub Pages (no Vercel)

1. Push this project to a GitHub repository. The included workflow expects the default branch to be named `main`.
2. In the GitHub repository, open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**.
3. Open **Settings → Secrets and variables → Actions → Variables** and add:
   - `VITE_SUPABASE_URL` = your Supabase Project URL
   - `VITE_SUPABASE_ANON_KEY` = your Supabase publishable/anon key
4. Push a commit to `main`, or open **Actions** and run the workflow manually.
5. When the workflow succeeds, GitHub Pages will show the published site URL under **Settings → Pages**.
6. In Supabase **Authentication → URL Configuration**, set the Site URL to the GitHub Pages URL and add that URL to the allowed redirect URLs.
7. Test signup, login, automatic daily reward, play, history, admin refill and RLS with a separate non-admin test account.

GitHub Pages hosts static frontend files only. Supabase remains the backend and handles authentication, database reads/writes and trusted game functions. GitHub Pages does not execute server-side code itself. Check GitHub Pages plan/visibility requirements before choosing a private repository.

## 5. How the system works

### Browser / frontend (`src/main.jsx`)
- Shows signup/login until a Supabase session exists.
- On login, loads the player's profile, own game history and own coin transactions.
- Sends `selected_box` and `stake` to `play_lucky_grid`.
- Does **not** choose the winning box or update the balance itself.
- Calls `claim_daily_reward` for the daily bonus.
- Shows the Admin tab only if the database profile says `is_admin = true`.
- Calls `admin_refill_coins` for manual admin refills.

### Supabase client (`src/supabase.js`)
Creates the browser client with the project URL and public publishable/anon key. The key is not a password; Row Level Security is essential.

### Database (`supabase/schema.sql`)
- Supabase Auth stores password hashes and manages sessions.
- An Auth trigger creates profile + wallet + 1,000-coin signup transaction.
- RLS limits users to their own data. Admin policies permit admin reads.
- `play_lucky_grid` locks the wallet row, checks balance, draws the winning square in PostgreSQL, updates balance, and inserts game/transaction records in one database transaction.
- `claim_daily_reward` is called automatically at login. It inserts a unique `(user_id, claim_date)` row; the primary key prevents multiple credits on the same UTC day.
- `admin_refill_coins` checks the caller's admin flag, adds coins and writes an audit transaction.

## 6. Game mathematics

There are 9 equally likely squares and one winner:
- Win probability = 1/9 = 11.11%.
- Lose probability = 8/9 = 88.89%.
- A win returns 5× stake total, so net win = +4× stake.
- Expected net change per stake = `(1/9 × 4) + (8/9 × -1) = -4/9`, i.e. -44.44% of amount wagered.

This is a large house advantage. A free daily credit or admin refill does not change the probability or payout.

## 7. Reading the code

Start in this order:
1. `src/main.jsx` — React UI, auth, game calls, rewards and admin controls.
2. `src/supabase.js` — client configuration.
3. `supabase/schema.sql` — database tables, RLS policies and trusted game functions.
4. `src/style.css` — visual styling.
5. `.github/workflows/deploy.yml` — GitHub Pages deployment automation.
6. `.env.example` — required public environment variable names.

The source has comments around important logic. Read the README before deploying. This starter has not been connected to your Supabase project or deployed from your account; you must complete the setup and test it.
