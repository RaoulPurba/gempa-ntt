# Panduan Deploy Gempa NTT ke Server

Panduan ini menjelaskan proses dari awal sampai portal Gempa NTT berjalan di server dengan data dari Delta Lake. Ikuti tahapnya secara berurutan.

## Gambaran sistem

Sistem terdiri atas dua repo yang bekerja bersama.

| Repo | Isi | Peran saat deploy |
| --- | --- | --- |
| `Gempa-NTT` | Portal website (Astro + Nginx) dan `docker-compose.server.yml` | Pusat perintah deploy |
| `PABD-databrick-kel2` | Pipeline Medallion (Spark + Delta Lake) dan API FastAPI `/api/v1` | Sumber data dan backend |

Alur data di server:

```text
Browser
  → Nginx server (opsional, untuk subpath /pabd-kel2/)
  → web: portal Gempa NTT, port 8080
  → api: FastAPI, hanya di jaringan internal Docker
  → volume Delta Lake
      ↑
  pipeline: Spark, hanya berjalan saat membangun atau memperbarui tabel
```

Ringkasan tahap:

1. Siapkan kedua repo di GitHub (dari laptop).
2. Siapkan server.
3. Clone kedua repo di server.
4. Atur `.env`.
5. Build dan jalankan (satu perintah).
6. Periksa hasilnya.
7. Sambungkan ke Nginx server (opsional).
8. Atur pembaruan data dan kode.

Di server, pekerjaan yang benar-benar perlu dilakukan hanya **mengisi `.env`** dan **menjalankan build** (Tahap 4 dan 5). Pipeline Delta Lake ikut berjalan otomatis saat build pertama.

---

## Tahap 1. Siapkan kedua repo di GitHub

Tahap ini dikerjakan di laptop. Server nanti mengambil kode dari GitHub, jadi semua perubahan harus sudah di-push.

### 1a. Repo Gempa-NTT

Jalankan di PowerShell, dari folder `Gempa-NTT`:

```powershell
git init
git add .
git status
```

Pastikan `.env` dan `node_modules` tidak muncul di daftar `git status`. Setelah itu:

```powershell
git commit -m "Portal Gempa NTT dengan deploy server"
gh auth login
gh repo create gempa-ntt --private --source . --push
```

Jika repo sudah dibuat sebelumnya, cukup jalankan `git add .`, `git commit -m "..."`, lalu `git push`.

### 1b. Repo PABD-databrick-kel2

Repo ini harus memuat adapter `/api/v1`. Ekstrak `PABD-databrick-kel2-api-v1.zip` ke folder `PABD-databrick-kel2`, lalu commit **hanya** file yang diperlukan. Jangan ikutkan `bukti/` yang berubah setelah pipeline dijalankan di laptop.

```powershell
cd ..\PABD-databrick-kel2
git add serving/app/public_api.py serving/app/main.py serving/tests/test_public_api.py README.md lokal/ivysettings.xml
git commit -m "Tambah API /api/v1 untuk portal Gempa NTT dan perbaiki mirror Maven"
```

Lalu pilih salah satu cara push.

**Pilihan A: push ke repo kelompok.** Kamu harus sudah menjadi *collaborator* di repo Sinta.

```powershell
git push origin main
```

**Pilihan B: push ke fork milikmu.** Gunakan cara ini jika tidak punya akses tulis ke repo Sinta.

```powershell
gh repo fork --remote --remote-name fork
git push fork main
```

Catat URL repo yang dipakai. Tahap 3 membutuhkannya.

---

## Tahap 2. Siapkan server

### Kebutuhan minimum

| Kebutuhan | Keterangan |
| --- | --- |
| Sistem operasi | Linux (misalnya Ubuntu 22.04/24.04) disarankan. Windows dengan Docker Desktop juga bisa. |
| RAM | Minimal 8 GB. Pipeline Spark memakai sampai 4 GB. |
| Disk | Minimal 10 GB kosong untuk image Docker, library, dan data. |
| Hak akses | Akun dengan `sudo` atau admin untuk memasang Docker. |
| Internet | Diperlukan saat setup: Docker Hub, npm, PyPI, Maven Central (`repo1.maven.org`), USGS, dan BMKG. |
| Penyimpanan | Tidak di-reset otomatis (tanpa Deep Freeze). Tabel Delta disimpan di volume Docker. |

### Pasang Docker (Linux)

```sh
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
```

Logout lalu login lagi supaya grup `docker` aktif. Setelah itu periksa:

```sh
docker version
docker compose version
git --version
```

Ketiga perintah harus menampilkan versi tanpa error. Jika `git` belum ada, pasang dengan `sudo apt install -y git`.

