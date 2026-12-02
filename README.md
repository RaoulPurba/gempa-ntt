# Gempa NTT

Portal pemantauan gempa bumi di Nusa Tenggara Timur dan Indonesia. Portal menyediakan peta, katalog, grafik, indikasi awal BMKG, publikasi, dan rekap wilayah. Antarmuka tersedia dalam tema gelap dan terang.

## Jalankan dari ZIP

1. Pasang dan nyalakan Docker dengan Compose v2. Build pertama memerlukan internet untuk mengunduh image dan dependensi.
2. Ekstrak `Gempa-NTT.zip`. Buka terminal di folder `Gempa-NTT` yang berisi `docker-compose.yml`.
3. Jalankan perintah berikut.

   ```sh
   docker compose version
   docker compose up -d --build web
   ```

4. Buka [Mode demo](http://localhost:8080/?mode=demo) untuk mencoba katalog, grafik, ekspor CSV, serta rekap wilayah tanpa backend. Untuk beralih ke data publik, buka [Gempa NTT](http://localhost:8080/) atau klik **Kembali ke data publik**. Klik ikon matahari atau bulan di bagian atas untuk mengganti tema.

Periksa status container dengan `docker compose ps` atau buka [health check](http://localhost:8080/healthz). Untuk melihat log atau menghentikan website, jalankan perintah yang sesuai dari folder yang sama.

```sh
docker compose logs --tail=50 web
docker compose down
```

| Tampilan | Data yang digunakan |
| --- | --- |
| Publik | API Gempa NTT versi 1. Angka dampak hanya tampil ketika laporan berstatus terverifikasi. |
| Cadangan | Feed terkini BMKG pada Beranda, Peta, dan Indikasi Awal saat API utama belum terhubung atau bermasalah. |
| Demo | Data simulasi lokal bertanggal Maret 2026, dengan label **Simulasi** pada halaman dan CSV. Peta dasar memerlukan internet. |

## Pengembangan

Jalankan Astro dengan hot reload untuk perubahan di `src/` dan `public/`, lalu buka [server development](http://localhost:4321/).

```sh
docker compose up --build dev
```

Tekan **Ctrl+C** untuk menghentikan server development. Bangun ulang image setelah mengubah dependensi. Docker memakai `package-lock.json` untuk instalasi yang konsisten.

## Hubungkan API

Buat berkas `.env` di samping `docker-compose.yml`. Ganti domain contoh dengan URL backend yang bisa dijangkau dari dalam container. Isi URL tanpa garis miring penutup atau akhiran `/api/v1`. Jika backend berjalan di komputer yang sama, gunakan misalnya `http://host.docker.internal:8000` dan pastikan port backend dapat diakses dari jaringan Docker. Untuk serving FastAPI dari repo `PABD-databrick-kel2` yang dijalankan di laptop, isinya `API_UPSTREAM=http://host.docker.internal:8082`.

```dotenv
API_UPSTREAM=https://api.example.org
```

Jalankan ulang dengan `docker compose up -d --build web`. Frontend meneruskan request `/api/v1/…` dan parameter filter ke backend. Katalog historis, statistik, dan rekap Gold di mode publik memakai API utama.

| Opsi `.env` | Kegunaan |
| --- | --- |
| `WEB_PORT=8081` | Gunakan `http://localhost:8081/` jika port 8080 sudah terpakai. |
| `DEV_PORT=4322` | Gunakan `http://localhost:4322/` jika port 4321 sudah terpakai. |
| `SITE_PREFIX=/pabd-kel2` | Bangun portal di `http://localhost:8080/pabd-kel2/` untuk deployment melalui subpath Lab SKJ. |
| `WEB_BIND=127.0.0.1` | Alamat bind bawaan. Sesuaikan dengan konfigurasi server deployment. |

Untuk Lab SKJ, pertahankan `/pabd-kel2/` saat reverse proxy meneruskan request. Pada blok `location /pabd-kel2/`, gunakan `proxy_pass http://127.0.0.1:8080;` tanpa garis miring setelah port. Service `web` memakai build statis Astro yang disajikan oleh Nginx.

## Deploy di server

`docker-compose.server.yml` menjalankan seluruh sistem di satu server: pipeline Delta Lake, API, dan portal. Pengguna hanya mengakses portal. API berada di jaringan internal Docker. Panduan langkah demi langkah dari persiapan repo sampai pemecahan masalah ada di [DEPLOY.md](DEPLOY.md).

```text
Browser → Nginx server (opsional) → web: Nginx + portal :8081 → api: FastAPI :8000 → volume Delta Lake
                                                                  ↑
                                     pipeline: Spark, otomatis saat tabel belum ada
```

| Service | Isi | Kapan berjalan |
| --- | --- | --- |
| `pipeline` | Spark + Delta Lake dari repo `PABD-databrick-kel2` | Otomatis saat build pertama, lalu berhenti |
| `api` | FastAPI serving dengan endpoint `/api/v1` | Terus-menerus |
| `web` | Portal Gempa NTT (Astro statis + Nginx) | Terus-menerus |

### Kebutuhan server

- Docker Engine atau Docker Desktop dengan Compose v2. Pemasangan biasanya memerlukan hak admin.
- RAM minimal 8 GB (pipeline dibatasi 4 GB) dan ruang disk kosong sekitar 10 GB untuk image Docker.
- Akses internet saat setup ke Docker Hub, npm, PyPI, Maven Central (`repo1.maven.org`), serta USGS dan BMKG untuk data.
- Komputer tidak di-reset otomatis (Deep Freeze dan sejenisnya), karena tabel Delta disimpan di volume Docker.

### Langkah deploy

Di server, cukup isi `.env` lalu jalankan build. Pipeline Delta Lake berjalan otomatis saat tabel belum ada, dan dilewati pada build berikutnya.

1. Letakkan kedua repo berdampingan dalam satu folder.

   ```sh
   git clone <url-repo-Gempa-NTT> Gempa-NTT
   git clone https://github.com/Sintasitinuriah/PABD-databrick-kel2.git
   ```

   Repo `PABD-databrick-kel2` harus sudah memuat adapter `/api/v1`, yaitu `serving/app/public_api.py`. Jika lokasinya berbeda, isi `PABD_DIR` pada `.env`.

2. Salin contoh `.env`: `cp deploy/server.env.example .env` (Linux) atau `copy deploy\server.env.example .env` (Windows). Isi bawaannya membuka portal di port 8081 untuk seluruh jaringan. Untuk server di balik Nginx dengan subpath, isi `SITE_PREFIX=/pabd-kel2` dan `WEB_BIND=127.0.0.1`. `API_UPSTREAM` tidak perlu diisi.

3. Build dan jalankan.

   ```sh
   # Linux
   docker compose -f docker-compose.server.yml up -d --build
   ```

   ```cmd
   :: Windows, termasuk lewat SSH
   deploy\deploy-server.cmd
   ```

   Skrip Windows juga mengatur Docker agar tidak memakai Windows Credential Manager. Tanpa itu, Docker yang dijalankan lewat SSH gagal dengan pesan `A specified logon session does not exist`. Build pertama bisa memakan 10–20 menit.

4. Tunggu hingga `api` dan `web` berstatus `healthy` di `docker compose -f docker-compose.server.yml ps`, lalu buka `http://<ip-server>:8081/`. Keterangan sumber data di halaman Data harus menyebut Delta Lake.

5. Opsional: sambungkan Nginx server dengan blok dari [deploy/nginx-host.conf.example](deploy/nginx-host.conf.example). Blok ini menggantikan contoh lama di `PABD-databrick-kel2/serving/nginx.pabd-kel2.conf` karena keduanya memakai subpath `/pabd-kel2/`.

### Memperbarui data

API membaca versi tabel terbaru secara otomatis tanpa restart.

```sh
# Bangun ulang tabel dari berkas data yang ada
docker compose -f docker-compose.server.yml run --rm -e REBUILD_TABLES=1 pipeline

# Unduh ulang feed BMKG dan katalog USGS, lalu bangun ulang tabel
docker compose -f docker-compose.server.yml run --rm -e REFRESH_DATA=1 pipeline
```

Contoh jadwal harian dengan `cron` dan cara menjalankan perintah ini lewat SSH di Windows ada di [DEPLOY.md](DEPLOY.md).

Pipeline juga menulis ulang berkas `bukti/M3_*` dan `data/MANIFEST.json` di repo PABD. Jalankan `git checkout -- bukti/ data/MANIFEST.json` di repo tersebut jika bukti praktikum versi lama ingin dipertahankan.

### Perintah operasional

```sh
docker compose -f docker-compose.server.yml logs --tail=50 api web
docker compose -f docker-compose.server.yml restart api
docker compose -f docker-compose.server.yml down
```

`down` tidak menghapus tabel Delta. Tambahkan `-v` hanya jika volume Delta, cache Maven, dan log kunjungan memang ingin dihapus.

Catatan data: laporan lapangan dan populasi wilayah di repo PABD masih sintetis. Karena itu halaman Dampak versi publik hanya menampilkan daftar wilayah dan jumlah gempa.

## Kontrak API dan pengujian

[Spesifikasi OpenAPI](docs/openapi.json) berisi endpoint, filter, skema, dan contoh respons untuk tim backend. API memakai UTC untuk waktu kejadian, ID yang stabil, serta metadata sumber dan pembaruan. Tanggal filter mengikuti WITA untuk NTT dan WIB untuk Indonesia. Rekap publik memakai agregat tanpa identitas pelapor.

```sh
docker compose build dev
docker compose run --rm dev npm test
```

Jika skema berubah, regenerasi spesifikasi dengan perintah berikut.

```sh
docker compose run --rm -v ./docs:/app/docs dev npm run contract
```
