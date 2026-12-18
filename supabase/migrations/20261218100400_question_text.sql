-- 0005 — teks pertanyaan voting (materi dari user, AL-0010 / AL-0013)
-- Sumber: docs/Migration.md. Append-only: jangan edit setelah dijalankan.
-- Hanya mengganti placeholder; bila teks sudah diubah manual, baris itu tidak disentuh.

update public.vote_sessions
set question = 'Kapan punggungmu paling sering terasa pegal?'
where slug in ('wm-posture-test', 'wm-posture-live')
  and question = '{{PERTANYAAN_VOTING}}';
