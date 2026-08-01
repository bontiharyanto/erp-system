# 08 - Deploy SOP (Standard Operating Procedure)

**Project:** Visitor Management System v1.0.0  
**Target:** Production (VMS-Prod)  
**Estimated Duration:** 90 menit end-to-end  
**Required Roles:**
- Power Platform Admin
- Teams Admin (Global Admin / Teams Service Admin)
- Azure AD Admin (untuk buat security groups)

---

## SOP 1 — Import Solution ke Power Platform

**Durasi:** ~15 menit.  
**Tools:** [Power Platform Admin Center](https://admin.powerplatform.microsoft.com) atau `pac` CLI.

### Prasyarat
- Anda memiliki role **System Administrator** di environment target.
- File `VisitorManagementSystem_1_0_0_0_managed.zip` sudah tersedia.
- Environment target sudah dibuat (VMS-Prod, region SEA).

### Step-by-Step

1. **Buka Power Platform Admin Center → Environments → pilih `VMS-Prod`.**  
2. **Buka Maker portal** → [make.powerapps.com](https://make.powerapps.com) → switch environment ke `VMS-Prod`.  
3. **Solutions → Import solution → Browse** → pilih `VisitorManagementSystem_1_0_0_0_managed.zip`.  
4. **Next → Next**. Import wizard menampilkan komponen:
   - 4 Tables (`vms_tblVisitor`, `vms_tblVisit`, `vms_tblEmployee`, `vms_tblPreRegister`)
   - 4 Global Choices
   - 3 Business Rules
   - 1 Canvas App (Visitor MGMT)
   - 4 Cloud Flows
   - 4 Security Roles
   - Environment Variables
5. **Connection references** — Petakan koneksi:
   | Reference | Connection |
   |---|---|
   | `Microsoft Dataverse` | `svc-vms@company.com` |
   | `Office 365 Outlook` | `svc-vms@company.com` |
   | `Microsoft Teams` | `svc-vms@company.com` |
   | `Office 365 Users` | `svc-vms@company.com` |
6. **Environment variables** — Set nilai:
   ```
   env_AdminEmail       = admin@company.com
   env_QRBaseUrl        = https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=
   env_ReportRecipients = admin@company.com;security@company.com
   env_Timezone         = SE Asia Standard Time
   ```
7. **Import → tunggu 3-5 menit** hingga status = **Success**. Jika ada warning, klik **Download log file** dan cek.
8. **Publish all customizations**: buka solution → **Publish all customizations**.
9. **Turn on Flows**: buka **Cloud flows** → aktifkan 3 flows (`VMS - Notify Host CheckIn`, `VMS - Kirim QR ke Visitor`, `VMS - Laporan Harian 17:00`).

### Alternative: PAC CLI

```bash
pac auth create --url https://vms-prod.crm5.dynamics.com
pac solution import \
  --path ./VisitorManagementSystem_1_0_0_0_managed.zip \
  --publish-changes \
  --activate-plugins \
  --async
```

### Verifikasi
- Solution tampil di `Solutions` list dengan version 1.0.0.0.
- 4 tabel terlihat di **Tables**.
- Buka Canvas App → **Play** → login berhasil.

---

## SOP 2 — Share App + Connection ke Security Group

**Durasi:** ~15 menit.

### Prasyarat
- Security Group Azure AD sudah dibuat:
  - `VMS-Admins`
  - `VMS-Reception-Staff`
  - `VMS-Security-Staff`
  - `VMS-All-Employees`

### Step-by-Step: Share Canvas App

1. **Maker portal → Apps → Visitor MGMT → ⋯ → Share**.
2. Field **"Enter a name..."** → ketik `VMS-All-Employees` → **Add**.  
   - Permission: **User**.
3. Tambahkan `VMS-Admins` dengan permission **Co-owner**.
4. Centang **☑ Notify people via email** dengan pesan:  
   > _"Aplikasi Visitor Management System sudah tersedia. Silakan buka via Teams > Apps > Visitor MGMT."_
5. Klik **Share**.

### Step-by-Step: Share Connection References

1. Buka **Solutions → VisitorManagementSystem → Connection references**.
2. Untuk setiap connection → **⋯ → Share**:
   - Add `VMS-Admins` → **Can edit and share**.
   - Add `VMS-All-Employees` → **Can use** (jika koneksi digunakan langsung dari Canvas App).
3. Untuk **Dataverse table permission**:
   - **Maker portal → Tables → vms_tblVisit → Roles** → assign Security Roles ke groups:
     - `VMS-Reception-Staff` → `VMS-Reception`
     - `VMS-Security-Staff` → `VMS-Security`
     - `VMS-Admins` → `VMS-Admin`
     - `VMS-All-Employees` → `VMS-Employee`

### Step-by-Step: Share Cloud Flows

Untuk setiap Flow di solution:

1. **⋯ → Share**.
2. Add `VMS-Admins` sebagai **Owner**.
3. Add service account `svc-vms@company.com` sebagai **Run only user** (untuk trigger).

### Verifikasi
- Login test user (dari group `VMS-All-Employees`) → buka app → **berhasil load** tanpa error koneksi.
- Test user role Reception hanya melihat data hari ini.

---

## SOP 3 — Upload `.zip` ke Teams Admin Center

**Durasi:** ~10 menit.  
**File:** `VisitorMgmt-Teams-v1.0.0.zip` (berisi `manifest.json` + `color.png` + `outline.png`).

### Prasyarat
- Anda memiliki role **Teams Administrator** atau **Global Admin**.
- **Custom app upload policy** = Enabled untuk target user (default: On).
- Manifest sudah divalidasi via [App Studio validator](https://dev.teams.microsoft.com/appvalidation.html).

### Step-by-Step

1. Buka [Teams Admin Center](https://admin.teams.microsoft.com).
2. **Teams apps → Manage apps → + Upload new app**.
3. **Upload** file `VisitorMgmt-Teams-v1.0.0.zip`.
4. Setelah upload, cari **"Visitor MGMT"** di list → **status "Allowed"**.
5. Klik nama app → **Availability**:
   - **Available to specific users or groups**: `VMS-All-Employees`.
   - Save.
6. **Permissions → Grant admin consent** untuk resource-specific permissions di manifest (`TeamSettings.Read.Group`, `ChannelMessage.Send.Group`).
7. **Publish** ke org store: **Teams apps → Manage apps → Publish** (opsional).

### Alternative: PowerShell (Teams module)

```powershell
Connect-MicrosoftTeams
$app = New-TeamsApp -DistributionMethod Organization `
    -Path "C:\deploy\VisitorMgmt-Teams-v1.0.0.zip"
Write-Host "App ID: $($app.Id)"
```

### Verifikasi
- Buka Teams client → **Apps → Built for your org → Visitor MGMT** — icon tampil.
- Install ke personal scope → 4 tab (Dasbor, Check In, Check Out, Admin) muncul.

---

## SOP 4 — Pin App ke Semua User via Setup Policy

**Durasi:** ~10 menit.  
**Tujuan:** App otomatis ter-pin di sidebar Teams untuk semua karyawan.

### Step-by-Step

1. **Teams Admin Center → Teams apps → Setup policies → + Add**.
2. Field:
   - **Name:** `VMS-PinToSidebar`
   - **Description:** "Pin Visitor MGMT ke sidebar untuk semua karyawan"
   - **Upload custom apps** = On
   - **User pinning** = On
3. **Installed apps → + Add apps** → cari `Visitor MGMT` → **Add** → **Save**.
4. **Pinned apps → + Add apps** → cari `Visitor MGMT` → **Add**.
5. Atur urutan: Activity, Chat, Teams, **Visitor MGMT**, Calendar, Calls, Files.
6. **Save**.

### Assign Policy ke Group

**Opsi A: Via Admin Center**
1. **Teams apps → Setup policies → VMS-PinToSidebar → Group policy assignment**.
2. **+ Add group** → pilih `VMS-All-Employees` → Rank = 1 → **Apply**.

**Opsi B: Via PowerShell**

```powershell
Connect-MicrosoftTeams

$groupId = (Get-AzureADGroup -SearchString "VMS-All-Employees").ObjectId

New-CsGroupPolicyAssignment `
    -GroupId $groupId `
    -PolicyType "AppSetupPolicy" `
    -PolicyName "VMS-PinToSidebar" `
    -Rank 1
```

### Verifikasi
- Login test user (member `VMS-All-Employees`) → Teams client → app **Visitor MGMT** muncul di sidebar dalam < 24 jam (biasanya < 2 jam).
- Klik ikon → app terbuka langsung ke `scnCheckIn`.

---

## SOP 5 — Go-Live Checklist (10 poin)

**Cutover date:** ______________  
**Cutover time:** 22:00 WIB (low traffic window).

| No | Item | PIC | Status |
|---|---|---|---|
| 1 | Backup environment UAT (export solution + data) | PP Admin | ☐ |
| 2 | Import solution ke Prod berhasil (SOP 1 selesai) | PP Admin | ☐ |
| 3 | Semua Flow **turned ON** di Prod | PP Admin | ☐ |
| 4 | Security roles ter-assign ke 4 group Azure AD (SOP 2) | Azure AD Admin | ☐ |
| 5 | App di-share ke `VMS-All-Employees` + `VMS-Admins` | PP Admin | ☐ |
| 6 | Teams app package ter-upload & Approved (SOP 3) | Teams Admin | ☐ |
| 7 | Setup policy `VMS-PinToSidebar` ter-assign (SOP 4) | Teams Admin | ☐ |
| 8 | Smoke test Prod: Check-In → QR → Check-Out → Notify Host | QA | ☐ |
| 9 | Communication broadcast: email + Teams announcement + user guide PDF | Comms | ☐ |
| 10 | Monitoring aktif: Power Platform Analytics + Flow run history + Application Insights | IT Ops | ☐ |

### Post Go-Live Support Plan

| Waktu | Aktivitas |
|---|---|
| **Day 1** | War room 08:00–17:00 (IT + Dev + QA standby). Hyper-care. |
| **Day 2-7** | Daily standup 09:00 review issue tracker. |
| **Day 8-30** | Weekly review + capacity monitoring. |
| **Day 31+** | Transfer ke BAU (Business as Usual) support. |

### Rollback Plan

Jika **> 3 critical issues** ditemukan dalam 4 jam pertama:

1. **Teams Admin Center → Manage apps → Visitor MGMT → Block** (user tidak bisa akses).
2. **Power Platform → Solutions → VisitorManagementSystem → Uninstall** (opsional).
3. **Notify** users via email: _"Aplikasi Visitor MGMT dinonaktifkan sementara untuk maintenance."_
4. Root cause analysis → hotfix → re-deploy dalam 24 jam.

### Communication Templates

**Email Broadcast (H-1 Go-Live):**

```
Subject: [ANNOUNCEMENT] Visitor Management System — Go-Live Besok

Halo Tim,

Mulai [tanggal] pukul 08:00 WIB, seluruh proses tamu perusahaan akan
menggunakan aplikasi Visitor Management System di Microsoft Teams.

📱 Cara akses:
1. Buka Microsoft Teams
2. App "Visitor MGMT" sudah otomatis ter-pin di sidebar
3. Klik untuk mulai Check-In

📚 Panduan lengkap: https://intranet.company.com/vms-guide
❓ Support: helpdesk@company.com atau ext. 1000

Terima kasih.
IT Operations
```

**Teams Announcement:**

```
🎉 Visitor MGMT is LIVE!

@channel Aplikasi Visitor Management System resmi go-live hari ini.

✅ Reception & Security: gunakan tab Check In / Check Out
✅ Karyawan: notifikasi tamu Anda otomatis via email + chat
✅ Admin: laporan harian jam 17:00

Selamat menggunakan! 🚀
```

---

## Appendix A — Icon Generation Prompt (DALL-E)

Untuk file **`color.png` (192×192)** dan **`outline.png` (32×32)** di manifest package Teams.

### Prompt DALL-E — `color.png` (192×192)

```
Flat vector app icon, square 192x192 pixels, solid background color #005A9E (deep corporate blue),
three stylized human silhouettes standing together (representing visitors/team) inside a
protective shield outline in the center, white and light-blue accents (#FFFFFF, #B3D4FC),
clean modern Microsoft Fluent Design 2.0 style, minimalistic, high contrast,
no text, no shadow, no gradient, centered composition, professional corporate look,
suitable as a Microsoft Teams app icon.
```

### Prompt DALL-E — `outline.png` (32×32)

```
Monochrome outline icon, 32x32 pixels, transparent background (PNG with alpha),
three simplified human silhouettes inside a shield contour, pure white color (#FFFFFF),
stroke width 2px, no fill, no shadow, no text, centered, symmetric,
minimalist line-art style compatible with Microsoft Teams outline icon requirements
(monochrome white on transparent, appears in Teams sidebar).
```

**Post-processing:**
1. Simpan output DALL-E dengan nama `color.png` dan `outline.png`.
2. Verifikasi dimensi tepat 192×192 dan 32×32 (gunakan `sips -Z 192 color.png` di macOS atau ImageMagick).
3. Verifikasi `outline.png` transparent + monochrome (tidak boleh ada warna selain putih).
4. Masukkan ke root package `VisitorMgmt-Teams-v1.0.0.zip` bersama `manifest.json`.

### Bundle final Teams package

```bash
cd teams-package/
zip -r ../VisitorMgmt-Teams-v1.0.0.zip manifest.json color.png outline.png
unzip -l ../VisitorMgmt-Teams-v1.0.0.zip
# harus berisi tepat 3 file di root
```

---

## Appendix B — Troubleshooting

| Gejala | Kemungkinan Penyebab | Fix |
|---|---|---|
| App tidak muncul di Teams | Setup policy belum propagate | Tunggu 2-24 jam / logout-login ulang Teams client |
| "This app can't be reached" | validDomains kurang | Tambah domain di manifest.json → re-upload |
| Flow gagal "401 Unauthorized" | Connection expired | Reset connection reference di solution |
| Camera tidak jalan di Teams | devicePermissions tidak grant | User: Allow camera permission di Teams settings |
| Dashboard chart kosong | Data > 500 rows, delegation | Naikkan Data row limit App Settings ke 2000 |
| Notify Host tidak sampai | Host tidak punya lisensi Teams | Assign lisensi E3/E5 |
