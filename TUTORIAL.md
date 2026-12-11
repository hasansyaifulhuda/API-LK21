# Panduan Lengkap Pure API Bridge (`worker.js`) — Dari Nol Hingga Online

Proyek ini adalah **Pure Stateless API Bridge** dalam **1 file JavaScript (`worker.js`)** tanpa dependency luar (`npm install` tidak dibutuhkan). Anda tinggal mengedit konfigurasi di ba


gian atas `worker.js`, push ke GitHub, deploy gratis ke Cloudflare Workers, lalu sambungkan ke website UI / aplikasi mana pun.

---

## 1. Penjelasan Cara Kerja Pure API Bridge

API Bridge bertugas mengambil data HTML dari situs sumber asli, membersihkan iklan & memvalidasi server video yang aktif, lalu menyajikan data **JSON bersih** + proxy video HLS/embed kepada website UI Anda.

```
URL Target Asli (LK21 / Nontondrama)
        │  (scraping + anti-blokir + auto-filter server + Edge Cache)
        ▼
   GitHub Repo (worker.js)
        │  (auto deploy via Connect to Git)
        ▼
Cloudflare Workers (https://api.domainkamu.my.id)
        │  (CORS Origin Lock + JSON / Embed / Stream)
        ▼
Website UI / Client Anda (Next.js, React, HTML, PHP, Flutter, Android, dll.)
```

**Keunggulan arsitektur ini:**
- **0 Server/VPS berbayar:** berjalan gratis di Cloudflare Workers Free Tier (100.000 request/hari).
- **Edge Cache (`caches.default`):** `/api/home` di-cache 20 menit, `/api/catalog` 15 menit, `/api/search` & `/api/detail` 10 menit sehingga respons instan dan target tidak terkena limit.
- **Anti-Blokir & Auto-Filter Server:** otomatis mengikuti domain aktif terbaru, rotasi User-Agent, membuang server embed yang terblokir (`removedServers`), dan menyisakan server valid (`validServers`).
- **CORS Origin Lock:** hanya domain UI yang Anda daftarkan di `allowedOrigins` yang diizinkan mengambil JSON API.

---

## 2. Cara Mengatur Target & Domain Website Client (`worker.js`)

Buka file `worker.js`, lalu edit blok `CONFIG` di **baris 1–12**:

```js
const CONFIG = {
  targetBaseUrl: "https://tv13.lk21official.cc",
  fallbackDomains: ["https://tv.lk21official.dev", "https://lk21.de"],
  seriesBaseUrl: "https://tv1.nontondrama.vip",
  // Daftarkan domain website UI / clone yang boleh mengakses API ini
  allowedOrigins: [
    "http://localhost:3000",
    "https://domain-ui-kamu.my.id",
  ],
  // Kosongkan "" jika tidak pakai token tambahan
  bridgeToken: "",
};
```

### Penjelasan Masing-Masing Pengaturan
| Kunci | Fungsi | Contoh |
|---|---|---|
| `targetBaseUrl` | Domain sumber data utama | `"https://tv13.lk21official.cc"` |
| `fallbackDomains` | Daftar domain cadangan jika domain utama down/redirect | `["https://tv.lk21official.dev", "https://lk21.de"]` |
| `seriesBaseUrl` | Subdomain khusus serial/drakor | `"https://tv1.nontondrama.vip"` |
| `allowedOrigins` | Daftar domain website UI yang boleh mengakses API | `["http://localhost:3000", "https://nonton.domainkamu.my.id"]` |
| `bridgeToken` | Token pengaman ekstra (opsional) | `"rahasia123"` atau `""` |

### Penting: Wajib Daftarkan Domain Website UI!
- Setiap website frontend yang memanggil API Bridge (termasuk UI lokal di `http://localhost:3000` atau UI produksi di `https://nonton.domainkamu.my.id`) **harus** ditulis lengkap dengan protokol (`http://` atau `https://`) dan **tanpa tanda `/` di akhir** pada `allowedOrigins`.
- Jika domain pengakses tidak ada di `allowedOrigins`, Cloudflare Worker akan langsung menolak request dengan status **`403 Forbidden`** sehingga API Anda tidak bisa dicuri oleh website orang lain.

