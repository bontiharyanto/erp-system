# 04 - Security & Roles

**Environment:** VMS-Prod / UAT / Dev  
**Publisher Prefix:** `vms`

> Setiap role dibuat di **Power Platform Admin Center → Environments → Settings → Users + permissions → Security roles**, kemudian di-add ke solution `VisitorManagementSystem`.

---

## Legenda Privilege Level

| Icon | Level | Deskripsi |
|---|---|---|
| ⚫ | None | Tidak ada akses |
| 🟡 | User | Own record only |
| 🟢 | BU | Business Unit records |
| 🟠 | Parent:Child BU | BU + child BU |
| 🔵 | Organization | Semua record |

Privilege = **C**reate, **R**ead, **W**rite, **D**elete, **A**ppend, **AppendTo**, A**s**sign, **S**hare.

---

## Role 1 — `VMS-Reception`

**Tujuan:** Petugas resepsionis melakukan Check-In/Check-Out visitor. Data lain read-only. Auto-filter data hari ini.

| Entity | C | R | W | D | A | AT | As | Sh |
|---|---|---|---|---|---|---|---|---|
| `vms_tblVisit` | 🔵 | 🔵 | 🔵 | 🟢 | 🔵 | 🔵 | ⚫ | 🟢 |
| `vms_tblVisitor` | 🔵 | 🔵 | 🔵 | 🟡 | 🔵 | 🔵 | ⚫ | 🟢 |
| `vms_tblEmployee` | ⚫ | 🔵 | ⚫ | ⚫ | ⚫ | 🔵 | ⚫ | ⚫ |
| `vms_tblPreRegister` | ⚫ | 🔵 | 🟢 | ⚫ | 🔵 | 🔵 | ⚫ | ⚫ |
| `systemuser` | ⚫ | 🔵 | ⚫ | ⚫ | ⚫ | 🔵 | ⚫ | ⚫ |

**Miscellaneous Privileges:** Basic User (`prvReadEntity`), `prvUseSharedApp`.

**Filter data hari ini** → gunakan **View "Today's Visits"** sebagai default view + **Row-Level Security** via `Business Unit + Modern App` cannot filter by date natively → gunakan **Model-driven View filter**:

```xml
<filter type="and">
  <condition attribute="vms_checkin" operator="today" />
</filter>
```

Untuk Canvas App → di `App.OnStart`:

```powerapp
If(gblRole = "Reception",
    ClearCollect(colScopedVisits,
        Filter(vms_tblVisits, CheckIn >= Today() && CheckIn < DateAdd(Today(),1,TimeUnit.Days))
    )
)
```

---

## Role 2 — `VMS-Security`

**Tujuan:** Petugas keamanan hanya bisa update `Status` (Check-Out) dan Read semua.

| Entity | C | R | W | D | A | AT | As | Sh |
|---|---|---|---|---|---|---|---|---|
| `vms_tblVisit` | ⚫ | 🔵 | 🟢* | ⚫ | ⚫ | ⚫ | ⚫ | ⚫ |
| `vms_tblVisitor` | ⚫ | 🔵 | ⚫ | ⚫ | ⚫ | ⚫ | ⚫ | ⚫ |
| `vms_tblEmployee` | ⚫ | 🔵 | ⚫ | ⚫ | ⚫ | ⚫ | ⚫ | ⚫ |
| `vms_tblPreRegister` | ⚫ | 🔵 | ⚫ | ⚫ | ⚫ | ⚫ | ⚫ | ⚫ |
| Audit | ⚫ | 🔵 | ⚫ | ⚫ | ⚫ | ⚫ | ⚫ | ⚫ |

*Field-Level Security (FLS)*  
Buat **Field Security Profile** `FSP-SecurityStaff`:

