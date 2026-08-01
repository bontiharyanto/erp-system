# 03 - Power Automate Flows

**Environment:** Sama dengan solution `VisitorManagementSystem`  
**Connections:** Microsoft Dataverse, Office 365 Outlook, Microsoft Teams, Office 365 Users, HTTP (Optional)  
**Naming Convention:** `VMS - <Flow Name>`

> Semua Flow dimasukkan ke solution `VisitorManagementSystem` agar ikut ter-export.

---

## FLOW 1 — `VMS - Notify Host CheckIn`

**Tujuan:** Ketika visitor Check-In, host otomatis dapat notifikasi Email + Teams Chat.

### 1.1 Trigger

**Connector:** Microsoft Dataverse  
**Trigger:** `When a row is added, modified or deleted`

| Setting | Value |
|---|---|
| Change type | **Modified** |
| Table name | `Visits (vms_tblvisit)` |
| Scope | Organization |
| Select columns | `vms_status,vms_visitor,vms_host,vms_purpose,vms_checkin,vms_visitid` |
| Filter rows | `vms_status eq 100000001` |
| Delay until | *(empty)* |
| Run as | Modifying user |

### 1.2 Actions

**A. Get Visitor (Related row)**  
`Dataverse → Get a row by ID`  
- Table: `Visitors`  
- Row ID: `triggerOutputs()?['body/_vms_visitor_value']`

**B. Get Host User**  
`Office 365 Users → Get user profile (V2)`  
- User (UPN): `triggerOutputs()?['body/_vms_host_value@OData.Community.Display.V1.FormattedValue']`  
  atau lebih aman:
- `Dataverse → Get a row by ID` (table = `Users`), Row ID = `_vms_host_value`, lalu ambil `internalemailaddress`.

**C. Compose - HTML Email**  
`Data Operation → Compose` (Inputs):

```html
<div style="font-family:Segoe UI,Arial;font-size:14px;color:#201F1E">
  <div style="background:#005A9E;color:#fff;padding:14px 20px;border-radius:6px 6px 0 0">
    <h2 style="margin:0">Visitor Anda Sudah Check-In</h2>
  </div>
  <div style="border:1px solid #EDEBE9;border-top:0;padding:20px;border-radius:0 0 6px 6px">
    <p>Halo <b>@{outputs('Get_Host_User')?['body/displayName']}</b>,</p>
    <p>Visitor Anda telah Check-In di lobby:</p>
    <table cellpadding="6" cellspacing="0" border="0" style="border-collapse:collapse">
      <tr><td><b>Nama</b></td><td>@{outputs('Get_Visitor')?['body/vms_fullname']}</td></tr>
      <tr><td><b>Perusahaan</b></td><td>@{outputs('Get_Visitor')?['body/vms_company']}</td></tr>
      <tr><td><b>Telepon</b></td><td>@{outputs('Get_Visitor')?['body/vms_phone']}</td></tr>
      <tr><td><b>Keperluan</b></td><td>@{triggerOutputs()?['body/vms_purpose']}</td></tr>
      <tr><td><b>Check-In</b></td><td>@{formatDateTime(triggerOutputs()?['body/vms_checkin'],'dd/MM/yyyy HH:mm', 'id-ID')}</td></tr>
      <tr><td><b>Visit ID</b></td><td>@{triggerOutputs()?['body/vms_visitid']}</td></tr>
    </table>
    <p style="margin-top:16px">Silakan menemui tamu Anda di lobby.</p>
    <hr style="border:0;border-top:1px solid #EDEBE9">
    <small style="color:#605E5C">Visitor MGMT — PT Contoh Perusahaan</small>
  </div>
</div>
```

**D. Send Email V2**  
`Office 365 Outlook → Send an email (V2)`  
- To: `@{outputs('Get_Host_User')?['body/mail']}`
- Subject: `Visitor Check-In: @{outputs('Get_Visitor')?['body/vms_fullname']}`
- Body: `@{outputs('Compose_-_HTML_Email')}`
- Importance: High
- Is HTML: Yes

**E. Post Teams Chat Message**  
`Microsoft Teams → Post message in a chat or channel`  
- Post as: **Flow bot**  
- Post in: **Chat with Flow bot**  
- Recipient: `@{outputs('Get_Host_User')?['body/mail']}`  
- Message:

```
🔔 **Visitor Anda sudah Check-In**

**Nama:** @{outputs('Get_Visitor')?['body/vms_fullname']}
**Perusahaan:** @{outputs('Get_Visitor')?['body/vms_company']}
**Keperluan:** @{triggerOutputs()?['body/vms_purpose']}
**Waktu:** @{formatDateTime(triggerOutputs()?['body/vms_checkin'],'HH:mm', 'id-ID')}

Silakan menemui tamu Anda di lobby lantai 1.
```