Di Windows, pasang Docker Desktop dan Git for Windows, lalu jalankan perintah di tahap berikutnya dari PowerShell.

### Cek akses jaringan

```sh
curl -sI https://repo1.maven.org/maven2/ | head -1
curl -sI https://registry-1.docker.io/v2/ | head -1
```

Keduanya harus menampilkan baris `HTTP/...`. Jika perintah pertama gagal, jaringan memblokir Maven Central. Baca bagian "Mengatasi masalah".

---

## Tahap 3. Clone kedua repo di server

Kedua repo **harus bersebelahan** dalam satu folder.

Di server Windows, letakkan folder di luar folder profil pengguna, misalnya `C:\gempa`, lalu beri akses ke grup Users. Docker Desktop sering dijalankan oleh akun lain (misalnya akun admin lab), dan akun itu tidak bisa membuka isi `C:\Users\<nama-akun>\`.

```cmd
mkdir C:\gempa
icacls C:\gempa /grant *S-1-5-32-545:(OI)(CI)M /T
cd C:\gempa
```

`*S-1-5-32-545` adalah grup Users bawaan Windows, dan perintah ini juga berlaku di Windows berbahasa Indonesia. Setelah itu jalankan `git clone` seperti di bawah dari folder `C:\gempa`.

```sh
mkdir -p ~/gempa && cd ~/gempa
git clone https://github.com/USERNAME/gempa-ntt.git Gempa-NTT
git clone https://github.com/Sintasitinuriah/PABD-databrick-kel2.git
```

Ganti `USERNAME` dengan username GitHub-mu. Jika memakai fork (Pilihan B), ganti URL kedua dengan `https://github.com/USERNAME/PABD-databrick-kel2.git`. Untuk repo private, `git clone` akan meminta login. Jalankan `gh auth login` di server terlebih dahulu atau gunakan *personal access token*.

Struktur yang benar:

```text
~/gempa/
├── Gempa-NTT/
│   ├── docker-compose.server.yml
│   └── deploy/
└── PABD-databrick-kel2/
    ├── lokal/
    └── serving/app/public_api.py   ← wajib ada
```

Pastikan adapter API sudah ikut:

```sh
ls PABD-databrick-kel2/serving/app/public_api.py
```

---

## Tahap 4. Atur `.env`

Salin contoh `.env` yang sudah disediakan, lalu sesuaikan bila perlu:

```sh
# Linux
cd ~/gempa/Gempa-NTT
cp deploy/server.env.example .env
```

```cmd
:: Windows
cd "C:\path\ke\gempa\Gempa-NTT"
copy deploy\server.env.example .env
```

Isi bawaannya membuka portal langsung di port **8081** untuk seluruh jaringan (`WEB_BIND=0.0.0.0`, `WEB_PORT=8081`, `SITE_PREFIX` kosong). Di Windows, skrip pada Tahap 5 membuat `.env` ini otomatis bila belum ada.

Pilih isi sesuai cara portal akan dibuka.

**Di balik Nginx server, dengan subpath `/pabd-kel2/` (Lab SKJ):**

```dotenv
SITE_PREFIX=/pabd-kel2
WEB_BIND=127.0.0.1
WEB_PORT=8080
```

**Dibuka langsung lewat IP server, tanpa Nginx (isi bawaan):**

```dotenv
SITE_PREFIX=
WEB_BIND=0.0.0.0
WEB_PORT=8081
```

Untuk pilihan kedua, buka port di firewall. Di Linux: `sudo ufw allow 8081/tcp`. Di Windows, skrip Tahap 5 mencoba membukanya otomatis bila dijalankan dengan hak admin.

| Variabel | Arti |
| --- | --- |
| `SITE_PREFIX` | Subpath website. Kosongkan jika website ada di root. |
| `WEB_BIND` | `127.0.0.1` hanya untuk server itu sendiri. `0.0.0.0` untuk semua jaringan. |
| `WEB_PORT` | Port portal di server. |
| `PABD_DIR` | Opsional. Path repo PABD jika tidak berada di `../PABD-databrick-kel2`. |

`API_UPSTREAM` tidak perlu diisi. Compose server sudah mengarahkannya ke service `api`.

---

## Tahap 5. Build dan jalankan

### Server Windows (termasuk lewat SSH)

```cmd
cd "C:\path\ke\gempa\Gempa-NTT"
deploy\deploy-server.cmd
```

Skrip ini melakukan semuanya secara berurutan:

1. Membuat `.env` dari `deploy\server.env.example` bila belum ada.
2. Memastikan repo PABD dan adapter `/api/v1` tersedia.
3. Mengatur Docker supaya tidak memakai Windows Credential Manager. Tanpa langkah ini, Docker yang dijalankan lewat SSH gagal dengan pesan `A specified logon session does not exist`.
4. Membangun image API dan portal.
5. Menjalankan pipeline Delta Lake bila tabel belum ada.
6. Menyalakan API dan portal, lalu mencoba membuka port di firewall Windows.

