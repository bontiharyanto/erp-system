# 01 - Dataverse Schema

**App:** Visitor Management System  
**Publisher Prefix:** `vms`  
**Solution Name:** `VisitorManagementSystem`  
**Solution Display Name:** Visitor MGMT  
**Environment:** Prod / UAT / Dev

> Semua tabel dibuat sebagai **Standard Table** di solution `VisitorManagementSystem` dengan publisher prefix `vms`.  
> Ownership: **User or Team** (kecuali `tblEmployee` = Organization).  
> Enable: **Auditing = ON**, **Change Tracking = ON**, **Attachments = ON** untuk `tblVisit` & `tblVisitor`.

---

## 1. Tabel `vms_tblVisitor`

| Logical Name | Display Name | Data Type | Format / Setting | Required | Note |
|---|---|---|---|---|---|
| `vms_visitorid` | Visitor ID | Unique Identifier (GUID) | Primary Key, Auto | System | Primary column |
| `vms_fullname` | Full Name | Text (String) | Max 100 | Business Required | Primary Name column (`PrimaryName`) |
| `vms_phone` | Phone | Text (String) | Phone, Max 20 | Business Required | Regex `^(\+62|0)8[0-9]{8,12}$` |
| `vms_email` | Email | Text (String) | Email, Max 100 | Optional | |
| `vms_company` | Company | Text (String) | Max 150 | Business Required | |
| `vms_photo` | Photo | Image | Primary Image = TRUE | Optional | Enable "Can store full image" |
| `vms_idtype` | ID Type | Choice (OptionSet) | Global: KTP, SIM, Passport, Other | Optional | |
| `vms_idnumber` | ID Number | Text (String) | Max 30 | Optional | |
| `vms_blacklist` | Blacklist | Yes/No | Default: No | System | Untuk block visitor |

**Alternate Key:** `vms_phone` (Unique).  
**Index tambahan:** `vms_fullname`, `vms_company`.

---

## 2. Tabel `vms_tblVisit`

| Logical Name | Display Name | Data Type | Format / Setting | Required | Note |
|---|---|---|---|---|---|
| `vms_visitid` | Visit ID | Unique Identifier (GUID) | Primary Key, Auto | System | |
| `vms_name` | Visit Reference | Text | Auto Number `VST-{SEQNUM:00000}-{DATETIMEUTC:yyyyMMdd}` | System | Primary Name column |
| `vms_visitor` | Visitor | Lookup → `vms_tblVisitor` | Single | Business Required | Relasi N:1 |
| `vms_host` | Host | Lookup → `systemuser` | Single | Business Required | User internal |
| `vms_purpose` | Purpose | Text (Multiline) | Max 500 | Conditional | Wajib jika Status=CHECKED_IN (Business Rule) |
| `vms_department` | Department | Text | Max 100 | Business Required | Auto-set dari Host.Department |
| `vms_checkin` | Check In | DateTime | User Local, Format: DateAndTime | Optional | |
| `vms_checkout` | Check Out | DateTime | User Local, Format: DateAndTime | Optional | |
| `vms_status` | Status | Choice (Local) | SCHEDULED=100000000, CHECKED_IN=100000001, CHECKED_OUT=100000002, CANCELLED=100000003 | Business Required | Default: SCHEDULED |
| `vms_qrurl` | QR Code URL | Text (URL) | Max 500 | System | Diisi via Power Automate |
| `vms_duration` | Duration (min) | Whole Number | Calculated | System | `DiffInMinutes(CheckOut, CheckIn)` |
| `vms_prereg` | Pre-Register | Lookup → `vms_tblPreRegister` | Optional | Optional | |

**Calculated Field `vms_duration`:**

```
IF(
  AND(NOT ISNULL(vms_checkout), NOT ISNULL(vms_checkin)),
  DIFFINMINUTES(vms_checkout, vms_checkin),
  0
)
```

**Enable:** Auditing = TRUE, Duplicate Detection = ON (Visitor + CheckIn same day).

---

## 3. Tabel `vms_tblEmployee`

| Logical Name | Display Name | Data Type | Format / Setting | Required | Note |
|---|---|---|---|---|---|
| `vms_employeeid` | Employee ID | Unique Identifier (GUID) | Primary Key, Auto | System | |
| `vms_name` | Name | Text | Max 100 | Business Required | Primary Name column |
| `vms_email` | Email | Text | Email, Max 100 | Business Required | Alternate Key (Unique) |
| `vms_department` | Department | Choice (Global) `vms_gopt_Department` | IT=1, HR=2, Finance=3, Operation=4, Marketing=5, Security=6 | Business Required | |
| `vms_position` | Position | Text | Max 100 | Optional | |
| `vms_phoneext` | Phone Ext | Text | Max 10 | Optional | |
| `vms_userlink` | AD User | Lookup → `systemuser` | Optional | Optional | Link ke Azure AD |
| `vms_active` | Active | Yes/No | Default: Yes | System | |

**Ownership:** Organization (bukan User).  
**Alternate Key:** `vms_email`.

---

## 4. Tabel `vms_tblPreRegister`

