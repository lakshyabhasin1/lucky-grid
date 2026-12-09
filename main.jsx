import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  supabase, isConfigured
} from "./supabase";
import {
  Coins, LogOut, RefreshCw, Shield, User, History, Gift, Grid3X3
} from "lucide-react";
import "./style.css";

const money = (n) => Number(n || 0).toLocaleString("en-IN");
const errorText = (e) => e?.message || "Something went wrong.";

function App() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [tab, setTab] = useState("play");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSignup, setIsSignup] = useState(true);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [stake, setStake] = useState("100");
  const [chosen, setChosen] = useState(5);
  const [history, setHistory] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [users, setUsers] = useState([]);
  const [adminGames, setAdminGames] = useState([]);
  const [targetUser, setTargetUser] = useState("");
  const [refillAmount, setRefillAmount] = useState("1000");

  // Restore login on page load and listen for sign-in/sign-out changes.
  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (!nextSession) setProfile(null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // Load the signed-in user's profile and private dashboard data.
  useEffect(() => {
    if (session?.user) bootstrapPlayer();
  }, [session]);

  async function bootstrapPlayer() {
    // Login automatically attempts the daily reward; the database allows it once per UTC day.
    const { data, error } = await supabase.rpc("claim_daily_reward");
    if (!error && Number(data) > 0) setNotice("Your daily 100-coin reward has been credited.");
    await loadPlayerData();
  }

  async function loadPlayerData() {
    if (!supabase || !session?.user) return;
    const [p, w, h, t] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", session.user.id).single(),
      supabase.from("wallets").select("balance").eq("user_id", session.user.id).single(),
      supabase.from("game_history").select("*").order("created_at", { ascending: false }).limit(30),
      supabase.from("coin_transactions").select("*").order("created_at", { ascending: false }).limit(30)
    ]);
    if (p.error) setNotice(p.error.message);
    else if (w.error) setNotice(w.error.message);
    else setProfile({ ...p.data, balance: w.data.balance });
    if (!h.error) setHistory(h.data || []);
    if (!t.error) setTransactions(t.data || []);
  }

  async function authenticate(event) {
    event.preventDefault();
    setBusy(true); setNotice("");
    try {
      if (isSignup) {
        const cleanName = username.trim();
        if (cleanName.length < 3) throw new Error("Username must be at least 3 characters.");
        const { error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { username: cleanName } }
        });
        if (error) throw error;
        setNotice("Signup submitted. If email confirmation is enabled, confirm your email before logging in.");
        setIsSignup(false);
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      }
    } catch (e) { setNotice(errorText(e)); }
    finally { setBusy(false); }
  }

  async function signOut() {
    await supabase.auth.signOut();
    setProfile(null); setHistory([]); setTransactions([]);
  }

  async function play() {
    const amount = Number(stake);
    if (!Number.isSafeInteger(amount) || amount < 1) {
      setNotice("Enter a whole-number bet greater than zero."); return;
    }
    setBusy(true); setNotice("");
    try {
      // The browser sends only the chosen square and stake.
      // The database function chooses the winner and updates coins atomically.
      const { data, error } = await supabase.rpc("play_lucky_grid", {
        p_selected_box: chosen,
        p_stake: amount
      });
      if (error) throw error;
      const result = Array.isArray(data) ? data[0] : data;
      setNotice(result.won
        ? `You won! Winning box: ${result.winning_box}. Net gain: ${money(result.net_change)} coins.`
        : `Not this time. Winning box: ${result.winning_box}. You lost ${money(amount)} coins.`);
      await loadPlayerData();
    } catch (e) { setNotice(errorText(e)); }
    finally { setBusy(false); }
  }

  async function refill() {
    const amount = Number(refillAmount);
    if (!targetUser) { setNotice("Enter the player's UUID."); return; }
    if (!Number.isSafeInteger(amount) || amount < 1) { setNotice("Enter a positive whole-number amount."); return; }
    setBusy(true); setNotice("");
    try {
      const { data, error } = await supabase.rpc("admin_refill_coins", {
        p_user_id: targetUser.trim(),
        p_amount: amount,
        p_note: "Manual admin refill"
      });
      if (error) throw error;
      setNotice(`Refilled ${money(data)} coins successfully.`);
      await loadAdminData();
    } catch (e) { setNotice(errorText(e)); }
    finally { setBusy(false); }
  }

  async function loadAdminData() {
    const [u, g] = await Promise.all([
      supabase.from("admin_user_overview").select("*").order("created_at", { ascending: false }).limit(200),
      supabase.from("game_history").select("*").order("created_at", { ascending: false }).limit(100)
    ]);
    if (u.error) setNotice(u.error.message); else setUsers(u.data || []);
    if (g.error) setNotice(g.error.message); else setAdminGames(g.data || []);
  }

  useEffect(() => {
    if (tab === "admin" && profile?.is_admin) loadAdminData();
  }, [tab, profile?.is_admin]);

  const wins = useMemo(() => history.filter(x => x.won).length, [history]);
  const losses = history.length - wins;

  if (!isConfigured) return <SetupScreen />;
  if (!session) return (
    <main className="auth-shell">
      <section className="auth-card">
        <div className="brand-mark"><Grid3X3 size={28}/></div>
        <p className="eyebrow">VIRTUAL COIN GAME</p>
        <h1>Lucky <span>Grid</span></h1>
        <p className="muted">Create an account or sign in to play.</p>
        <form onSubmit={authenticate} className="stack">
          {isSignup && <label>Username<input value={username} onChange={e=>setUsername(e.target.value)} minLength="3" maxLength="24" required placeholder="Choose a username"/></label>}
          <label>Email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required placeholder="you@example.com"/></label>
          <label>Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} minLength="8" required placeholder="At least 8 characters"/></label>
          <button className="primary" disabled={busy}>{busy ? "Please wait…" : isSignup ? "Create account" : "Log in"}</button>
        </form>
        <button className="text-button" onClick={()=>setIsSignup(!isSignup)}>
          {isSignup ? "Already have an account? Log in" : "New here? Create an account"}
        </button>
        {notice && <p className="notice">{notice}</p>}
        <p className="tiny">Virtual coins only. No deposits, withdrawals or cash prizes.</p>
      </section>
    </main>
  );

  if (!profile) return <main className="center"><div className="spinner"/>Loading your profile…</main>;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand"><Grid3X3/> Lucky <span>Grid</span></div>
        <div className="top-actions">
          <span className="coin-pill"><Coins size={17}/> {money(profile.balance)} coins</span>
          <button className="icon-button" title="Sign out" onClick={signOut}><LogOut size={18}/></button>
        </div>
      </header>
      <nav className="tabs">
        <button className={tab==="play"?"active":""} onClick={()=>setTab("play")}><Grid3X3 size={16}/> Play</button>
        <button className={tab==="history"?"active":""} onClick={()=>setTab("history")}><History size={16}/> My activity</button>
        {profile.is_admin && <button className={tab==="admin"?"active":""} onClick={()=>setTab("admin")}><Shield size={16}/> Admin</button>}
      </nav>
      <main className="content">
        <section className="welcome-row">
          <div><p className="eyebrow">PLAYER DASHBOARD</p><h1>Welcome, {profile.username}</h1></div>
          <button className="secondary" onClick={loadPlayerData}><RefreshCw size={16}/> Refresh</button>
        </section>

        {tab==="play" && <>
          <div className="stat-grid">
            <Stat label="Coin balance" value={money(profile.balance)} icon={<Coins/>}/>
            <Stat label="Games recorded" value={history.length} icon={<History/>}/>
            <Stat label="Wins / losses" value={`${wins} / ${losses}`} icon={<User/>}/>
          </div>
          <section className="panel game-panel">
            <div className="panel-heading"><div><p className="eyebrow">PICK ONE SQUARE</p><h2>Lucky Grid</h2></div><span className="tag">3 × 3</span></div>
            <div className="grid-board">
              {Array.from({length:9},(_,i)=><button key={i} className={`grid-cell ${chosen===i+1?"selected":""}`} onClick={()=>setChosen(i+1)} aria-label={`Choose box ${i+1}`}>{chosen===i+1?"✓":i+1}</button>)}
            </div>
            <div className="bet-row">
              <label>Bet amount<input type="number" min="1" step="1" value={stake} onChange={e=>setStake(e.target.value)}/></label>
              <button className="primary play-button" onClick={play} disabled={busy || Number(stake)>Number(profile.balance)}> {busy?"Processing…":"Play round"}</button>
            </div>
            <p className="tiny">One of nine squares wins. A winning round returns 5× the stake, including the original stake. The expected return is below the amount wagered; play with virtual coins only.</p>
          </section>
          <section className="panel reward-panel">
            <div><Gift/><div><h3>Daily login reward</h3><p className="muted">Claim 100 virtual coins once per UTC calendar day.</p></div></div>
            <span className="tag">Auto-credited on login</span>
          </section>
        </>}

        {tab==="history" && <>
          <section className="panel"><h2>Recent games</h2><DataTable rows={history} columns={[
            ["Date",r=>new Date(r.created_at).toLocaleString()],
            ["Selected",r=>r.selected_box],["Winner",r=>r.winning_box],
            ["Bet",r=>money(r.stake)],["Outcome",r=>r.won?"WIN":"LOSS"],
            ["Net change",r=>`${r.net_change>0?"+":""}${money(r.net_change)}`]
          ]}/></section>
          <section className="panel"><h2>Coin transactions</h2><DataTable rows={transactions} columns={[
            ["Date",r=>new Date(r.created_at).toLocaleString()],
            ["Type",r=>r.kind],["Change",r=>`${r.amount>0?"+":""}${money(r.amount)}`],["Note",r=>r.note||"—"]
          ]}/></section>
        </>}

        {tab==="admin" && profile.is_admin && <>
          <div className="stat-grid">
            <Stat label="Players loaded" value={users.length} icon={<User/>}/>
            <Stat label="Games loaded" value={adminGames.length} icon={<History/>}/>
            <Stat label="Admin access" value="Enabled" icon={<Shield/>}/>
          </div>
          <section className="panel">
            <h2>Manual coin refill</h2>
            <p className="muted">Use the player's Auth user UUID. Refill actions are recorded in the coin ledger.</p>
            <div className="refill-form">
              <label>Player UUID<input value={targetUser} onChange={e=>setTargetUser(e.target.value)} placeholder="Paste player UUID"/></label>
              <label>Amount<input type="number" min="1" step="1" value={refillAmount} onChange={e=>setRefillAmount(e.target.value)}/></label>
              <button className="primary" disabled={busy} onClick={refill}>Credit coins</button>
            </div>
            <p className="tiny">Find the UUID in Supabase Dashboard → Authentication → Users. Never give players admin access.</p>
          </section>
          <section className="panel"><h2>Players</h2><DataTable rows={users} columns={[
            ["Username",r=>r.username],["User UUID",r=>r.user_id],["Balance",r=>money(r.balance)],["Joined",r=>new Date(r.created_at).toLocaleDateString()]
          ]}/></section>
          <section className="panel"><h2>Recent bets across all players</h2><DataTable rows={adminGames} columns={[
            ["Date",r=>new Date(r.created_at).toLocaleString()],["Player UUID",r=>r.user_id],
            ["Selected",r=>r.selected_box],["Winner",r=>r.winning_box],["Stake",r=>money(r.stake)],
            ["Result",r=>r.won?"WIN":"LOSS"],["Net",r=>money(r.net_change)]
          ]}/></section>
        </>}
        {notice && <p className="notice">{notice}</p>}
      </main>
      <footer>Lucky Grid · Virtual coins only · Results and balances are processed by the database.</footer>
    </div>
  );
}

function Stat({label,value,icon}) {
  return <section className="stat-card"><div className="stat-icon">{icon}</div><p>{label}</p><strong>{value}</strong></section>;
}
function DataTable({rows,columns}) {
  if (!rows.length) return <p className="muted">No records yet.</p>;
  return <div className="table-wrap"><table><thead><tr>{columns.map(c=><th key={c[0]}>{c[0]}</th>)}</tr></thead>
    <tbody>{rows.map((r,i)=><tr key={r.id||r.user_id||i}>{columns.map(c=><td key={c[0]}>{String(c[1](r)??"—")}</td>)}</tr>)}</tbody></table></div>;
}
function SetupScreen() {
  return <main className="auth-shell"><section className="auth-card">
    <div className="brand-mark"><Grid3X3 size={28}/></div><h1>Lucky <span>Grid</span></h1>
    <h2>Supabase setup needed</h2><p className="muted">Copy <code>.env.example</code> to <code>.env.local</code> and add your Supabase Project URL and publishable/anon key, then restart the development server.</p>
    <p className="tiny">Do not add your Supabase service-role key or database password to frontend environment variables.</p>
  </section></main>;
}

createRoot(document.getElementById("root")).render(<App/>);