| Field | Can Read | Can Update | Can Create |
|---|---|---|---|
| `vms_tblVisit.vms_status` | ✅ | ✅ | ❌ |
| `vms_tblVisit.vms_checkout` | ✅ | ✅ | ❌ |
| `vms_tblVisit.vms_purpose` | ✅ | ❌ | ❌ |
| `vms_tblVisit.vms_department` | ✅ | ❌ | ❌ |

Sisanya default = Read only.

Set field `vms_status`, `vms_checkout` sebagai **Field Security = Enabled**.

---

## Role 3 — `VMS-Admin`

**Tujuan:** Full akses.

| Entity | Semua Privilege |
|---|---|
| `vms_tblVisit` | 🔵 all |
| `vms_tblVisitor` | 🔵 all |
| `vms_tblEmployee` | 🔵 all |
| `vms_tblPreRegister` | 🔵 all |
| Audit | 🔵 Read/Delete |
| Environment Variables | 🔵 CRUD |
| Business Rule / Flow | 🔵 CRUD |
| Field Security Profile | 🔵 CRUD |

Miscellaneous: `prvActOnBehalfOfAnotherUser` = ❌ (jangan aktifkan kecuali service account).

---

## Role 4 — `VMS-Employee`

**Tujuan:** Karyawan biasa. Hanya bisa lihat visit di mana `Host = dirinya`.

| Entity | C | R | W | D |
|---|---|---|---|---|
| `vms_tblVisit` | ⚫ | 🟡 (**Own**) | ⚫ | ⚫ |
| `vms_tblVisitor` | ⚫ | 🟢 | ⚫ | ⚫ |
| `vms_tblEmployee` | ⚫ | 🟢 | ⚫ | ⚫ |
| `vms_tblPreRegister` | 🟡 | 🟡 | 🟡 | 🟡 |

**Trik "Own" record:**  
Karena `vms_tblVisit` ownership = User/Team, dan **Owner** di-set otomatis ke **Host** via *classic workflow / Power Automate*:

Flow: `VMS - AutoAssign Visit Owner`
- Trigger: When row is created (Visits).
- Action: `Update a row` → `Owner` = `_vms_host_value`.

Dengan begini, privilege **User (Own)** = record milik user itu sendiri.  
Alternatif: gunakan **Access Team Template** `AT_VisitAccess` → auto-add Host sebagai member dengan Read privilege.

---

## Matriks Ringkas

| Fitur / Screen | Reception | Security | Admin | Employee |
|---|---|---|---|---|
| `scnCheckIn` (buat visit) | ✅ | ✅ (assist) | ✅ | ❌ |
| `scnCheckOut` (update status) | ✅ | ✅ | ✅ | ❌ |
| `scnDashboard` (analytics) | ❌ | ❌ | ✅ | ❌ |
| `scnAdmin` (kelola karyawan) | ❌ | ❌ | ✅ | ❌ |
| Lihat visit sendiri | ✅ | ✅ | ✅ | ✅ |
| Delete visit | ⚠️ own | ❌ | ✅ | ❌ |
| Export laporan | ❌ | ❌ | ✅ | ❌ |
| Audit log | ❌ | 🔍 read | ✅ | ❌ |

---

## PowerFx: Sembunyikan Tab Dashboard & Admin

### Deteksi role di `App.OnStart`

```powerapp
Set(gblRole,
    Switch(
        // Contoh: mapping berdasarkan Dataverse Security Role
        // Bisa juga pakai custom API atau tabel EmployeeRole
        LookUp(vms_tblEmployees, 'Email' = User().Email, 'Department').Value,
        "IT",       "Admin",
        "Security", "Security",
        "HR",       "Reception",
                    "Employee"
    )
);

Set(gblIsAdmin,     gblRole = "Admin");
Set(gblIsSecurity,  gblRole = "Security" || gblIsAdmin);
Set(gblIsReception, gblRole = "Reception" || gblIsAdmin);
Set(gblIsEmployee, !(gblIsAdmin || gblIsSecurity || gblIsReception));
```

### Visibility per Tab (Navigation)