| Logical Name | Display Name | Data Type | Format / Setting | Required | Note |
|---|---|---|---|---|---|
| `vms_preregid` | PreReg ID | Unique Identifier (GUID) | Primary Key, Auto | System | |
| `vms_name` | Pre-Register Reference | Text | Auto Number `PRE-{SEQNUM:00000}` | System | Primary Name |
| `vms_visitor` | Visitor | Lookup → `vms_tblVisitor` | Single | Business Required | |
| `vms_visitdate` | Visit Date | Date Only | User Local | Business Required | |
| `vms_visittime` | Visit Time | Text | Format HH:mm | Optional | |
| `vms_host` | Host | Lookup → `systemuser` | Single | Business Required | |
| `vms_status` | Status | Choice (Local) | PENDING=1, NOTIFIED=2, USED=3, EXPIRED=4 | Business Required | Default: PENDING |
| `vms_qrurl` | QR Code URL | Text (URL) | Max 500 | System | |
| `vms_notes` | Notes | Text (Multiline) | Max 1000 | Optional | |

---

## 5. Global Choices (Option Sets)

### `vms_gopt_Department`
| Label | Value |
|---|---|
| IT | 1 |
| HR | 2 |
| Finance | 3 |
| Operation | 4 |
| Marketing | 5 |
| Security | 6 |

### `vms_gopt_IDType`
| Label | Value |
|---|---|
| KTP | 1 |
| SIM | 2 |
| Passport | 3 |
| Other | 99 |

---

## 6. Relationships (Relasi)

| From (N) | To (1) | Relationship Name | Behavior |
|---|---|---|---|
| `vms_tblVisit` | `vms_tblVisitor` | `vms_visit_visitor` | Parental (Cascade Delete: Restrict) |
| `vms_tblVisit` | `systemuser` (Host) | `vms_visit_host_user` | Referential |
| `vms_tblVisit` | `vms_tblPreRegister` | `vms_visit_prereg` | Referential |
| `vms_tblPreRegister` | `vms_tblVisitor` | `vms_prereg_visitor` | Parental (Cascade Restrict) |
| `vms_tblPreRegister` | `systemuser` (Host) | `vms_prereg_host_user` | Referential |
| `vms_tblEmployee` | `systemuser` | `vms_employee_user` | Referential |

**ERD (ASCII):**

```
+------------------+        +---------------+        +------------------+
| vms_tblVisitor   | 1----N | vms_tblVisit  | N----1 | systemuser(Host) |
+------------------+        +---------------+        +------------------+
        1                          N
        |                          |
        N                          1
+---------------------+     +---------------------+
| vms_tblPreRegister  |1---N| vms_tblVisit(link)  |
+---------------------+     +---------------------+

+------------------+        +------------+
| vms_tblEmployee  | N----1 | systemuser |
+------------------+        +------------+
```

---

## 7. Business Rule: `BR_PurposeRequiredWhenCheckedIn`

**Entity:** `vms_tblVisit`  
**Scope:** Entity  
**Trigger:** On Change of `vms_status`, `vms_purpose`

**Flow (Business Rule Designer):**

```
[Condition] IF vms_status EQUALS CHECKED_IN (100000001)
   ├── [Action] Set Business Required → vms_purpose = Business Required
   ├── [Action] Set Field Value       → vms_checkin = Now() (jika NULL)
   └── [Recommendation] Message: "Purpose wajib diisi sebelum Check-In."
[ELSE]
   └── [Action] Set Business Required → vms_purpose = Not Required
```

**XML Export (referensi):**

```xml
<BusinessRule name="BR_PurposeRequiredWhenCheckedIn"
              entity="vms_tblvisit"
              scope="Entity"
              status="Activated">
  <Condition>
    <FieldEqualsValue field="vms_status" value="100000001" />
  </Condition>
  <Actions>
    <SetBusinessRequired field="vms_purpose" required="ApplicationRequired" />
    <SetValue field="vms_checkin" expression="Now()" />
  </Actions>
  <ElseActions>
    <SetBusinessRequired field="vms_purpose" required="None" />
  </ElseActions>
</BusinessRule>
```

---

## 8. Additional Business Rules (Bonus)

### `BR_BlockBlacklistedVisitor`
- **Trigger:** On Change of `vms_visitor`
- **Action:** IF `vms_visitor.vms_blacklist = Yes` → Show Error "Visitor ini di-blacklist. Hubungi Security."

### `BR_AutoDepartmentFromHost`
- **Trigger:** On Change of `vms_host`
- **Action:** Set `vms_department = vms_host.systemuser.department`.

---

## 9. Views (Saved Queries)

| View Name | Table | Filter | Columns |
|---|---|---|---|
| Active Visits Today | `vms_tblVisit` | `Status = CHECKED_IN AND CheckIn = Today` | Visitor, Host, Purpose, CheckIn |
| Scheduled Today | `vms_tblVisit` | `Status = SCHEDULED AND CreatedOn = Today` | Visitor, Host, Department |
| My Visits (Host) | `vms_tblVisit` | `Host = CurrentUser` | Visitor, Status, CheckIn |
| Recent 30 Days | `vms_tblVisit` | `CreatedOn > Today-30` | All |
| Blacklisted Visitor | `vms_tblVisitor` | `Blacklist = Yes` | Name, Phone, Company |

---

## 10. Auditing Configuration

Global Setting → **System Settings > Auditing = ON**  
Enable audit pada tabel:
- `vms_tblVisit` → **ALL FIELDS**
- `vms_tblVisitor` → Fields: FullName, Phone, Blacklist
- `vms_tblEmployee` → Fields: Department, Active

Retention: 365 hari.
