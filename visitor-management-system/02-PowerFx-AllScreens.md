# 02 - PowerFx (All Screens)

**App Name:** Visitor Management System  
**App Type:** Canvas App - Tablet Layout (1366 x 768)  
**Theme:** Brand `#005A9E`  
**Data Sources:** `vms_tblVisitor`, `vms_tblVisit`, `vms_tblEmployee`, `vms_tblPreRegister`, `Users` (Office 365 Users), `Office365Outlook`

---

## App-Level Formulas

### `App.OnStart`

```powerapp
// ===== THEME / BRAND =====
Set(gblBrand, {
    Primary:   ColorValue("#005A9E"),
    PrimaryHv: ColorValue("#00417A"),
    Accent:    ColorValue("#F5A623"),
    Success:   ColorValue("#2E8B57"),
    Danger:    ColorValue("#D13438"),
    Warning:   ColorValue("#F0AD4E"),
    Bg:        ColorValue("#F3F2F1"),
    Card:      ColorValue("#FFFFFF"),
    Text:      ColorValue("#201F1E"),
    Muted:     ColorValue("#605E5C")
});

// ===== TEXT (i18n - Indonesia) =====
Set(gblTxt, {
    AppTitle:      "Visitor Management System",
    CheckIn:       "Check In",
    CheckOut:      "Check Out",
    Dashboard:     "Dasbor",
    Admin:         "Admin",
    Search:        "Cari nomor telepon...",
    NewVisitor:    "Daftar Visitor Baru",
    Submit:        "Kirim",
    Cancel:        "Batal",
    ScanQR:        "Pindai QR",
    ConfirmOut:    "Konfirmasi Check-Out",
    ExportExcel:   "Ekspor ke Excel",
    NoData:        "Belum ada data",
    Required:      "Wajib diisi",
    SuccessCheckIn:"Check-In berhasil. QR sudah dikirim.",
    SuccessCheckOut:"Check-Out berhasil. Terima kasih.",
    ErrorGeneric:  "Terjadi kesalahan. Coba lagi."
});

// ===== USER & ROLE =====
Set(gblUser, {
    Email:       User().Email,
    FullName:    User().FullName,
    Image:       User().Image
});

// Role dihitung dari Dataverse role (approx by email domain lookup).
Set(gblRole,
    Switch(
        LookUp(vms_tblEmployees, 'Email' = gblUser.Email, 'Department').Value,
        "IT",           "Admin",
        "Security",     "Security",
        "HR",           "Reception",
                        "Employee"
    )
);
Set(gblIsAdmin,     gblRole = "Admin");
Set(gblIsReception, gblRole = "Reception" || gblIsAdmin);
Set(gblIsSecurity,  gblRole = "Security" || gblIsAdmin);

// ===== KOLEKSI EMPLOYEE (untuk cmbHost) =====
ClearCollect(colEmployees,
    ShowColumns(
        Filter(vms_tblEmployees, 'Active' = 'Active (vms_tblEmployees)'.Yes),
        "vms_employeeid","Name","Email",
        "Department"
    )
);

// ===== NAVIGATION DEFAULT =====
Navigate(scnCheckIn, ScreenTransition.None);
```

### `App.OnError`

```powerapp
Notify(
    Concatenate(gblTxt.ErrorGeneric, " (", FirstError.Message, ")"),
    NotificationType.Error, 4000
)
```

### `App.Formulas` (Named Formulas)

```powerapp
// Reusable formulas (Named Formulas / Power Fx feature)
fxToday = Today();
fxNow   = Now();
fxIsHostMe(host_lookup) = host_lookup.Email = User().Email;
fxQRUrl(visitid) = "https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=" & visitid;
fxStatusColor(status_txt) =
    Switch(status_txt,
        "SCHEDULED",   ColorValue("#F0AD4E"),
        "CHECKED_IN",  ColorValue("#2E8B57"),
        "CHECKED_OUT", ColorValue("#605E5C"),
        "CANCELLED",   ColorValue("#D13438"),
        ColorValue("#8A8886")
    );
```

---

## SCREEN 1 — `scnCheckIn`

**Fill:** `gblBrand.Bg`

### Controls

