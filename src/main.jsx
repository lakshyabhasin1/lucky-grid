import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { supabase, isConfigured } from "./supabase";
import { Coins, LogOut, RefreshCw, Shield, User, History, Gift, Grid3X3, Wallet, Search, MinusCircle, PlusCircle } from "lucide-react";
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
  const [walletChoice, setWalletChoice] = useState("main");
  const [history, setHistory] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [users, setUsers] = useState([]);
  const [adminGames, setAdminGames] = useState([]);
  const [targetUser, setTargetUser] = useState("");
  const [refillAmount, setRefillAmount] = useState("1000");
  const [deductAmount, setDeductAmount] = useState("100");
  const [deductNote, setDeductNote] = useState("Admin coin deduction");
  const [startingCoins, setStartingCoins] = useState("1000");
  const [selectedPlayerId, setSelectedPlayerId] = useState("");
  const [selectedPlayerBets, setSelectedPlayerBets] = useState([]);
  const [lastResult, setLastResult] = useState(null);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (!nextSession) setProfile(null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (session?.user) bootstrapPlayer();
  }, [session]);

  async function bootstrapPlayer() {
    const { error } = await supabase.rpc("claim_daily_reward");
    if (error) setNotice(error.message);
    await loadPlayerData();
  }

  async function loadPlayerData() {
    if (!supabase || !session?.user) return;
    const [p, w, h, t] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", session.user.id).single(),
      supabase.from("wallets").select("balance,daily_balance").eq("user_id", session.user.id).single(),
      supabase.from("game_history").select("*").order("created_at", { ascending: false }).limit(50),
      supabase.from("coin_transactions").select("*").order("created_at", { ascending: false }).limit(50)
    ]);
    if (p.error) setNotice(p.error.message);
    else if (w.error) setNotice(w.error.message);
    else setProfile({ ...p.data, balance: w.data.balance, daily_balance: w.data.daily_balance });
    if (!h.error) setHistory(h.data || []);
    if (!t.error) setTransactions(t.data || []);
  }

  async function authenticate(event) {
    event.preventDefault(); setBusy(true); setNotice("");
    try {
      if (isSignup) {
        const cleanName = username.trim();
        if (cleanName.length < 3) throw new Error("Username must be at least 3 characters.");
        const { error } = await supabase.auth.signUp({ email: email.trim(), password, options: { data: { username: cleanName } } });
        if (error) throw error;
        setNotice("Signup submitted. Confirm your email if email verification is enabled."); setIsSignup(false);
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      }
    } catch (e) { setNotice(errorText(e)); }
    finally { setBusy(false); }
  }

  async function signOut() {
    await supabase.auth.signOut(); setProfile(null); setHistory([]); setTransactions([]);
  }

  async function play() {
    const amount = Number(stake);
    if (!Number.isSafeInteger(amount) || amount < 1) { setNotice("Enter a whole-number bet greater than zero."); return; }
    if (walletChoice === "daily" && Number(profile.daily_balance) <= 0) { setNotice("Your daily wallet is empty. Complete a main-wallet bet of at least 300 coins to earn today’s 100-coin reward."); return; }
    const available = walletChoice === "main" ? Number(profile.balance) : Number(profile.daily_balance);
    if (amount > available) { setNotice(`Insufficient ${walletChoice === "main" ? "main" : "daily reward"} balance.`); return; }
    setBusy(true); setNotice("");
    try {
      const { data, error } = await supabase.rpc("play_lucky_grid_v2", { p_selected_box: chosen, p_stake: amount, p_wallet_type: walletChoice });
      if (error) throw error;
      const result = Array.isArray(data) ? data[0] : data;
      setLastResult({ ...result, selected_box: chosen, stake: amount, wallet_type: walletChoice });
      const rewardNames = { small: "Small win", medium: "Medium win", big: "Big win", loss: "Loss" };
      const rewardText = rewardNames[result.reward_type] || result.reward_type;
      const changeText = Number(result.net_change) >= 0
        ? `Net gain: ${money(result.net_change)} coins.`
        : `Net loss: ${money(Math.abs(Number(result.net_change)))} coins.`;
      const dailyText = Number(result.daily_reward_earned) > 0
        ? " You also earned 100 daily coins for qualifying with this main-wallet bet."
        : "";
      setNotice(`${rewardText}! Total payout: ${money(result.payout_amount)} coins. ${changeText}${dailyText}`);
      await loadPlayerData();
    } catch (e) { setNotice(errorText(e)); }
    finally { setBusy(false); }
  }

  async function refill() {
    const amount = Number(refillAmount);
    if (!targetUser.trim()) { setNotice("Enter the player's UUID."); return; }
    if (!Number.isSafeInteger(amount) || amount < 1) { setNotice("Enter a positive whole-number amount."); return; }
    setBusy(true); setNotice("");
    try {
      const { data, error } = await supabase.rpc("admin_refill_coins", { p_user_id: targetUser.trim(), p_amount: amount, p_note: "Manual admin main-balance refill" });
      if (error) throw error;
      setNotice(`Added ${money(amount)} main coins. Player's new main balance: ${money(data)}.`);
      await loadAdminData(); await loadPlayerData();
    } catch (e) { setNotice(errorText(e)); }
    finally { setBusy(false); }
  }

  async function deduct() {
    const amount = Number(deductAmount);
    if (!targetUser.trim()) { setNotice("Enter the player's UUID."); return; }
    if (!Number.isSafeInteger(amount) || amount < 1) { setNotice("Enter a positive whole-number amount."); return; }
    if (!window.confirm(`Deduct ${money(amount)} coins from this player's MAIN balance?`)) return;
    setBusy(true); setNotice("");
    try {
      const { data, error } = await supabase.rpc("admin_deduct_coins", { p_user_id: targetUser.trim(), p_amount: amount, p_note: deductNote.trim() || "Admin deduction" });
      if (error) throw error;
      setNotice(`Deducted ${money(amount)} main coins. New main balance: ${money(data)}.`);
      await loadAdminData(); await loadPlayerData();
    } catch (e) { setNotice(errorText(e)); }
    finally { setBusy(false); }
  }

  async function saveStartingCoins() {
    const amount = Number(startingCoins);
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > 1000000000) { setNotice("Starting coins must be a whole number from 0 to 1,000,000,000."); return; }
    setBusy(true); setNotice("");
    try {
      const { data, error } = await supabase.rpc("admin_set_starting_coins", { p_amount: amount });
      if (error) throw error;
      setStartingCoins(String(data)); setNotice(`Starting coins for new registrations set to ${money(data)}. Existing balances were not changed.`);
    } catch (e) { setNotice(errorText(e)); }
    finally { setBusy(false); }
  }

  async function loadAdminData() {
    const [u, g, s] = await Promise.all([
      supabase.from("admin_user_overview").select("*").order("created_at", { ascending: false }).limit(500),
      supabase.from("game_history").select("*").order("created_at", { ascending: false }).limit(100),
      supabase.from("game_settings").select("starting_coins").eq("id", true).single()
    ]);
    if (u.error) setNotice(u.error.message); else setUsers(u.data || []);
    if (g.error) setNotice(g.error.message); else setAdminGames(g.data || []);
    if (s.error) setNotice(s.error.message); else setStartingCoins(String(s.data.starting_coins));
  }

  async function loadSelectedPlayerBets(userId) {
    setSelectedPlayerId(userId); setSelectedPlayerBets([]);
    if (!userId) return;
    const { data, error } = await supabase.from("game_history").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(200);
    if (error) setNotice(error.message); else setSelectedPlayerBets(data || []);
  }

  useEffect(() => { if (tab === "admin" && profile?.is_admin) loadAdminData(); }, [tab, profile?.is_admin]);

  const wins = useMemo(() => history.filter(x => x.won).length, [history]);
  const losses = history.length - wins;
  const selectedPlayer = users.find(u => u.user_id === selectedPlayerId);

  if (!isConfigured) return <SetupScreen />;
  if (!session) return (
    <main className="auth-shell"><section className="auth-card">
      <div className="brand-mark"><Grid3X3 size={28}/></div><p className="eyebrow">VIRTUAL COIN GAME</p><h1>Lucky <span>Grid</span></h1>
      <p className="muted">Create an account or sign in to play.</p>
      <form onSubmit={authenticate} className="stack">
        {isSignup && <label>Username<input value={username} onChange={e=>setUsername(e.target.value)} minLength="3" maxLength="24" required placeholder="Choose a username"/></label>}
        <label>Email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required placeholder="you@example.com"/></label>
        <label>Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} minLength="8" required placeholder="At least 8 characters"/></label>
        <button className="primary" disabled={busy}>{busy ? "Please wait…" : isSignup ? "Create account" : "Log in"}</button>
      </form>
      <button className="text-button" onClick={()=>setIsSignup(!isSignup)}>{isSignup ? "Already have an account? Log in" : "New here? Create an account"}</button>
      {notice && <p className="notice">{notice}</p>}<p className="tiny">Virtual coins only. No deposits, withdrawals or cash prizes.</p>
    </section></main>
  );

  if (!profile) return <main className="center"><div className="spinner"/>Loading your profile…</main>;

  return <div className="app-shell">
    <header className="topbar"><div className="brand"><Grid3X3/> Lucky <span>Grid</span></div><div className="top-actions">
      <span className="coin-pill"><Wallet size={16}/> Main: {money(profile.balance)}</span><span className="coin-pill daily-pill"><Gift size={16}/> Daily: {money(profile.daily_balance)}</span>
      <button className="icon-button" title="Sign out" onClick={signOut}><LogOut size={18}/></button>
    </div></header>
    <nav className="tabs">
      <button className={tab==="play"?"active":""} onClick={()=>setTab("play")}><Grid3X3 size={16}/> Play</button>
      <button className={tab==="history"?"active":""} onClick={()=>setTab("history")}><History size={16}/> My activity</button>
      {profile.is_admin && <button className={tab==="admin"?"active":""} onClick={()=>setTab("admin")}><Shield size={16}/> Admin</button>}
    </nav>
    <main className="content">
      <section className="welcome-row"><div><p className="eyebrow">PLAYER DASHBOARD</p><h1>Welcome, {profile.username}</h1></div><button className="secondary" onClick={loadPlayerData}><RefreshCw size={16}/> Refresh</button></section>

      {tab==="play" && <>
        <div className="wallet-grid">
          <div className="wallet-card main-wallet"><span>Main balance</span><strong>{money(profile.balance)}</strong><small>Starting and admin coins</small></div>
          <div className="wallet-card daily-wallet"><span>Daily reward balance</span><strong>{money(profile.daily_balance)}</strong><small>Earn 100 after a qualifying bet each day</small></div>
        </div>
        <div className="stat-grid"><Stat label="Games recorded" value={history.length} icon={<History/>}/><Stat label="Wins / losses" value={`${wins} / ${losses}`} icon={<User/>}/><Stat label="Daily wallet" value={Number(profile.daily_balance) > 0 ? "Available" : "Empty"} icon={<Gift/>}/></div>
        <section className="panel game-panel">
          <div className="panel-heading"><div><p className="eyebrow">PICK ONE SQUARE</p><h2>Lucky Grid</h2></div><span className="tag">3 × 3</span></div>
          <div className="grid-board">{Array.from({length:9},(_,i)=><button key={i} className={`grid-cell ${chosen===i+1?"selected":""}`} onClick={()=>setChosen(i+1)} aria-label={`Choose box ${i+1}`}>{chosen===i+1?"✓":i+1}</button>)}</div>
          {Number(profile.daily_balance) <= 0 && <p className="unlock-note">Complete at least one bet of 300 or more using your main balance today to earn 100 daily coins. The bet counts whether you win or lose. You can qualify once each day, up to 700 coins per Monday–Sunday week.</p>}
          <div className="wallet-choice"><span>Choose wallet for this bet</span><div className="wallet-choice-buttons">
            <button className={walletChoice==="main"?"selected-wallet":""} onClick={()=>setWalletChoice("main")}>Main · {money(profile.balance)}</button>
            <button className={walletChoice==="daily"?"selected-wallet":""} disabled={Number(profile.daily_balance) <= 0} onClick={()=>setWalletChoice("daily")}>Daily · {money(profile.daily_balance)}{Number(profile.daily_balance) <= 0?" (empty)":""}</button>
          </div></div>
          <div className="bet-row"><label>Bet amount<input type="number" min="1" step="1" value={stake} onChange={e=>setStake(e.target.value)}/></label>
            <button className="primary play-button" onClick={play} disabled={busy || Number(stake)>(walletChoice==="main"?Number(profile.balance):Number(profile.daily_balance))}>{busy?"Processing…":"Play round"}</button></div>
          <div className="odds-panel">
            <h3>Reward odds and payouts</h3>
            <div className="odds-grid">
              <span>Small win · 2 boxes · 22.22%</span><strong>1.1×</strong>
              <span>Medium win · 1 box · 11.11%</span><strong>1.5×</strong>
              <span>Big win · 1 box · 11.11%</span><strong>3.05×</strong>
              <span>Loss · 5 boxes · 55.56%</span><strong>0×</strong>
            </div>
            <p className="tiny">Multipliers show total payout, including the stake. Theoretical long-run RTP is 75%; actual results vary. Fractional coin payouts are rounded down.</p>
          </div>
          {lastResult && <section className="last-result panel">
            <h3>Last round result</h3>
            <p>You selected box {lastResult.selected_box}: <strong>{({small:"Small win",medium:"Medium win",big:"Big win",loss:"Loss"})[lastResult.reward_type]}</strong></p>
            <div className="grid-board result-board">{(lastResult.reward_layout || []).map((label, i) => <div key={i} className={`grid-cell result-cell ${i + 1 === lastResult.selected_box ? "result-selected" : ""} reward-${label}`}><span>{i + 1}</span><small>{label === "small" ? "Small" : label === "medium" ? "Medium" : label === "big" ? "Big" : "Loss"}</small></div>)}</div>
            <p className="tiny">Selected box outcome is highlighted. Total payout: {money(lastResult.payout_amount)} coins · Net change: {Number(lastResult.net_change) > 0 ? "+" : ""}{money(lastResult.net_change)} coins.</p>
          </section>}
        </section>
        <section className="panel reward-panel"><div><Gift/><div><h3>Weekly daily rewards</h3><p className="muted">Earn 100 separate daily coins for each day you complete at least one 300-coin main-wallet bet. Rewards accumulate Monday–Sunday, up to 700 coins. Unspent daily coins expire when the next week is processed.</p></div></div><span className="tag">100 coins per qualifying day</span></section>
      </>}

      {tab==="history" && <>
        <section className="panel"><h2>Recent games</h2><DataTable rows={history} columns={[
          ["Date",r=>new Date(r.created_at).toLocaleString()], ["Wallet",r=>r.wallet_type==="daily"?"Daily":"Main"], ["Selected",r=>r.selected_box], ["Reward",r=>r.reward_type || (r.won?"Win":"Loss")], ["Payout",r=>r.payout_amount == null ? "—" : money(r.payout_amount)], ["Bet",r=>money(r.stake)], ["Net change",r=>`${r.net_change>0?"+":""}${money(r.net_change)}`]
        ]}/></section>
        <section className="panel"><h2>Coin transactions</h2><DataTable rows={transactions} columns={[["Date",r=>new Date(r.created_at).toLocaleString()],["Wallet",r=>r.wallet_type==="daily"?"Daily":"Main"],["Type",r=>r.kind],["Change",r=>`${r.amount>0?"+":""}${money(r.amount)}`],["Note",r=>r.note||"—"]]}/></section>
      </>}

      {tab==="admin" && profile.is_admin && <>
        <div className="stat-grid"><Stat label="Players loaded" value={users.length} icon={<User/>}/><Stat label="Recent bets loaded" value={adminGames.length} icon={<History/>}/><Stat label="Admin access" value="Enabled" icon={<Shield/>}/></div>
        <section className="panel"><h2>Starting coins for new players</h2><p className="muted">This setting affects new registrations only. Existing players' balances will not change.</p>
          <div className="inline-form"><label>Starting main coins<input type="number" min="0" step="1" value={startingCoins} onChange={e=>setStartingCoins(e.target.value)}/></label><button className="primary" disabled={busy} onClick={saveStartingCoins}>Save setting</button></div>
        </section>
        <section className="panel"><h2>Player coin management</h2><p className="muted">Enter a player's Auth UUID. Both actions affect the main balance only and are recorded in the transaction ledger.</p>
          <div className="admin-form-grid"><label>Player UUID<input value={targetUser} onChange={e=>setTargetUser(e.target.value)} placeholder="Paste player UUID"/></label>
            <label>Amount to add<input type="number" min="1" step="1" value={refillAmount} onChange={e=>setRefillAmount(e.target.value)}/></label><button className="primary" disabled={busy} onClick={refill}><PlusCircle size={16}/> Add main coins</button>
            <label>Amount to deduct<input type="number" min="1" step="1" value={deductAmount} onChange={e=>setDeductAmount(e.target.value)}/></label><label>Deduction reason<input value={deductNote} onChange={e=>setDeductNote(e.target.value)} maxLength="200"/></label><button className="danger-button" disabled={busy} onClick={deduct}><MinusCircle size={16}/> Deduct main coins</button>
          </div><p className="tiny">A deduction cannot make a player's main balance negative.</p>
        </section>
        <section className="panel"><h2>Players</h2><div className="table-wrap"><table><thead><tr><th>Username</th><th>Main</th><th>Daily</th><th>Daily unlocked</th><th>Joined</th><th>Profile</th></tr></thead><tbody>
          {users.map(u=><tr key={u.user_id}><td>{u.username}</td><td>{money(u.balance)}</td><td>{money(u.daily_balance)}</td><td>{Number(u.daily_balance) > 0 ? "Available" : "Empty"}</td><td>{new Date(u.created_at).toLocaleDateString()}</td><td><button className="small-button" onClick={()=>loadSelectedPlayerBets(u.user_id)}><Search size={14}/> View bets</button></td></tr>)}
        </tbody></table>{!users.length&&<p className="muted">No players found.</p>}</div></section>
        {selectedPlayer && <section className="panel"><div className="panel-heading"><div><p className="eyebrow">PLAYER PROFILE</p><h2>{selectedPlayer.username}</h2></div><span className="tag">{Number(selectedPlayer.daily_balance) > 0 ? "Daily available" : "Daily empty"}</span></div>
          <div className="wallet-grid"><div className="wallet-card main-wallet"><span>Main balance</span><strong>{money(selectedPlayer.balance)}</strong></div><div className="wallet-card daily-wallet"><span>Daily balance</span><strong>{money(selectedPlayer.daily_balance)}</strong></div></div>
          <h3>Betting history ({selectedPlayerBets.length} latest)</h3><DataTable rows={selectedPlayerBets} columns={[["Date",r=>new Date(r.created_at).toLocaleString()],["Wallet",r=>r.wallet_type==="daily"?"Daily":"Main"],["Stake",r=>money(r.stake)],["Selected",r=>r.selected_box],["Reward",r=>r.reward_type || (r.won?"Win":"Loss")],["Payout",r=>r.payout_amount == null ? "—" : money(r.payout_amount)],["Net",r=>`${r.net_change>0?"+":""}${money(r.net_change)}`]]}/>
        </section>}
        <section className="panel"><h2>Recent bets across all players</h2><DataTable rows={adminGames} columns={[["Date",r=>new Date(r.created_at).toLocaleString()],["Player UUID",r=>r.user_id],["Wallet",r=>r.wallet_type==="daily"?"Daily":"Main"],["Stake",r=>money(r.stake)],["Result",r=>r.won?"WIN":"LOSS"],["Net",r=>money(r.net_change)]]}/></section>
      </>}
      {notice && <p className="notice">{notice}</p>}
    </main>
    <footer>Lucky Grid · Virtual coins only · Results and balances are processed by the database.</footer>
  </div>;
}

function Stat({label,value,icon}) { return <section className="stat-card"><div className="stat-icon">{icon}</div><p>{label}</p><strong>{value}</strong></section>; }
function DataTable({rows,columns}) {
  if (!rows.length) return <p className="muted">No records yet.</p>;
  return <div className="table-wrap"><table><thead><tr>{columns.map(c=><th key={c[0]}>{c[0]}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={r.id||r.user_id||i}>{columns.map(c=><td key={c[0]}>{String(c[1](r)??"—")}</td>)}</tr>)}</tbody></table></div>;
}
function SetupScreen() { return <main className="auth-shell"><section className="auth-card"><div className="brand-mark"><Grid3X3 size={28}/></div><h1>Lucky <span>Grid</span></h1><h2>Supabase setup needed</h2><p className="muted">Copy <code>.env.example</code> to <code>.env.local</code> and add your Supabase Project URL and publishable/anon key, then restart the development server.</p><p className="tiny">Do not add your Supabase service-role key or database password to frontend environment variables.</p></section></main>; }

createRoot(document.getElementById("root")).render(<App/>);
