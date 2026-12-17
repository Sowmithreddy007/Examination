# 60-Day Exam Marathon CBT (Netlify + Supabase)

Zero-dependency **TS EAMCET & JEE Mains** Computer-Based Test platform with:
- **Strict Exam Hall Mode:** Mandatory fullscreen, disabled copy/paste/right-click, instant tab-switch / window-blur / fullscreen-exit detection with **3-strike auto-submit**.
- **Zero Answer Leakage:** Answer keys, solutions, and Level 0/1 tags live strictly inside `netlify/functions/papers/` and are never sent to the student browser.
- **Student Post-Submit:** Shows only Score + Right / Wrong / Unattempted counts and per-question Right/Wrong status.
- **4-Digit PIN Coach Panel:** Full analytics (Level 0 vs. Level 1 accuracy, True vs. Guessed score, Simulated Mains `+4/-1`, chapter breakdown, time sinks, violation log, full solutions + one-click Copy Wrong Solutions).

---

## 3-Minute Free Deploy (Netlify + Supabase)

### Step 1 — Create Free Supabase Database (1 min)
1. Go to [supabase.com](https://supabase.com) → **New Project** (free tier).
2. Open **SQL Editor** → paste the entire contents of `supabase/schema.sql` → click **Run**.
3. Go to **Project Settings → API** and copy:
   - **Project URL** (`SUPABASE_URL`)
   - **service_role secret key** (`SUPABASE_SERVICE_ROLE_KEY`)

### Step 2 — Deploy Free on Netlify (2 min)
1. Push this folder to a private GitHub repo (or drag/connect via Netlify CLI).
2. On [app.netlify.com](https://app.netlify.com) → **Add new site → Import from Git** → select the repo.
   - Build command: *(leave empty)*
   - Publish directory: `public`
   - Functions directory: `netlify/functions` *(auto-detected from `netlify.toml`)*
3. Go to **Site Configuration → Environment Variables** and add:
   - `SUPABASE_URL` = your Supabase Project URL
   - `SUPABASE_SERVICE_ROLE_KEY` = your Supabase `service_role` key
   - `ADMIN_PIN` = your 4-digit Coach PIN (default if unset: `2468`)
   - `MAX_VIOLATIONS` = `3` (optional)
4. Trigger a deploy — send the `https://your-site.netlify.app` link to your brother!

---

## Local Preview (Zero Setup)
```bash
npm run dev
# Opens on http://localhost:3000 (Default Coach PIN: 2468)
```
When `SUPABASE_URL` is not set locally, it automatically stores test attempts in `data/local-db.json` so you can test every screen before deploying.

## Adding Day 2–60 Papers
Drop `day-02.json`, `day-03.json`, etc. into `netlify/functions/papers/` and push to GitHub — Netlify auto-redeploys in ~20 seconds.