| Control | Type | Key Props |
|---|---|---|
| `hdrCheckIn` | Rectangle + Label | Fill=`gblBrand.Primary` |
| `lblTitle` | Label | Text=`gblTxt.CheckIn`, Color=White |
| `txtPhone` | Text Input | HintText=`gblTxt.Search`, Format=Phone |
| `galVisitor` | Gallery (Vertical) | Items=lihat rumus |
| `frmVisitor` | Edit Form | DataSource=`vms_tblVisitors`, Visible=lihat rumus |
| `frmVisit` | Edit Form | DataSource=`vms_tblVisits` |
| `cmbHost` | Combo Box | Items=`colEmployees` |
| `camSelfie` | Camera | StreamRate=1000 |
| `btnSubmit` | Button | Text=`gblTxt.Submit` |
| `imgQR` | Image | Image=lihat rumus |
| `lblQRInfo` | Label | Visible=`!IsBlank(varNewVisitId)` |

---

### `scnCheckIn.OnVisible`

```powerapp
Set(varSelectedVisitor, Blank());
Set(varNewVisitId, Blank());
Set(varPhotoData, Blank());
Reset(txtPhone);
Reset(cmbHost);
NewForm(frmVisitor);
NewForm(frmVisit);
```

---

### `txtPhone.OnChange`

```powerapp
// Delegation-safe: StartsWith didukung Dataverse untuk Text field.
Set(varPhoneQuery, Trim(Self.Text));
```

---

### `galVisitor.Items`  ⭐ Delegation-Friendly

```powerapp
// Menggunakan StartsWith → delegable ke Dataverse (bukan Search()).
If(
    Len(txtPhone.Text) >= 3,
    Filter(
        vms_tblVisitors,
        StartsWith(Phone, txtPhone.Text)
        || StartsWith(FullName, txtPhone.Text)
    ),
    FirstN(vms_tblVisitors, 0)   // kosong sampai user ketik >=3 char
)
```

### `galVisitor.OnSelect`

```powerapp
Set(varSelectedVisitor, ThisItem);
EditForm(frmVisitor);
```

### Item Template (Label FullName, Phone, Company) → standar.

---

### `frmVisitor.Item`

```powerapp
Coalesce(varSelectedVisitor, Defaults(vms_tblVisitors))
```

### `frmVisitor.DefaultMode`

```powerapp
If(IsBlank(varSelectedVisitor), FormMode.New, FormMode.View)
```

### `frmVisitor.Visible`

```powerapp
Len(txtPhone.Text) >= 3
```

---

### `camSelfie.OnSelect`

```powerapp
Set(varPhotoData, camSelfie.Photo);
Notify("Foto berhasil diambil.", NotificationType.Success, 2000);
```

---

### `cmbHost.Items`

```powerapp
colEmployees                              // Sudah dikoleksi di App.OnStart
```

### `cmbHost.DisplayFields` / `SearchFields`

```
["Name","Email"]      // DisplayFields
["Name","Email","Department"]   // SearchFields
```

---

### `btnSubmit.DisplayMode`

```powerapp
If(
    !IsBlank(txtPhone.Text)
    && !IsBlank(cmbHost.Selected)
    && !IsBlank(varPhotoData)
    && (frmVisitor.Valid || !IsBlank(varSelectedVisitor)),
    DisplayMode.Edit,
    DisplayMode.Disabled
)
```

### `btnSubmit.OnSelect`  ⭐ Logic Utama

```powerapp
// 1) Blacklist guard
If(
    !IsBlank(varSelectedVisitor) && varSelectedVisitor.Blacklist = 'Blacklist (vms_tblVisitors)'.Yes,
    Notify("Visitor ini di-blacklist. Hubungi Security.", NotificationType.Error, 5000);
    Exit()
);

// 2) Buat / update visitor
Set(varVisitorRec,
    If(
        IsBlank(varSelectedVisitor),
        Patch(
            vms_tblVisitors,
            Defaults(vms_tblVisitors),
            {
                FullName: frmVisitor.LastSubmit.FullName,
                Phone:    txtPhone.Text,
                Email:    frmVisitor.LastSubmit.Email,
                Company:  frmVisitor.LastSubmit.Company,
                Photo:    varPhotoData
            }
        ),
        Patch(
            vms_tblVisitors,
            varSelectedVisitor,
            { Photo: varPhotoData }
        )
    )
);

// 3) Ambil host record (systemuser)
Set(varHostUser, LookUp(Users, Mail = cmbHost.Selected.Email));

// 4) Patch tblVisit
Set(varNewVisit,
    Patch(
        vms_tblVisits,
        Defaults(vms_tblVisits),
        {
            Visitor:    varVisitorRec,
            Host:       varHostUser,
            Purpose:    frmVisit.LastSubmit.Purpose,
            Department: cmbHost.Selected.Department,
            CheckIn:    Now(),
            Status:     'Status (vms_tblVisits)'.CHECKED_IN
        }
    )
);
Set(varNewVisitId, varNewVisit.'Visit ID');

// 5) Update QR URL
Patch(
    vms_tblVisits, varNewVisit,
    { 'QR Code URL': fxQRUrl(varNewVisitId) }
);

// 6) Notify + reset form
Notify(gblTxt.SuccessCheckIn, NotificationType.Success, 4000);
ResetForm(frmVisitor); ResetForm(frmVisit); Reset(txtPhone); Reset(cmbHost);
Set(varSelectedVisitor, Blank());
Set(varPhotoData, Blank());
```