---

## 3. Cara Membuat Repository & Push ke GitHub dari Nol

Folder ini hanya berisi 2 file ringan (`worker.js` dan `TUTORIAL.md`) sehingga sangat cepat diunggah ke GitHub.

### Langkah 1: Buat Repository Baru di GitHub
1. Login ke [github.com](https://github.com) lalu klik tanda **`+`** di pojok kanan atas → **New repository**.
2. Isi **Repository name** (misal: `cineva-api-bridge`).
3. Pilih **Public** atau **Private** (Cloudflare Workers mendukung keduanya).
4. **Jangan** centang *Add a README file* agar repository benar-benar kosong, lalu klik **Create repository**.
5. Salin URL repository yang muncul (misal: `https://github.com/username-kamu/cineva-api-bridge.git`).

### Langkah 2: Push dari Terminal (Baris demi Baris)
Buka terminal di dalam folder proyek ini, lalu jalankan perintah berikut secara berurutan:

```bash
git init
git add worker.js TUTORIAL.md
git commit -m "init api bridge"
git branch -M main
git remote add origin https://github.com/username-kamu/cineva-api-bridge.git
git push -u origin main
```

*(Ganti `https://github.com/username-kamu/cineva-api-bridge.git` dengan URL repo GitHub milik Anda.)*

### Langkah 3: Cara Update Jika Ada Perubahan Kode
Setiap kali Anda mengubah domain target atau `allowedOrigins` di `worker.js`, cukup jalankan:

```bash
git add .
git commit -m "update config api bridge"
git push
```

---

## 4. Cara Deploy Gratis ke Cloudflare Workers dari Nol

Pilih salah satu dari dua cara berikut:

### Cara A: Otomatis via GitHub (Direkomendasikan)
Dengan cara ini, setiap Anda menjalankan `git push` ke GitHub, Cloudflare otomatis memperbarui API Anda.

1. Login ke [dash.cloudflare.com](https://dash.cloudflare.com).
2. Di menu sebelah kiri, pilih **Workers & Pages** (atau **Compute (Workers)** → **Workers & Pages**).
3. Klik **Create** → pilih tab **Workers** / **Import a repository (Connect to Git)**.
4. Hubungkan akun GitHub Anda, lalu pilih repository `cineva-api-bridge`.
5. Pada pengaturan Build / Deploy:
   - **Project / Worker name:** misal `api-bridge`
   - **Build command:** kosongkan (tidak butuh build)
   - **Deploy command / Entry point:** arahkan ke `worker.js` (jika diminta membuat `wrangler.jsonc` / konfigurasi otomatis oleh Cloudflare dashboard, pilih `worker.js` sebagai main file)
6. Klik **Save and Deploy**. Dalam beberapa detik Worker Anda aktif di URL bawaan `https://api-bridge.<subdomain-kamu>.workers.dev`.

### Cara B: Manual Copy-Paste (Tanpa GitHub)
1. Login ke [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages** → **Create**.
2. Klik **Create Worker** (Hello World template) → beri nama (misal `api-bridge`) → klik **Deploy**.
3. Setelah jadi, klik tombol **Edit code** di pojok kanan atas.
4. Hapus semua isi kode contoh di editor sebelah kiri, lalu **copy-paste seluruh isi file `worker.js`** ke dalamnya.
5. Klik tombol **Deploy** di pojok kanan atas.

---

## 5. Cara Memasang Custom Domain `.my.id` di Cloudflare Workers

Agar API terlihat profesional (misal `https://api.domainkamu.my.id`) dan tidak memakai domain `.workers.dev`:

### Syarat
Domain `.my.id` Anda **sudah ditambahkan ke Cloudflare** dan *Nameserver*-nya di registrar sudah diarahkan ke Nameserver Cloudflare (status domain **Active** di Dashboard Cloudflare).

### Langkah Pemasangan
1. Buka **Cloudflare Dashboard** → **Workers & Pages** → klik Worker Anda (`api-bridge`).
2. Masuk ke tab **Settings** → bagian **Domains & Routes**.
3. Klik tombol **+ Add** → pilih **Custom Domain**.
4. Ketik subdomain API yang diinginkan, misalnya:
   ```
   api.domainkamu.my.id
   ```
5. Klik **Add Custom Domain**. Cloudflare otomatis membuat DNS record dan menerbitkan sertifikat SSL (`https://`) dalam ±1–2 menit.
6. **Uji hasil deploy** dengan membuka URL berikut di browser:
   ```
   https://api.domainkamu.my.id/health
   ```
   Jika berhasil, browser akan menampilkan JSON `"ok": true` beserta daftar endpoint aktif.

---

## 6. Cara Menyambungkan API Bridge ke Website UI / Client Apa Pun

Gunakan base URL Worker Anda (misal `const API_BASE = "https://api.domainkamu.my.id"`).  
*(Jika Anda mengisi `CONFIG.bridgeToken`, kirimkan lewat header `"x-bridge-token": "TOKEN_KAMU"` atau query `&token=TOKEN_KAMU` pada `/api/embed`.)*

### Daftar Endpoint & Struktur JSON

#### 1. `GET /health` (atau `GET /`)
Mengecek status API aktif dan domain target yang sedang dipakai.
```json
{
  "ok": true,
  "service": "pure-lk21-api-bridge",
  "version": "1.2.0",
  "edgeCache": {
    "homeSeconds": 1200,
    "catalogSeconds": 900,
    "searchSeconds": 600,
    "detailSeconds": 600
  },
  "targetBaseUrl": "https://tv13.lk21official.cc",
  "seriesBaseUrl": "https://tv1.nontondrama.vip",
  "endpoints": [
    "GET /health",
    "GET /api/home",
    "GET /api/search?q=<query>&page=<num>",
    "GET /api/catalog?path=<path>&page=<num>",
    "GET /api/detail?url=<encoded_target_url>",
    "GET /api/embed?url=<encoded_embed_url>",
    "GET /api/stream?url=<encoded_m3u8_url>"
  ]
}
```

#### 2. `GET /api/home` *(Edge Cache: 20 menit)*
Mengambil film unggulan (`heroFeatured`), pool hero (`heroPool`), dan daftar baris kategori beranda (`categories`).
```json
{
  "targetUrl": "https://tv13.lk21official.cc",
  "scrapedAt": "2026-12-11T05:00:00.000Z",
  "heroFeatured": {
    "id": "a1b2c3d4",
    "title": "Contoh Judul Film",
    "poster": "https://poster.assetsy.de/...",
    "rating": "7.8",
    "quality": "BLURAY",
    "year": "2026",
    "genre": "Action",
    "targetUrl": "https://tv13.lk21official.cc/contoh-film-2026",
    "isSeries": false
  },
  "heroPool": [ ... ],
  "categories": [
    {
      "title": "Pilihan Unggulan",
      "items": [ ... ]
    }
  ]
}
```

#### 3. `GET /api/search?q=<query>&page=<num>` *(Edge Cache: 10 menit)*
Pencarian real-time ke film dan series sekaligus.
```json
{
  "query": "avatar",
  "page": 1,
  "totalPages": 3,
  "hasNextPage": true,
  "results": [
    {
      "id": "9f8e7d6c",
      "title": "Avatar",
      "poster": "https://poster.assetsy.de/...",
      "rating": "7.9",
      "quality": "BLURAY",
      "year": "2009",
      "genre": "Film",
      "targetUrl": "https://tv13.lk21official.cc/avatar-2009",
      "isSeries": false
    }
  ]
}
```

#### 4. `GET /api/catalog?path=<path>&page=<num>` *(Edge Cache: 15 menit)*
Mengambil daftar berdasarkan kategori, genre, negara, tahun, atau serial:
- Contoh `path`: `/latest`, `/populer`, `/rating`, `/nontondrama`, `/genre/action`, `/genre/horror`, `/genre/anime`, `/country/south-korea`, `/country/japan`, `/year/2026`.
```json
{
  "path": "/genre/action",
  "page": 1,
  "hasNextPage": true,
  "items": [ ... ]
}
```

#### 5. `GET /api/detail?url=<encoded_target_url>` *(Edge Cache: 10 menit)*
Menembus redirect halaman target, mengambil sinopsis, daftar episode (jika series), judul terkait (`related`), serta menyaring server video yang valid (`validServers`).
```json
{
  "url": "https://tv13.lk21official.cc/contoh-film-2026",
  "finalUrl": "https://tv13.lk21official.cc/contoh-film-2026",
  "title": "Contoh Judul Film",
  "poster": "https://poster.assetsy.de/...",
  "synopsis": "Sinopsis lengkap film...",
  "meta": ["Action", "2026", "USA"],
  "iframeSrc": "https://videonode.de/iframe3/p2p/...",
  "validServers": [
    {
      "label": "P2P",
      "url": "https://videonode.de/iframe3/p2p/...",
      "resolvedUrl": "https://playcdn.de/...",
      "mode": "bridge-hls",
      "valid": true
    }
  ],
  "removedServers": [],
  "episodes": [],
  "related": [ ... ]
}
```

#### 6. `GET /api/embed?url=<encoded_embed_url>` *(Live Proxy)*
Mengembalikan halaman HTML pemutar video bersih (HLS.js / iframe proxy dengan `Referer` target asli dan tanpa header pemblokir `X-Frame-Options`). Cocok langsung dipasang di atribut `src` milik tag `<iframe>`.

#### 7. `GET /api/stream?url=<encoded_m3u8_url>&ref=<encoded_referer>` *(Live Proxy)*
Mem-proxy playlist `.m3u8` dan segmen video `.ts` dengan header CORS penuh (`Access-Control-Allow-Origin: *`).

---

### Contoh Kode `fetch()` Siap Pakai (JavaScript / Next.js / React / HTML)

```js
const API_BASE = "https://api.domainkamu.my.id";
const BRIDGE_TOKEN = ""; // Isi hanya jika CONFIG.bridgeToken di worker.js diisi

async function callBridge(endpoint) {
  const headers = {};
  if (BRIDGE_TOKEN) headers["x-bridge-token"] = BRIDGE_TOKEN;

  const res = await fetch(`${API_BASE}${endpoint}`, { headers });
  if (!res.ok) throw new Error(`API Error HTTP ${res.status}`);
  return res.json();
}

// 1. Ambil katalog beranda
const home = await callBridge("/api/home");
console.log("Hero:", home.heroFeatured);
console.log("Kategori:", home.categories);

// 2. Cari film / series
const search = await callBridge(`/api/search?q=${encodeURIComponent("avengers")}&page=1`);
console.log("Hasil cari:", search.results);

// 3. Ambil katalog genre / tahun / terbaru
const actionList = await callBridge(`/api/catalog?path=${encodeURIComponent("/genre/action")}&page=1`);
console.log("Film Action:", actionList.items);

// 4. Ambil detail film, episode & daftar server valid
const filmUrl = home.heroFeatured.targetUrl;
const detail = await callBridge(`/api/detail?url=${encodeURIComponent(filmUrl)}`);
console.log("Server Valid:", detail.validServers);

// 5. Pasang video player ke <iframe>
const server = detail.validServers[0];
const tokenQuery = BRIDGE_TOKEN ? `&token=${encodeURIComponent(BRIDGE_TOKEN)}` : "";
const iframeSrc =
  server.mode === "direct-iframe" && server.resolvedUrl
    ? server.resolvedUrl
    : `${API_BASE}/api/embed?url=${encodeURIComponent(server.url)}${tokenQuery}`;

// Contoh tempel ke elemen <iframe id="player">
document.getElementById("player").src = iframeSrc;
```
