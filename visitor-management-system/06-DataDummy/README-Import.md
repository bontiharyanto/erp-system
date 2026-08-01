# Data Dummy - Import Guide

**3 File CSV:**
1. `tblEmployee.csv` — 10 karyawan (3 departemen: IT, HR, Finance)
2. `tblVisitor.csv` — 15 visitor dari 5 perusahaan Indonesia (BCA, Telkom, Astra, Unilever, GoJek). Satu visitor di-blacklist untuk test guard.
3. `tblVisit.csv` — 30 kunjungan tersebar 7 hari terakhir. Status campur: 5 SCHEDULED, 8 CHECKED_IN, 15 CHECKED_OUT, 2 CANCELLED — cocok untuk test chart Dashboard.

## Cara Import ke Dataverse

### Opsi A: Import via Make Portal (Recommended untuk CSV < 1MB)

1. Buka [make.powerapps.com](https://make.powerapps.com) → pilih Environment target.
2. **Tables** → cari `Visitors` → **Import** → **Import data from Excel** (support CSV).
3. Upload `tblVisitor.csv` → **Map columns** → Confirm.
4. Ulangi untuk `tblEmployee.csv`, kemudian `tblVisit.csv`.

**Urutan Import:** Employee → Visitor → Visit (karena Visit tergantung Visitor + Host).

### Opsi B: Import via Dataflow (Recommended > 1MB / Recurring)

1. **Dataflows → New dataflow** → nama `VMS-Seed-Data`.
2. Source: `Text/CSV` → upload masing-masing file.
3. Map ke destinasi: Load to existing table.
4. Set refresh manual → Run.

### Opsi C: Import via PAC CLI

```bash
pac data import --data ./06-DataDummy/tblEmployee.csv --schema ./schema-emp.xml
pac data import --data ./06-DataDummy/tblVisitor.csv --schema ./schema-visitor.xml
pac data import --data ./06-DataDummy/tblVisit.csv    --schema ./schema-visit.xml
```

## Catatan Lookup Values

Kolom lookup di CSV menggunakan **GUID** dari file terkait:

| CSV | Kolom Lookup | Isi | Target |
|---|---|---|---|
| tblVisit | `vms_visitor` | GUID | `tblVisitor.vms_visitorid` |
| tblVisit | `vms_host`    | GUID (map ke systemuser via employee email) | `systemuser.systemuserid` |

**⚠️ Host mapping:** Setelah import `tblEmployee`, jalankan Power Automate `VMS - Sync Employee to SystemUser` untuk link `vms_userlink` ke `systemuser` berdasarkan email. Lalu resolve `vms_host` di `tblVisit` menggunakan Employee → SystemUser mapping.

**Alternatif cepat (dev):** ganti seluruh nilai kolom `vms_host` di `tblVisit.csv` dengan GUID `systemuser` Anda sendiri, lalu import.

## Verifikasi Setelah Import

```
Total Employee    : 10  (IT=4, HR=3, Finance=3)
Total Visitor     : 15  (5 company × 3 orang)
Blacklisted       : 1   (Fajar Nugraha)
Total Visit       : 30
  - SCHEDULED     : 5
  - CHECKED_IN    : 8
  - CHECKED_OUT   : 15
  - CANCELLED     : 2
Rentang tanggal   : 26 Jul 2026 s/d 1 Ags 2026
```
