# Penggunaan

Ikuti atau selenggarakan rapat video dari Cognis.

## Prasyarat

Sebelum administrator mengaktifkan Jitsi Meet, host Cognis harus menyediakan kontrak hasil penghapusan akun Auth dan kapabilitas penerimaan tamu Share yang terverifikasi.

Administrator harus mengonfigurasi server Jitsi yang dapat dijangkau dan mengaktifkan Meetings. Izinkan kamera serta mikrofon bila diperlukan. Tautan berbagi mengikuti aturan akses dan kata sandinya.

## Contoh

1. Sebagai administrator, buka pengaturan Jitsi Meet, masukkan alamat HTTP(S) instansinya, jalankan uji aktivasi lalu aktifkan modul. Mengganti instansi yang sudah tersimpan menghapus data pertemuan milik modul ini; pertimbangkan akibatnya sebelum menyimpan pengganti.
2. Buka halaman rapat dan tunggu hingga pemeriksaan koneksi berhasil. Untuk rapat tersimpan, pilih peserta dan periksa jumlahnya sebelum memulai. Untuk rapat mandiri, kosongkan pilihan dan undang orang lewat tautan.
3. Bergabung dengan izin peramban yang diminta. Gunakan aksi berbagi untuk mengundang orang lain; tamu harus memenuhi persyaratan kata sandi dan akses tautan.
4. Jika tersedia, buka Whiteboard dari pertemuan aktif. Penyelenggara dapat membukanya langsung; peserta lain mungkin memerlukan persetujuan. Berbagi layar mencegah pembukaan papan. Tamu tautan mengikuti keadaan papan penyelenggara.
5. Keluar setelah selesai. Pertemuan tersimpan beserta percakapannya dapat dibuka kembali; pertemuan sementara dibersihkan saat diakhiri.

Administrator dapat memeriksa catatan di Administration → Pertemuan. Gunakan filter bermasalah untuk menyelidiki referensi yang bertentangan. Akhiri pertemuan aktif sebelum menghapus catatannya.

Perintah terpasang membantu memeriksa koneksi dan pertemuan:

```sh
cognisctl modules:jitsi-meet:ping
cognisctl modules:jitsi-meet:meetings
cognisctl modules:jitsi-meet:meetings:upcoming
```

Perintah peserta juga memerlukan ID pertemuan yang dipilih; sintaks lengkap tersedia di referensi teknis.

## Hasil yang Diharapkan

Persiapan yang berhasil membuka rapat. Direktori peserta kosong tetap memungkinkan rapat mandiri jika pemeriksaan koneksi berhasil.

## Pemecahan Masalah

Jika persiapan gagal, periksa alamat Jitsi, jaringan, dan izin peramban. Tanyakan tautan yang ditolak kepada pemilik rapat; memilih peserta tidak memperbaiki pemeriksaan server yang gagal.