### Server Linux

```sh
cd ~/gempa/Gempa-NTT
docker compose -f docker-compose.server.yml up -d --build
docker compose -f docker-compose.server.yml logs -f pipeline
```

Perintah kedua hanya untuk memantau pipeline. Tekan `Ctrl+C` untuk keluar dari log tanpa mematikan apa pun.

### Yang perlu diketahui

- Build pertama bisa memakan 10–20 menit: mengunduh image Spark, library Delta, dan data USGS 2000–2026, lalu membangun tabel Bronze, Silver, dan Gold. Pipeline berhasil jika lognya diakhiri `GERBANG M3: LULUS`.
- API baru menyala setelah pipeline selesai, dan portal baru menyala setelah API lolos health check.
- Pada build berikutnya, pipeline otomatis dilewati karena tabel Delta sudah ada.
- Status akhir bisa dicek dengan `docker compose -f docker-compose.server.yml ps`. Service `api` dan `web` harus berstatus `healthy`, sedangkan `pipeline` berstatus `Exited (0)`.

---

## Tahap 6. Periksa hasilnya

Jalankan di server. Contoh ini memakai isi `.env` bawaan (port 8081, tanpa `SITE_PREFIX`). Jika memakai `SITE_PREFIX=/pabd-kel2`, tambahkan `/pabd-kel2` sebelum `/api/v1`.

```sh
# Portal hidup
curl http://127.0.0.1:8081/healthz

# API menjawab melalui portal
curl "http://127.0.0.1:8081/api/v1/overview?scope=id"
```

Perintah pertama harus menampilkan `ok`. Perintah kedua harus menampilkan JSON yang memuat `"sourceLabel":"Delta Lake silver.gempa_tervalidasi (BMKG + USGS)"`.

Lalu buka portal di browser:

- Di balik Nginx: `http://<alamat-server>/pabd-kel2/` (setelah Tahap 7)
- Tanpa Nginx: `http://<ip-server>:8081/`

Buka halaman **Data**. Keterangan sumber data harus menyebut Delta Lake, bukan "Feed terbuka BMKG".

---

## Tahap 7. Sambungkan ke Nginx server (opsional)

Lakukan tahap ini jika portal dibuka lewat subpath `/pabd-kel2/` di server yang sudah memakai Nginx.

1. Salin isi `deploy/nginx-host.conf.example` ke dalam blok `server { ... }` di konfigurasi Nginx server. Contoh lokasinya `/etc/nginx/sites-available/default`.
2. Uji dan muat ulang:

   ```sh
   sudo nginx -t && sudo systemctl reload nginx
   ```

3. Buka `http://<alamat-server>/pabd-kel2/`.

Blok ini menggantikan contoh lama di `PABD-databrick-kel2/serving/nginx.pabd-kel2.conf`. Jangan pasang keduanya bersamaan karena memakai subpath yang sama.

---

## Tahap 8. Pembaruan

### Memperbarui data

```sh
cd ~/gempa/Gempa-NTT

# Bangun ulang tabel dari data yang sudah ada
docker compose -f docker-compose.server.yml run --rm -e REBUILD_TABLES=1 pipeline

# Unduh ulang feed BMKG dan katalog USGS, lalu bangun ulang tabel
docker compose -f docker-compose.server.yml run --rm -e REFRESH_DATA=1 pipeline
```

API otomatis membaca versi tabel terbaru tanpa restart.

Di server Windows lewat SSH, siapkan Docker dulu di jendela yang sama, lalu pakai variabel `%COMPOSE%` sebagai pengganti `docker compose -f docker-compose.server.yml`:

```cmd
cd "C:\path\ke\gempa\Gempa-NTT"
call deploy\docker-ssh-env.cmd
%COMPOSE% run --rm -e REBUILD_TABLES=1 pipeline
%COMPOSE% ps
```

Untuk pembaruan otomatis setiap hari pukul 02.00, jalankan `crontab -e` lalu tambahkan:

```cron
0 2 * * * cd /home/USER/gempa/Gempa-NTT && docker compose -f docker-compose.server.yml run --rm -e REFRESH_DATA=1 pipeline >> pipeline.log 2>&1
```

### Memperbarui kode

Setelah ada perubahan yang di-push ke GitHub:

```sh
cd ~/gempa/PABD-databrick-kel2 && git pull
cd ~/gempa/Gempa-NTT && git pull
docker compose -f docker-compose.server.yml up -d --build
```

Di server Windows, cukup jalankan `git pull` di kedua repo, lalu `deploy\deploy-server.cmd` lagi.

