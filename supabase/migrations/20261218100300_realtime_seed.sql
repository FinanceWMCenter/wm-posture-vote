-- 0004 — realtime & seed
-- Sumber: docs/Migration.md (AL-0002). Append-only: jangan edit setelah dijalankan.

alter publication supabase_realtime add table public.vote_sessions;

with s as (
  insert into public.vote_sessions(slug, title, question, status, is_test)
  values
    ('wm-posture-test', 'WM Posture Vote (TEST)', '{{PERTANYAAN_VOTING}}', 'open',  true),
    ('wm-posture-live', 'WM Posture Vote',        '{{PERTANYAAN_VOTING}}', 'draft', false)
  returning id
)
insert into public.vote_options(session_id, key, label, sort_order)
select s.id, o.key, o.label, o.ord
from s
cross join (values
  ('bungkuk',  'Saat badan membungkuk',          1),
  ('belakang', 'Saat badan condong ke belakang', 2)
) as o(key, label, ord);
