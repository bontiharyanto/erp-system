# Visitor Management System — Deployment Package

**App:** Visitor MGMT · **Brand:** `#005A9E` · **Bahasa:** Indonesia  
**Stack:** Microsoft Power Apps + Dataverse + Power Automate + Teams (App Studio v1.16)  
**Company:** PT Contoh Perusahaan · **Domain:** company.com

## Struktur Paket

| # | File | Isi |
|---|---|---|
| 01 | [01-Dataverse-Schema.md](./01-Dataverse-Schema.md) | 4 tabel, 2 global choice, relasi, 3 business rule, views, auditing |
| 02 | [02-PowerFx-AllScreens.md](./02-PowerFx-AllScreens.md) | App.OnStart + 4 screen (CheckIn, CheckOut, Dashboard, Admin) — semua rumus delegation-friendly |
| 03 | [03-PowerAutomate-Flows.md](./03-PowerAutomate-Flows.md) | 3 flow: Notify Host, Kirim QR, Laporan Harian 17:00 |
| 04 | [04-Security-Roles.md](./04-Security-Roles.md) | 4 role Dataverse + PowerFx hide-tab + audit config |
| 05 | [05-manifest.json](./05-manifest.json) | Teams manifest v1.16 (staticTabs, personalApp, bots /checkin /checkout /report) |
| 06 | [06-DataDummy.zip](./06-DataDummy.zip) | 3 CSV: 10 Employee, 15 Visitor (5 perusahaan), 30 Visit (7 hari, status campur) |
| 07 | [07-Testing-UAT.md](./07-Testing-UAT.md) | 20 test case + UAT checklist 15 poin + bug report template CSV |
| 08 | [08-Deploy-SOP.md](./08-Deploy-SOP.md) | 5 SOP + go-live checklist 10 poin + prompt DALL-E ikon |

Isi lengkap CSV juga tersedia unzipped di [`06-DataDummy/`](./06-DataDummy/) untuk kemudahan review.

## Quick Start

1. Import CSV di [06-DataDummy.zip](./06-DataDummy.zip) ke Dataverse (`Employee → Visitor → Visit`).
2. Buat tabel + relasi + business rules sesuai [01-Dataverse-Schema.md](./01-Dataverse-Schema.md).
3. Buat Canvas App 4 screen dan copy rumus dari [02-PowerFx-AllScreens.md](./02-PowerFx-AllScreens.md).
4. Buat 3 Cloud Flow dari [03-PowerAutomate-Flows.md](./03-PowerAutomate-Flows.md).
5. Assign 4 security role dari [04-Security-Roles.md](./04-Security-Roles.md).
6. Generate ikon dari prompt DALL-E di [08-Deploy-SOP.md](./08-Deploy-SOP.md#appendix-a--icon-generation-prompt-dall-e).
7. Bundle `manifest.json + color.png + outline.png` → upload ke Teams Admin Center.
8. Ikuti Go-Live Checklist di [08-Deploy-SOP.md](./08-Deploy-SOP.md#sop-5--go-live-checklist-10-poin).

## Kompatibilitas

- **Power Apps:** Canvas App, Tablet layout 1366×768
- **Dataverse:** Wave 2 2025 atau lebih baru
- **Teams:** Manifest v1.16
- **Region:** SEA (Jakarta) — timezone `SE Asia Standard Time`

## GUIDs

- Teams App ID: `63911d8e-1a39-4f0b-9a6e-5a766493b479`
- Bot ID (placeholder — ganti sesuai Bot Framework registration): `9da52781-9d5c-4437-95fe-bf1b3ae95480`

## Placeholder yang HARUS diganti

| Placeholder | Ganti dengan |
|---|---|
| `<TENANT_ID>` | Azure AD Tenant ID Anda |
| `<APP_ID>` | Canvas App ID setelah publish |
| `svc-vms@company.com` | Service account riil |
| `9da52781-...` (Bot ID) | Bot ID hasil registrasi Bot Framework |
