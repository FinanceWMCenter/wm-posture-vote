-- 0003 — RLS, policy, grant
-- Sumber: docs/Migration.md (AL-0002). Append-only: jangan edit setelah dijalankan.

alter table public.vote_sessions enable row level security;
alter table public.vote_options  enable row level security;
alter table public.votes         enable row level security;
alter table public.admin_config  enable row level security;
alter table public.admin_actions enable row level security;

revoke all on public.vote_sessions, public.vote_options, public.votes,
              public.admin_config, public.admin_actions
  from anon, authenticated;

-- pengaman bila "Grant API access to new tables automatically" dimatikan (idempoten)
grant usage on schema public to anon, authenticated;
grant select on public.vote_sessions, public.vote_options to anon, authenticated;

create policy sessions_read on public.vote_sessions for select to anon, authenticated using (true);
create policy options_read  on public.vote_options  for select to anon, authenticated using (true);
-- votes, admin_config, admin_actions: tanpa grant & tanpa policy → tertutup.

-- fungsi internal: tutup total (Supabase memberi EXECUTE default ke anon/authenticated)
revoke execute on function public.fn_admin_check(text)  from public, anon, authenticated;
revoke execute on function public.fn_votes_total_ins()  from public, anon, authenticated;
revoke execute on function public.fn_votes_total_del()  from public, anon, authenticated;

-- RPC publik & admin: hanya role aplikasi
revoke execute on function public.cast_vote(text, text, uuid)                       from public;
revoke execute on function public.get_results(text)                                 from public;
revoke execute on function public.admin_login_check(text)                           from public;
revoke execute on function public.admin_set_status(text, uuid, public.session_status) from public;
revoke execute on function public.admin_reset_session(text, uuid)                   from public;
revoke execute on function public.admin_simulate_votes(text, uuid, text, int)       from public;
revoke execute on function public.admin_get_results(text, uuid)                     from public;

grant execute on function public.cast_vote(text, text, uuid)                        to anon, authenticated;
grant execute on function public.get_results(text)                                  to anon, authenticated;
grant execute on function public.admin_login_check(text)                            to anon, authenticated;
grant execute on function public.admin_set_status(text, uuid, public.session_status) to anon, authenticated;
grant execute on function public.admin_reset_session(text, uuid)                    to anon, authenticated;
grant execute on function public.admin_simulate_votes(text, uuid, text, int)        to anon, authenticated;
grant execute on function public.admin_get_results(text, uuid)                      to anon, authenticated;
