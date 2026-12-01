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

`docker-compose.server.yml` menjalankan seluruh sistem di satu server: pipeline Delta Lake, API, dan portal. Pengguna hanya mengakses portal. API berada di jaringan internal Docker.

```text
Browser → Nginx server (opsional) → web: Nginx + portal :8080 → api: FastAPI :8000 → volume Delta Lake
                                                                  ↑
                                     pipeline: Spark, dijalankan saat memperbarui data
```

| Service | Isi | Kapan berjalan |
| --- | --- | --- |
| `pipeline` | Spark + Delta Lake dari repo `PABD-databrick-kel2` | Hanya saat membangun ulang tabel, lalu berhenti |
| `api` | FastAPI serving dengan endpoint `/api/v1` | Terus-menerus |
| `web` | Portal Gempa NTT (Astro statis + Nginx) | Terus-menerus |

### Kebutuhan server

- Docker Engine atau Docker Desktop dengan Compose v2. Pemasangan biasanya memerlukan hak admin.
- RAM minimal 8 GB (pipeline dibatasi 4 GB) dan ruang disk kosong sekitar 10 GB untuk image Docker.
- Akses internet saat setup ke Docker Hub, npm, PyPI, Maven Central (`repo1.maven.org`), serta USGS dan BMKG untuk data.
- Komputer tidak di-reset otomatis (Deep Freeze dan sejenisnya), karena tabel Delta disimpan di volume Docker.

### Langkah deploy

1. Letakkan kedua repo berdampingan dalam satu folder.

   ```sh
   git clone <url-repo-Gempa-NTT> Gempa-NTT
   git clone https://github.com/Sintasitinuriah/PABD-databrick-kel2.git
   ```

   Repo `PABD-databrick-kel2` harus sudah memuat adapter `/api/v1`, yaitu `serving/app/public_api.py`. Jika lokasinya berbeda, isi `PABD_DIR` pada `.env` dengan path repo tersebut.

2. Buat `.env` di folder `Gempa-NTT`. Contoh untuk server Lab SKJ di balik Nginx:

   ```dotenv
   SITE_PREFIX=/pabd-kel2
   WEB_BIND=127.0.0.1
   WEB_PORT=8080
   ```

   Kosongkan `SITE_PREFIX` jika portal dibuka langsung di root, misalnya `http://<ip-server>:8080/`. Untuk akses langsung dari komputer lain tanpa Nginx, gunakan `WEB_BIND=0.0.0.0` lalu buka port tersebut di firewall. `API_UPSTREAM` tidak perlu diisi karena compose ini sudah mengarahkannya ke service `api`.

3. Bangun tabel Delta. Jika `data/usgs_indonesia.csv` belum ada, data diunduh lebih dahulu. Proses pertama memakan beberapa menit karena mengunduh image Spark, library Delta, dan katalog USGS 2000–2026.

   ```sh
   docker compose -f docker-compose.server.yml --profile pipeline run --rm pipeline
   ```

   Proses berhasil jika log diakhiri `GERBANG M3: LULUS`.

4. Jalankan API dan portal.

   ```sh
   docker compose -f docker-compose.server.yml up -d --build
   docker compose -f docker-compose.server.yml ps
   ```

   Tunggu hingga `api` dan `web` berstatus `healthy`. Buka `http://localhost:8080/pabd-kel2/`, atau `http://localhost:8080/` bila `SITE_PREFIX` kosong. Keterangan sumber data di halaman Data harus menyebut Delta Lake.

5. Opsional: sambungkan Nginx server. Salin blok dari [deploy/nginx-host.conf.example](deploy/nginx-host.conf.example) ke konfigurasi Nginx server, lalu jalankan `sudo nginx -t && sudo systemctl reload nginx`. Blok ini menggantikan contoh lama di `PABD-databrick-kel2/serving/nginx.pabd-kel2.conf` karena keduanya memakai subpath `/pabd-kel2/`.

### Memperbarui data

Jalankan ulang pipeline. API membaca versi tabel terbaru secara otomatis tanpa restart.

```sh
# Bangun ulang tabel dari berkas data yang ada
docker compose -f docker-compose.server.yml --profile pipeline run --rm pipeline

# Unduh ulang feed BMKG dan katalog USGS, lalu bangun ulang tabel
docker compose -f docker-compose.server.yml --profile pipeline run --rm -e REFRESH_DATA=1 pipeline
```

Untuk pembaruan harian di server Linux, tambahkan baris berikut ke `crontab -e`. Sesuaikan path folder.

```cron
0 2 * * * cd /path/ke/Gempa-NTT && docker compose -f docker-compose.server.yml --profile pipeline run --rm -e REFRESH_DATA=1 pipeline >> pipeline.log 2>&1
```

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