---

### `imgQR.Image`

```powerapp
If(!IsBlank(varNewVisitId), fxQRUrl(varNewVisitId), "")
```

### `imgQR.Visible`

```powerapp
!IsBlank(varNewVisitId)
```

### `lblQRInfo.Text`

```powerapp
"Visitor ID: " & varNewVisitId & Char(10) &
"Tunjukkan QR ini saat Check-Out."
```

---

## SCREEN 2 — `scnCheckOut`

### Controls

| Control | Type | Key Props |
|---|---|---|
| `hdrCheckOut` | Header | Fill=`gblBrand.Primary` |
| `btnScan` | Button | Text=`gblTxt.ScanQR` |
| `barScanner` | Barcode Reader | BarcodeType=QR |
| `galActiveVisits` | Gallery | Items=lihat rumus |
| `lblSelected` | Label | Text=lihat rumus |
| `btnConfirmCheckOut` | Button | Text=`gblTxt.ConfirmOut` |

### `scnCheckOut.OnVisible`

```powerapp
Set(varScanResult, Blank());
Set(varActiveVisit, Blank());
Refresh(vms_tblVisits);
```

### `btnScan.OnSelect`

```powerapp
// Menampilkan barcode scanner (di container overlay).
UpdateContext({ locScannerVisible: true });
```

### `barScanner.OnScan`

```powerapp
Set(varScanResult, First(barScanner.Barcodes).Value);
UpdateContext({ locScannerVisible: false });

// LookUp Delegable (equality on GUID)
Set(varActiveVisit,
    LookUp(
        vms_tblVisits,
        'Visit ID' = GUID(varScanResult)
        && Status = 'Status (vms_tblVisits)'.CHECKED_IN
    )
);

If(
    IsBlank(varActiveVisit),
    Notify("QR tidak valid atau visitor sudah Check-Out.", NotificationType.Error, 4000),
    Notify("Visitor ditemukan: " & varActiveVisit.Visitor.FullName, NotificationType.Success, 2500)
)
```

### `galActiveVisits.Items`  ⭐ Delegable

```powerapp
// Filter equality on Choice + DateAdd(Today,0) → Delegable.
SortByColumns(
    Filter(
        vms_tblVisits,
        Status = 'Status (vms_tblVisits)'.CHECKED_IN
        && CheckIn >= DateAdd(Today(), -1, TimeUnit.Days)
    ),
    "CheckIn", SortOrder.Descending
)
```

### `galActiveVisits.OnSelect`

```powerapp
Set(varActiveVisit, ThisItem)
```

### `lblSelected.Text`

```powerapp
If(
    IsBlank(varActiveVisit),
    "Pilih visitor atau pindai QR.",
    "Terpilih: " & varActiveVisit.Visitor.FullName &
    " | Host: " & varActiveVisit.Host.'Full Name' &
    " | In: " & Text(varActiveVisit.CheckIn, "[$-id-ID]dd/mm/yyyy HH:mm")
)
```

### `btnConfirmCheckOut.DisplayMode`

```powerapp
If(!IsBlank(varActiveVisit), DisplayMode.Edit, DisplayMode.Disabled)
```

### `btnConfirmCheckOut.OnSelect`

```powerapp
Patch(
    vms_tblVisits, varActiveVisit,
    {
        CheckOut: Now(),
        Status:   'Status (vms_tblVisits)'.CHECKED_OUT
    }
);
Notify(gblTxt.SuccessCheckOut, NotificationType.Success, 4000);
Set(varActiveVisit, Blank());
Set(varScanResult, Blank());
Refresh(vms_tblVisits);
```

---

## SCREEN 3 — `scnDashboard`

### Controls