```powerapp
// navCheckIn.Visible
gblIsReception || gblIsSecurity || gblIsAdmin

// navCheckOut.Visible
gblIsSecurity || gblIsAdmin

// navDashboard.Visible   ⭐ hanya Admin
gblIsAdmin

// navAdmin.Visible       ⭐ hanya Admin
gblIsAdmin
```

### Guard di dalam Screen (defense-in-depth)

```powerapp
// scnDashboard.OnVisible
If(!gblIsAdmin,
    Notify("Akses ditolak. Anda bukan Admin.", NotificationType.Error, 3000);
    Navigate(scnCheckIn, ScreenTransition.None)
);

// scnAdmin.OnVisible → sama
```

### Disable tombol Delete jika bukan Admin

```powerapp
// btnDelete.DisplayMode
If(gblIsAdmin, DisplayMode.Edit, DisplayMode.Disabled)
```

### Overlay label "Read Only"

```powerapp
// lblReadOnlyBadge.Visible
!gblIsAdmin
// lblReadOnlyBadge.Text
"MODE READ ONLY"
```

---

## Enable Auditing di `vms_tblVisit`

**Melalui Power Platform Admin Center:**

1. **Environment → Settings → Audit and logs → Audit settings**  
   - ✅ Start Auditing  
   - ✅ Log access  
   - ✅ Read logs  
   - Retention: **365 days**

2. **Table `vms_tblVisit`:**
   - Properties → Advanced options → **✅ Enable auditing**
   - Column-level audit: select all critical columns
     - `vms_status` ✅
     - `vms_checkin` ✅
     - `vms_checkout` ✅
     - `vms_purpose` ✅
     - `vms_visitor` ✅
     - `vms_host` ✅

3. **Table `vms_tblVisitor`:** enable auditing untuk `vms_blacklist`, `vms_fullname`, `vms_phone`.

4. **Table `vms_tblEmployee`:** enable auditing untuk `vms_department`, `vms_active`.

**Query Audit Log via Canvas App:**

```powerapp
// scnAdmin → galAudit.Items
Filter(
    Audits,
    'Object Type' = "vms_tblvisit"
    && 'Created On' >= dpkAuditFrom.SelectedDate
    && 'Created On' <= DateAdd(dpkAuditTo.SelectedDate,1,TimeUnit.Days)
)
```

**Audit Retention Policy (PowerShell):**

```powershell
# Modul: Microsoft.Xrm.Data.PowerShell
Connect-CrmOnline -ServerUrl "https://vms-prod.crm5.dynamics.com"
Set-CrmOrganizationSettings -Setting @{ AuditRetentionPeriodV2 = 365 }
```

---

## Assignment Group (Azure AD)

| Group Name | Members | Role Dataverse |
|---|---|---|
| `VMS-Admins` | IT Ops, Security Head | `VMS-Admin` |
| `VMS-Reception-Staff` | Reception desk | `VMS-Reception`, `Basic User` |
| `VMS-Security-Staff` | Security guards | `VMS-Security`, `Basic User` |
| `VMS-All-Employees` | All company | `VMS-Employee`, `Basic User` |

**Assign via PAC CLI:**

```bash
pac admin assign-group --environment "VMS-Prod" \
  --group "VMS-Admins" --role "VMS-Admin"
pac admin assign-group --environment "VMS-Prod" \
  --group "VMS-Reception-Staff" --role "VMS-Reception"
```

---

## Data Loss Prevention (DLP) Policy

**Policy Name:** `VMS-DLP-Prod`  
**Environment:** VMS-Prod

| Category | Connector |
|---|---|
| **Business** | Microsoft Dataverse, Office 365 Outlook, Microsoft Teams, Office 365 Users, SharePoint |
| **Non-Business** | (default) |
| **Blocked** | Twitter, Facebook, Custom connectors non-approved |

Prevents lateral data movement dari Dataverse ke connector Non-Business.