**F. Terminate — Success**  
`Control → Terminate` (Status: Succeeded)

### 1.3 Retry & Error

- Setiap action → Settings → **Retry Policy = Exponential (Count=4, Interval=PT10S)**.
- Bungkus D & E dalam `Scope`. Tambahkan `Scope - Error handler` dengan `Configure run after = has failed / timed out` → kirim email ke `admin@company.com` isi `@{result('Scope_Notify')}`.

---

## FLOW 2 — `VMS - Kirim QR ke Visitor`

**Tujuan:** Saat baris `Visit` baru dibuat dengan status SCHEDULED (Pre-Registered), kirim QR ke email visitor.

### 2.1 Trigger

**Connector:** Microsoft Dataverse  
**Trigger:** `When a row is added, modified or deleted`

| Setting | Value |
|---|---|
| Change type | **Added** |
| Table | `Visits (vms_tblvisit)` |
| Scope | Organization |
| Select columns | `vms_status,vms_visitor,vms_host,vms_visitid,vms_checkin` |
| Filter rows | `vms_status eq 100000000` |

### 2.2 Actions

**A. Get Visitor** — `Get a row by ID` table `Visitors`, ID = `_vms_visitor_value`.  
**B. Condition — Email tidak kosong**

```
@empty(outputs('Get_Visitor')?['body/vms_email'])   →   is equal to   false
```

**Jika TRUE:**

**C. Compose QR URL**

```
https://api.qrserver.com/v1/create-qr-code/?size=350x350&data=@{triggerOutputs()?['body/vms_visitid']}
```

**D. Update Row (simpan QR URL)**  
`Dataverse → Update a row`  
- Table: `Visits`, Row ID: `@{triggerOutputs()?['body/vms_visitid']}`  
- `vms_qrurl` = `@{outputs('Compose_QR_URL')}`

**E. Send Email V2 (HTML + Inline Image)**

- To: `@{outputs('Get_Visitor')?['body/vms_email']}`
- Subject: `QR Code Kunjungan Anda — PT Contoh Perusahaan`
- Body:

```html
<div style="font-family:Segoe UI,Arial;font-size:14px">
  <div style="background:#005A9E;color:#fff;padding:14px 20px">
    <h2 style="margin:0">Undangan Kunjungan</h2>
  </div>
  <div style="border:1px solid #EDEBE9;padding:20px">
    <p>Halo <b>@{outputs('Get_Visitor')?['body/vms_fullname']}</b>,</p>
    <p>Berikut QR Code untuk kunjungan Anda ke kantor kami:</p>
    <p style="text-align:center">
      <img src="@{outputs('Compose_QR_URL')}" alt="QR Code" width="300" height="300" />
    </p>
    <p><b>Visit ID:</b> @{triggerOutputs()?['body/vms_visitid']}</p>
    <p>Silakan tunjukkan QR ini kepada petugas Reception saat tiba.</p>
    <hr>
    <small>Visitor MGMT — PT Contoh Perusahaan · Jl. Contoh No. 1 Jakarta</small>
  </div>
</div>
```

- Is HTML: Yes.

**F. Terminate — Succeeded**

### 2.3 Retry
- Retry Exponential, 4x.
- Concurrency: OFF (default). Kalau volume tinggi → aktifkan Degree of parallelism = 10.

---

## FLOW 3 — `VMS - Laporan Harian 17:00`

**Tujuan:** Setiap hari jam 17:00, kirim ringkasan kunjungan hari ini ke `admin@company.com`.

### 3.1 Trigger

**Connector:** Schedule  
**Trigger:** `Recurrence`

| Setting | Value |
|---|---|
| Interval | 1 |
| Frequency | Day |
| Time zone | (UTC+07:00) Bangkok, Hanoi, Jakarta |
| At these hours | 17 |
| At these minutes | 0 |

### 3.2 Actions

**A. Initialize variable — `varToday`**  
Type: String, Value: `@{formatDateTime(utcNow(),'yyyy-MM-dd')}`

**B. Initialize variable — `varTodayStart`**  
Type: String, Value: `@{formatDateTime(convertFromUtc(utcNow(),'SE Asia Standard Time'),'yyyy-MM-ddT00:00:00')}`

**C. Initialize variable — `varTodayEnd`**  
Type: String, Value: `@{formatDateTime(convertFromUtc(utcNow(),'SE Asia Standard Time'),'yyyy-MM-ddT23:59:59')}`

