# Dokumentasi dan Kontrak Host

**Cabang Fitur:** feature-documentation-core-alignment

## Struktur Panduan Kontributor Bersama

Panduan kontributor mengikuti acuan X SSO yang telah digabungkan, dengan persyaratan khusus modul di bagian tersendiri. Kerangka penulisan dan validasi dokumentasi memakai struktur yang sama untuk setiap jenis dokumen. Format XML memakai indentasi empat spasi tanpa mengubah nilai terjemahan. Validasi metadata rute mewajibkan keterangan jalur dan akses secara eksplisit; pemeriksaan keamanan khusus modul yang sudah ada tetap dipertahankan.

## Templat Penulisan per Jenis

Kerangka kontributor menyebut README, USAGE, dan TECHNICAL pada judul serta petunjuk penulisan yang terlihat. Setiap bagian menjelaskan pembaca dan isi yang diperlukan. Validasi menolak penanda penulisan yang belum diisi dalam dokumen terbit, termasuk komentar dan contoh kode; pengujian juga menolak petunjuk berulang atau untuk jenis dokumen yang keliru.

## Dokumentasi Khusus Modul

Tampilan Info, Penggunaan, dan Teknis menjelaskan tugas, penyiapan, antarmuka publik, dan batas operasional modul ini dalam empat bahasa. Penggunaan memuat prosedur dan hasil; Teknis mencantumkan kolom administrator, sintaks perintah terpasang, dan sumber milik modul. Tautan Marketplace menuju bundel yang sama. Validasi menolak teks pengisi dan membandingkan kolom serta perintah dengan manifes dan registrasi CLI sebenarnya.

## Dokumentasi terstruktur

Info, Penggunaan, dan Teknis menjadi keluarga dokumen terlokalisasi lengkap yang dideklarasikan manifes modul. Pengantar pengguna, prosedur praktis, serta kontrak API/konfigurasi memiliki tampilan terpisah. Pemeriksaan ketat susunan, referensi, dan nama berkas berjalan dalam pengujian mandiri serta CI. Tautan sumber mengikuti cabang bawaan; label tautan changelog memakai referensi komit singkat.

## Diagnostik gateway

Diagnostik runtime memakai gerbang logging host beserta kebijakan keluarannya. Laporan perintah memakai aliran terminal, dan pemeriksaan konsol native mencakup JavaScript modul, alias, serta akses terhitung. Kepemilikan penyedia, otorisasi, dan identitas penyelesaian tutorial tetap dipertahankan.

## Panel Pertemuan Responsif

Ukuran bawaan panggung dan chat muat pada baris Composer reguler terkecil dengan rasio lebar dua banding satu. Tampilan medium bersama menumpuk panel selebar penuh pada ponsel dan tablet; pertemuan tanpa chat memakai panggung selebar penuh. Kunci preferensi dan penyesuaian tersimpan tetap dipertahankan.

## Nama binding deskriptif

Validasi nama berbasis pohon sintaks memindai sumber JavaScript dan TypeScript, perkakas, pengujian, dan fixture tanpa daftar pengecualian lama atau pengecualian per berkas. Pemeriksaan mencakup binding waktu jalan, label parameter tanda tangan, anggota privat, serta nama tipe dan metode gabungan milik komponen. Bentuk singkat lazim tetap sah sebagai nama langsung seperti `db`, `this.db`, `args`, dan LDAP `dn`. Nama gabungan memperluas singkatan selain satuan ukuran, termasuk nama dari upstream: `DatabaseExecutor`, `KeyringDatabaseExecutor`, `createDatabaseExecutor`, `baseDistinguishedName`, dan `registerStaticDirectory`. Singkatan tidak jelas, pengganti bernomor, dan penggunaan binding yang diabaikan menggagalkan validasi. `_` yang tidak digunakan dan tidak diekspor, `id`, serta penghitung aritmetika `i`/`j`/`k` mempertahankan peran yang ditentukan. Parameter tipe generik, nama dependensi/platform kanonis, dan kunci muatan publik mempertahankan kontraknya. Deklarasi API, impor, ekspor, dan pemanggil milik komponen memakai nama yang konsisten; alias yang hanya mengganti nama, termasuk alias tipe, menggagalkan validasi. Fixture regresi melindungi perbedaan nama langsung/gabungan dan API platform kanonis. Manual teknis terlokalisasi, petunjuk kontribusi, versi modul, berkas kunci, dan hash paket diselaraskan. Token satuan ukuran seperti `ms`, `sec`, `px`, `rad`, dan `deg` tetap disingkat dalam nama gabungan; perluasan nama waktu dan piksel dikembalikan ke bentuk seperti `INVITE_EXPIRY_MS`, `timeoutMs`, dan `widthPx`. Fixture regresi menegakkan pengecualian satuan tanpa mengizinkan kata tetangga yang tidak jelas.

## Commit

- [891e30c](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/891e30ccb141ddc0a9e9a9e05a3b5a5a76499de8)
- [5a5bbb1](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/5a5bbb1ec7c04c266698032145d8e6bdcca0f7bf)
- [2724795](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/27247957859220b243aa93c566031e5e266599c7)
- [8502687](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/8502687768d18ffeb8e4b431e21de0fc47d802dc)
- [2c1c925](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/2c1c9256df4a48b613e466d049e39e411e970940)
- [ca93a87](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/ca93a87d1c4e5505d0a4a801005a6310af3379ce)
- [8382029](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/8382029d0258921530aa700ef36376cc9b9ec67e)
- [dbdb01c](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/dbdb01cecb0c610b196273a13193f760bcf29a00)
- [94871e7](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/94871e73b7f23159e66da7865d00987d6ad45791)
