import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

const missing = [
  !url && "VITE_SUPABASE_URL",
  !anonKey && "VITE_SUPABASE_ANON_KEY",
].filter((value): value is string => Boolean(value));

if (missing.length > 0) {
  throw new Error(`Supabase is not configured. Add ${missing.join(" and ")} to client/.env.`);
}

export const supabase = createClient(url, anonKey);