**D. List rows — Visits Today**  
`Dataverse → List rows`  
- Table: `Visits`  
- Row count: `5000`  
- Select columns: `vms_visitid,vms_status,vms_checkin,vms_checkout,vms_department,vms_purpose,_vms_visitor_value,_vms_host_value`
- Filter rows: `vms_checkin ge @{variables('varTodayStart')} and vms_checkin le @{variables('varTodayEnd')}`
- Expand: `vms_Visitor($select=vms_fullname,vms_company,vms_phone),vms_Host($select=fullname,internalemailaddress)`
- Sort: `vms_checkin asc`

**E. Select — flatten records**  
`Data Operation → Select`  
- From: `@{outputs('List_rows_-_Visits_Today')?['body/value']}`  
- Map:

| Key | Value |
|---|---|
| Waktu | `@{formatDateTime(item()?['vms_checkin'],'HH:mm')}` |
| Visitor | `@{item()?['vms_Visitor/vms_fullname']}` |
| Perusahaan | `@{item()?['vms_Visitor/vms_company']}` |
| Host | `@{item()?['vms_Host/fullname']}` |
| Departemen | `@{item()?['vms_department@OData.Community.Display.V1.FormattedValue']}` |
| Keperluan | `@{item()?['vms_purpose']}` |
| Status | `@{item()?['vms_status@OData.Community.Display.V1.FormattedValue']}` |

**F. Create HTML table**  
`Data Operation → Create HTML table`  
- From: `@{body('Select')}`  
- Columns: **Automatic**

**G. Compose — Body Email**

```html
<div style="font-family:Segoe UI,Arial;font-size:13px">
  <div style="background:#005A9E;color:#fff;padding:12px 20px">
    <h2 style="margin:0">Laporan Harian Visitor — @{variables('varToday')}</h2>
  </div>
  <div style="border:1px solid #EDEBE9;padding:16px 20px">
    <p><b>Total Kunjungan:</b> @{length(outputs('List_rows_-_Visits_Today')?['body/value'])}</p>
    <style>
      table{border-collapse:collapse;width:100%;font-size:12px}
      th{background:#005A9E;color:#fff;padding:6px;text-align:left}
      td{border:1px solid #EDEBE9;padding:6px}
      tr:nth-child(even){background:#F8F8F8}
    </style>
    @{body('Create_HTML_table')}
    <p style="color:#605E5C;font-size:11px;margin-top:14px">
      Auto-generated by Power Automate · Visitor MGMT
    </p>
  </div>
</div>
```

**H. Send Email V2**

- To: `admin@company.com`  
- CC: `security@company.com;reception@company.com`  
- Subject: `[Laporan Harian] Visitor — @{variables('varToday')}`  
- Body: `@{outputs('Compose_-_Body_Email')}`  
- Is HTML: Yes  
- Importance: Normal  
- Attachment (optional):

| Name | Content |
|---|---|
| `Visitor_@{variables('varToday')}.csv` | `@{base64(concat('Waktu,Visitor,Perusahaan,Host,Departemen,Keperluan,Status', decodeUriComponent('%0A'), join(select(body('Select'), concat(item()?['Waktu'], ',', item()?['Visitor'], ',', item()?['Perusahaan'], ',', item()?['Host'], ',', item()?['Departemen'], ',', item()?['Keperluan'], ',', item()?['Status'])), decodeUriComponent('%0A'))))}` |

**I. Terminate — Succeeded**

### 3.3 Error Handling
- Kondisi jika `length(...)==0` → kirim email "Tidak ada kunjungan hari ini."
- Scope Try-Catch, catch action: `Send email` ke `admin@company.com` dengan `@{result('Scope_Main')}`.

---

## Konvensi Umum

| Setting | Value |
|---|---|
| Timezone | `SE Asia Standard Time` (UTC+7) |
| Retry | Exponential (4, PT10S) |
| Analytics | Enabled |
| Owner | Service Account `svc-vms@company.com` |
| Sharing | Co-owner: Admin group `VMS-Admins` |
| Environment Variables | `env_AdminEmail`, `env_QRBaseUrl` |

**Environment Variables (recommended):**

| Name | Data type | Default | Note |
|---|---|---|---|
| `env_AdminEmail` | Text | `admin@company.com` | |
| `env_QRBaseUrl` | Text | `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=` | |
| `env_ReportRecipients` | Text | `admin@company.com;security@company.com` | |
| `env_Timezone` | Text | `SE Asia Standard Time` | |