| Control | Type | Key Props |
|---|---|---|
| `dpkStartDate` | Date Picker | DefaultDate=`DateAdd(Today(),-7,TimeUnit.Days)` |
| `dpkEndDate` | Date Picker | DefaultDate=`Today()` |
| `btnApply` | Button | Text="Terapkan" |
| `cardTotal` | Card (Container) | |
| `cardActive` | Card | |
| `cardAvgDur` | Card | |
| `chartByDept` | Column Chart | Items=`colByDept` |
| `chartByStatus` | Pie Chart | Items=`colByStatus` |
| `galTopCompany` | Gallery | Items=`colTopCompany` |
| `galRecent` | Gallery | Items=`colRecent` |
| `btnExport` | Button | Text=`gblTxt.ExportExcel` |

### `scnDashboard.OnVisible`

```powerapp
// Guard visibility di Tab (lihat 04-Security-Roles.md).
Select(btnApply);
```

### `btnApply.OnSelect`  ⭐ Logic Utama

```powerapp
// Delegable: filter tanggal & sort di server.
ClearCollect(
    colFilteredVisits,
    Filter(
        vms_tblVisits,
        CheckIn >= dpkStartDate.SelectedDate
        && CheckIn <= DateAdd(dpkEndDate.SelectedDate, 1, TimeUnit.Days)
    )
);

// KPI
Set(varTotal,   CountRows(colFilteredVisits));
Set(varActive,  CountRows(Filter(colFilteredVisits, Status = 'Status (vms_tblVisits)'.CHECKED_IN)));
Set(varAvgDur,
    Round(
        Average(
            Filter(colFilteredVisits, !IsBlank(CheckOut)),
            DateDiff(CheckIn, CheckOut, TimeUnit.Minutes)
        ), 0
    )
);

// GroupBy Department (chartByDept)
ClearCollect(
    colByDept,
    AddColumns(
        GroupBy(colFilteredVisits, "Department", "grp"),
        "Jumlah", CountRows(grp)
    )
);

// GroupBy Status (chartByStatus)
ClearCollect(
    colByStatus,
    AddColumns(
        GroupBy(
            AddColumns(colFilteredVisits, "StatusText", Text(Status)),
            "StatusText", "grp2"
        ),
        "Jumlah", CountRows(grp2)
    )
);

// TopCompany (join via Visitor)
ClearCollect(
    colTopCompany,
    FirstN(
        SortByColumns(
            AddColumns(
                GroupBy(
                    AddColumns(colFilteredVisits, "CompanyName", Visitor.Company),
                    "CompanyName", "grp3"
                ),
                "Jumlah", CountRows(grp3)
            ),
            "Jumlah", SortOrder.Descending
        ),
        5
    )
);

// Recent 10
ClearCollect(
    colRecent,
    FirstN(SortByColumns(colFilteredVisits, "CheckIn", SortOrder.Descending), 10)
);
```

### `cardTotal.Text` / `cardActive.Text` / `cardAvgDur.Text`

```powerapp
"Total Kunjungan: "     & varTotal
"Sedang di Kantor: "    & varActive
"Rata-rata Durasi: "    & varAvgDur & " menit"
```

### `chartByDept.Items` / `chartByStatus.Items`

```powerapp
colByDept
colByStatus
```

### `galTopCompany.Items`

```powerapp
colTopCompany
```

### Template `galTopCompany` label:

```powerapp
ThisItem.CompanyName & "  —  " & ThisItem.Jumlah & " kunjungan"
```

### `galRecent.Items`

```powerapp
colRecent
```

### `btnExport.OnSelect`  ⭐ Export ke Excel

```powerapp
// Menggunakan Office365Outlook untuk kirim CSV/Excel attachment.
Office365Outlook.SendEmailV2(
    User().Email,
    "Laporan Visitor " & Text(dpkStartDate.SelectedDate,"dd-mm-yyyy") &
        " s/d " & Text(dpkEndDate.SelectedDate,"dd-mm-yyyy"),
    "Terlampir laporan visitor. — Visitor MGMT",
    {
        Attachments: Table({
            Name: "Laporan_Visitor.csv",
            ContentBytes: Concatenate(
                "VisitID,Visitor,Company,Host,Department,CheckIn,CheckOut,Status" & Char(10),
                Concat(
                    colFilteredVisits,
                    ThisRecord.'Visit ID' & "," &
                    ThisRecord.Visitor.FullName & "," &
                    ThisRecord.Visitor.Company & "," &
                    ThisRecord.Host.'Full Name' & "," &
                    ThisRecord.Department & "," &
                    Text(ThisRecord.CheckIn,"yyyy-mm-dd HH:mm") & "," &
                    Text(ThisRecord.CheckOut,"yyyy-mm-dd HH:mm") & "," &
                    Text(ThisRecord.Status) & Char(10)
                )
            )
        })
    }
);
Notify("Laporan dikirim ke email Anda.", NotificationType.Success, 3000)
```

