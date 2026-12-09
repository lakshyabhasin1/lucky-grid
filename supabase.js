import { createClient } from "@supabase/supabase-js";

// Vite exposes only variables prefixed with VITE_ to browser code.
// The Supabase publishable/anon key is designed to be public; RLS protects data.
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isConfigured = Boolean(url && key && !url.includes("YOUR_PROJECT_ID"));
export const supabase = isConfigured ? createClient(url, key) : null;
