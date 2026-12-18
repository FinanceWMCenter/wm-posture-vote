-- 0007 — hasil per opsi hanya untuk admin (AL-0019/AL-0020).
-- Konsep baru: tidak ada reveal publik; layar besar & HP hanya menampilkan jumlah pemilih (total_votes).
-- get_results tidak lagi bisa dipanggil publik (juga saat sesi closed). Fungsi dipertahankan agar rollback mudah.
revoke execute on function public.get_results(text) from anon, authenticated;
