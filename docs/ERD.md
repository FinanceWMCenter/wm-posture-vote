# ERD — WM Posture Vote

> Versi desain: AL-0002.

```mermaid
erDiagram
    VOTE_SESSIONS ||--|{ VOTE_OPTIONS : "punya opsi"
    VOTE_SESSIONS ||--o{ VOTES : "menerima"
    VOTE_OPTIONS  ||--o{ VOTES : "dipilih di"
    VOTE_SESSIONS ||--o{ ADMIN_ACTIONS : "dicatat"

    VOTE_SESSIONS {
        uuid id PK
        text slug UK
        text title
        text question
        enum status "draft|open|closed"
        bool is_test
        int total_votes "dikelola trigger; publik"
        timestamptz created_at
        timestamptz updated_at
    }
    VOTE_OPTIONS {
        uuid id PK
        uuid session_id FK
        text key "bungkuk|belakang"
        text label
        text description
        int sort_order
    }
    VOTES {
        uuid id PK
        uuid session_id FK
        uuid option_id FK
        uuid voter_token "kode perangkat acak / uuid acak utk simulasi"
        bool is_simulated
        timestamptz created_at
    }
    ADMIN_CONFIG {
        int id PK "selalu 1"
        text passphrase_hash
    }
    ADMIN_ACTIONS {
        bigint id PK
        text action
        uuid session_id
        jsonb payload
        timestamptz created_at
    }
```

## Relasi & aturan kunci
- `votes (session_id, voter_token)` **unik** → 1 suara per perangkat per sesi.
- `votes (option_id, session_id)` FK komposit ke `vote_options (id, session_id)` → opsi harus milik sesi yang sama.
- `vote_sessions.total_votes` naik/turun otomatis lewat trigger per-statement pada `votes`. Kolom inilah satu-satunya angka live yang publik dan di-subscribe Realtime.
- Angka per opsi dihitung dari `votes` oleh `get_results` (hanya sesi `closed`) atau `admin_get_results`.
- `votes`, `admin_config`, `admin_actions` tidak bisa diakses langsung oleh `anon`/`authenticated`; hanya lewat fungsi RPC.

## Alur data
```mermaid
sequenceDiagram
    participant P as Peserta (vote.html)
    participant D as Postgres (RPC + trigger)
    participant R as Realtime
    participant L as Layar (live.html)
    participant A as Admin (admin.html)
    P->>P: ambil/buat kode perangkat (localStorage)
    P->>D: select sesi + opsi (cek status)
    P->>D: rpc cast_vote(slug, option, token)
    D->>D: cek sesi open, opsi valid, token belum dipakai
    D->>D: insert votes → trigger: total_votes +1
    D-->>P: {result: recorded | already_voted | not_open ...}
    D-->>R: UPDATE vote_sessions (total_votes)
    R-->>L: payload {status, total_votes}
    L->>L: tween total, pulse netral
    A->>D: rpc admin_set_status(closed)
    D-->>R: UPDATE vote_sessions (status=closed)
    R-->>L: status closed
    L->>D: rpc get_results(slug)
    L->>L: reveal persen, bar, pemenang
```
