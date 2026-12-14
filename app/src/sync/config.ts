/**
 * Supabase project for accounts and sync.
 *
 * The URL and the publishable key are meant to ship inside the app: every
 * request is still checked by the row level security rules in
 * supabase/migrations/. Never put the secret (service_role) key here.
 * Both can be overridden with EXPO_PUBLIC_SUPABASE_URL and
 * EXPO_PUBLIC_SUPABASE_KEY, for example to point at a test project.
 */
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://bxqhfqoktvmlvliarvls.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_KEY || 'sb_publishable_y0dujw1oAfN-Qx1JtsiLyQ_reLbtEt3';