---

## SCREEN 4 — `scnAdmin`

### Controls

| Control | Type | Key Props |
|---|---|---|
| `tabAdmin` | Container | Visible=`gblIsAdmin` |
| `galEmployee` | Gallery | Items=`colEmployees` |
| `frmEmployee` | Edit Form | DataSource=`vms_tblEmployees` |
| `btnNewEmp` / `btnSaveEmp` / `btnDelEmp` | Buttons | |
| `galAudit` | Gallery | Items=lihat rumus |
| `dpkAuditFrom` / `dpkAuditTo` | Date Picker | |

### `scnAdmin.OnVisible`

```powerapp
If(
    !gblIsAdmin,
    Notify("Akses ditolak.", NotificationType.Error, 3000);
    Navigate(scnCheckIn)
);
ClearCollect(colEmployees, vms_tblEmployees);
```

### `galEmployee.OnSelect`

```powerapp
Set(varSelEmp, ThisItem); EditForm(frmEmployee);
```

### `frmEmployee.Item`

```powerapp
Coalesce(varSelEmp, Defaults(vms_tblEmployees))
```

### `btnNewEmp.OnSelect`

```powerapp
Set(varSelEmp, Blank()); NewForm(frmEmployee);
```

### `btnSaveEmp.OnSelect`

```powerapp
SubmitForm(frmEmployee);
```

### `frmEmployee.OnSuccess`

```powerapp
Notify("Karyawan tersimpan.", NotificationType.Success);
Collect(colEmployees, frmEmployee.LastSubmit);
Set(varSelEmp, Blank()); NewForm(frmEmployee);
```

### `btnDelEmp.OnSelect`

```powerapp
If(
    !IsBlank(varSelEmp),
    Remove(vms_tblEmployees, varSelEmp);
    Remove(colEmployees, varSelEmp);
    Notify("Data karyawan dihapus.", NotificationType.Warning);
    Set(varSelEmp, Blank()); NewForm(frmEmployee)
);
```

### `galAudit.Items`  (Audit Log via Dataverse `audit` table)

```powerapp
// Data source: 'Audits' (system table) - filter untuk table Visits saja.
Filter(
    Audits,
    'Object Type' = "vms_tblvisit"
    && 'Created On' >= dpkAuditFrom.SelectedDate
    && 'Created On' <= DateAdd(dpkAuditTo.SelectedDate, 1, TimeUnit.Days)
)
```

### Template Audit item:

```powerapp
Text(ThisItem.'Created On', "[$-id-ID]dd/mm/yyyy HH:mm") &
"  |  " & ThisItem.'User Name'.'Full Name' &
"  |  " & ThisItem.'Operation'.Value &
"  |  " & ThisItem.'Attribute Mask'
```

---

## Navigation / Menu (Left Nav Container)

Semua tombol tab di container navigasi kiri:

| Button | Visible | OnSelect |
|---|---|---|
| `navCheckIn`  | `gblIsReception || gblIsSecurity || gblIsAdmin` | `Navigate(scnCheckIn, ScreenTransition.Fade)` |
| `navCheckOut` | `gblIsSecurity  || gblIsAdmin`                 | `Navigate(scnCheckOut,ScreenTransition.Fade)` |
| `navDashboard`| `gblIsAdmin`                                   | `Navigate(scnDashboard,ScreenTransition.Fade)` |
| `navAdmin`    | `gblIsAdmin`                                   | `Navigate(scnAdmin, ScreenTransition.Fade)` |

**Fill (aktif):**

```powerapp
If(App.ActiveScreen = scnCheckIn, gblBrand.PrimaryHv, gblBrand.Primary)
```

---

## Delegation Notes (Checklist)

- ✅ `StartsWith(Phone, txtPhone.Text)` → delegable Dataverse.
- ✅ `Filter(..., Status = ...)` pada Choice → delegable.
- ✅ `LookUp(..., 'Visit ID' = GUID(...))` → delegable (equality on PK).
- ✅ `Filter(..., CheckIn >= date && CheckIn <= date)` → delegable.
- ⚠️ `GroupBy` & `AddColumns` di-eksekusi client-side → gunakan pada koleksi (`colFilteredVisits`) bukan langsung ke source.
- ⚠️ `Search()` NON-delegable → hindari, ganti `StartsWith`.
- ⚠️ Naikkan **Data row limit** App Settings dari 500 → 2000 jika perlu.