Jika `git pull` di repo PABD menolak karena berkas `bukti/` berubah akibat pipeline, kembalikan dulu dengan `git checkout -- bukti/ data/MANIFEST.json`, lalu ulangi `git pull`.

---

## Perintah sehari-hari

```sh
cd ~/gempa/Gempa-NTT
docker compose -f docker-compose.server.yml ps                     # status
docker compose -f docker-compose.server.yml logs --tail=50 api web # log
docker compose -f docker-compose.server.yml restart api            # restart API
docker compose -f docker-compose.server.yml down                   # matikan
docker compose -f docker-compose.server.yml up -d                  # nyalakan lagi
```

`down` tidak menghapus tabel Delta. Perintah `down -v` menghapus tabel Delta, cache Maven, dan log kunjungan. Gunakan hanya jika ingin mengulang dari nol.

---

## Mengatasi masalah

| Gejala | Penyebab | Solusi |
| --- | --- | --- |
| `error getting credentials ... A specified logon session does not exist` | Docker di Windows mencoba memakai Credential Manager dari sesi SSH | Jalankan lewat `deploy\deploy-server.cmd`, atau `call deploy\docker-ssh-env.cmd` lalu pakai `%COMPOSE%` (Tahap 8). |
| `CreateFile C:\Users\... Access is denied` atau `mkdir /run/desktop/mnt/host/c/Users/...: permission denied` | Docker Desktop dijalankan akun Windows lain yang tidak bisa membuka folder profilmu | Pindahkan folder ke `C:\gempa` dan beri akses ke grup Users (Tahap 3), lalu jalankan skrip dari `C:\gempa\Gempa-NTT`. |
| `unknown shorthand flag: 'f' in -f` | Docker tidak menemukan plugin `compose` | Pakai versi terbaru `deploy\deploy-server.cmd` (lakukan `git pull`). Skrip ini menyambungkan plugin compose secara otomatis. |
| Pipeline gagal dengan `UNRESOLVED DEPENDENCIES` atau `JAVA_GATEWAY_EXITED` | Library Delta gagal diunduh | Cek akses ke `repo1.maven.org` (Tahap 2). Hapus cache yang rusak dengan `docker compose -f docker-compose.server.yml rm -f pipeline` lalu `docker volume rm gempa-ntt-server_ivy_cache`, kemudian ulangi Tahap 5. |
| Pipeline gagal mengunduh data USGS/BMKG | Server tidak bisa mengakses situs sumber | Salin folder `data/` dari laptop ke `~/gempa/PABD-databrick-kel2/data/`, lalu jalankan `docker compose -f docker-compose.server.yml run --rm -e REBUILD_TABLES=1 pipeline`. |
| `api` atau `web` tidak pernah menyala | Pipeline gagal, atau `api` belum `healthy` | Lihat `docker compose -f docker-compose.server.yml logs pipeline api`. Pastikan `public_api.py` ada (Tahap 3). |
| Portal menampilkan "API utama belum dikonfigurasi" | Memakai `docker-compose.yml` biasa, bukan versi server | Matikan dengan `docker compose down`, lalu ulangi Tahap 5. |
| Sumber data di portal tertulis "Feed terbuka BMKG" | API mengembalikan error, lalu portal memakai feed cadangan | Jalankan perintah kedua di Tahap 6. Jika hasilnya `data_unavailable`, bangun ulang tabel dengan `REBUILD_TABLES=1` (Tahap 8). |
| Halaman kosong atau 404 di `/pabd-kel2/` | `SITE_PREFIX` saat build berbeda dengan URL | Samakan `SITE_PREFIX` di `.env`, lalu jalankan ulang `up -d --build`. |
| `port is already allocated` | Port di `WEB_PORT` sudah dipakai | Ganti `WEB_PORT` di `.env` (misalnya `8082`), lalu ulangi Tahap 5. Sesuaikan `proxy_pass` Nginx bila memakainya. |
| `permission denied` saat menjalankan `docker` | Akun belum masuk grup `docker` | Jalankan `sudo usermod -aG docker $USER`, lalu logout dan login lagi. |

---

## Catatan data

- Data gempa BMKG dan USGS adalah data asli.
- Laporan lapangan, populasi, dan indeks risiko wilayah masih **sintetis** (lihat `data/MANIFEST.json` di repo PABD). Karena itu halaman Dampak versi publik hanya menampilkan daftar wilayah dan jumlah gempa. Skor, akses fasilitas, dan kebutuhan baru tampil setelah tabel Gold dibangun dari laporan resmi.
- Mode demo tetap tersedia di `/?mode=demo` (atau `/pabd-kel2/?mode=demo`) untuk mencoba semua fitur dengan data simulasi.
