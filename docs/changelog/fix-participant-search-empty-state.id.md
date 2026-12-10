# Pencarian Peserta

**Cabang Fitur:** fix-participant-search-empty-state

## Tampilkan Pencarian Saat Tersedia

Tombol pencarian hanya muncul saat ada peserta yang dapat dipilih. Rapat mandiri tetap dapat dimulai ketika daftar kosong. Pencarian tetap tersedia ketika pratinjau habis selama masih ada peserta yang memenuhi syarat. Panduan persiapan menampilkan langkah pencarian hanya saat tombol terlihat.

## Membuka Rapat yang Dibagikan

Tamu melihat persyaratan yang perlu dipenuhi sebelum diminta memasukkan sandi tautan. Setelah diizinkan masuk, sandi rapat dan kunci chat dimuat otomatis untuk ruang yang diotorisasi.

## Gunakan Sumber Daya Profil Rapat yang Sudah Dimuat

Profil tamu menggunakan namespace avatar yang sudah dimuat untuk rapat yang diotorisasi dan tidak meminta ulang sumber daya UI rapat.

## Sesi Langsung untuk Tamu

Penyedia memeriksa kehadiran terkini dan melaporkan akhir sesi bersama saat hanya tamu yang tersisa. Cognis Share menampilkan pilihan masuk atau mendaftar.

## Tampilkan Nama Tamu di Obrolan

Obrolan rapat menggunakan nama tamu yang dihasilkan untuk sesi berbagi. Pesan baru mempertahankan nama tersebut setelah profil sementara kedaluwarsa.

## Selaraskan avatar konferensi

Jika peserta tidak memiliki gambar profil, sematan Jitsi menerima PNG dengan inisial dan warna dari perender profil Cognis. Nama akun menentukan warna untuk pengguna terdaftar, sedangkan nama tampilan yang dihasilkan menentukan warna untuk tamu. Jitsi menerima PNG berukuran 384 × 384 piksel untuk avatar yang dibuat otomatis. Untuk nama tamu seperti `Guest #854000`, inisialnya adalah `G8` karena tanda nomor dilewati. Label di rapat tetap menampilkan nama lengkap.

## Tawarkan percakapan langsung kepada peserta yang memiliki akun

Obrolan rapat menawarkan percakapan langsung dengan peserta yang terlihat dalam direktori akun. Tamu dengan tautan berbagi dapat menggunakan obrolan ruang tanpa melihat atau muncul sebagai kandidat percakapan langsung.

## Lokalkan nama cadangan peserta

Avatar konferensi menggunakan nama yang dilokalkan jika profil tidak menyediakan nama.

## Inisialisasi avatar tamu

Sematan menginisialisasi avatar tamu dari profil Share yang aktif sebelum bergabung, sehingga peserta lain menerima gambar yang sesuai dengan nama tampilan.

## Komit

- [652f993](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/652f993b0a4028c55ebf7a38710bcf48dfb84dc4)
- [7ecbd10](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/7ecbd1051ae9ce5813f8801b7133ab62f3aed7b0)
- [5ba4d46](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/5ba4d46314d2a51892e6cd89925bb0c999af2c7a)
- [ce3c659](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/ce3c6592a8a805e03e02d80841fa33d3ad407ec6)
- [002f88b](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/002f88bbd0a9fe89b473e5614d6ee5d8687ba9c4)
- [0a2e133](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/0a2e133f5d700389ab19bf00a3bf8f82a37d9f70)
- [1ee3eb0](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/1ee3eb0e680ac40af6b4cee8beeb11921db50002)
- [849bff5](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/849bff5e51a201d5ac984e8f1f6f5091b0866dfd)
- [bf8a8aa](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/bf8a8aad10203c1d0c884ce17f3ea234823dff0c)
- [6db1633](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/6db163364c9ebe3b16b6eb52ff9a250fcb43c981)
