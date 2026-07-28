# ERP System — Google Apps Script

> Internal ERP untuk IT Services / Software House. Skala kecil (Fase MVP), Google Sheets sebagai primary database, dengan arsitektur ready untuk migrasi ke Cloud SQL di masa depan.

## Executive Summary

**Domain**: IT Services / Software House (sprint-based project delivery, developer allocation)

**Scale (12–24 bulan pertama)**:
- < 50 concurrent users
- < 100 proyek/tahun
- < 5.000 transaksi/bulan

**Tech Stack**:
- Backend: Google Apps Script (ES6)
- Frontend: HTML Service + Bootstrap 5 + Vanilla JS + Chart.js + Material Icons
- Database: **Google Sheets** (primary), Google Drive (files), PropertiesService (config)
- Auth: Custom (email + hashed password) — Google SSO opsional Phase 2

**MVP Modules (Phase 1)**:
1. Authentication + RBAC
2. Employee Management
3. Client Management
4. Project Management (dengan Milestone)
5. Project Assignment (many-to-many, multi-role)
6. Budget & Expense Tracking (1 finance module gabungan)
7. Dashboard executive minimal + Notifications

---

## Dokumen Perencanaan

Baca berurutan sebelum memulai coding:

1. [`docs/01-analysis-and-requirements.md`](docs/01-analysis-and-requirements.md) — Business Analysis + Functional Requirements
2. [`docs/02-database-and-relationships.md`](docs/02-database-and-relationships.md) — Database Design + ER Diagram + Referential Integrity Strategy
3. [`docs/03-ui-and-workflows.md`](docs/03-ui-and-workflows.md) — UI Design + Business Workflows (Happy/Alt/Error path)
4. [`docs/04-architecture-and-api.md`](docs/04-architecture-and-api.md) — Folder Structure + Service/API Design
5. [`docs/05-validation-security-risks.md`](docs/05-validation-security-risks.md) — Validation + Security + Risks & Edge Cases
6. [`docs/06-implementation-roadmap.md`](docs/06-implementation-roadmap.md) — Sprint-by-sprint Implementation Plan

---

## Key Architectural Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Primary Database | Google Sheets | Budget = 0, scale kecil, familiar bagi tim non-teknis |
| Backend Language | Apps Script ES6 (V8) | Native Google Workspace integration |
| Frontend Approach | Server-rendered HTML Service + progressive JS | Simpler for internal ERP, no build step |
| Auth Strategy | Custom email/password + PropertiesService session | Menghindari OAuth complexity di MVP |
| ID Generation | ULID-style timestamp + random suffix | Sortable, no collision, no locking needed |
| Migration Ready | Repository Pattern dengan `SheetRepository` interface | Bisa swap ke `SqlRepository` tanpa ubah service layer |

---

## Migration Path (Future)

Ketika mencapai salah satu threshold berikut, migrasi ke **Cloud SQL PostgreSQL** direkomendasikan:
- Total records aktif > 20.000 per tabel
- Concurrent writes menyebabkan lock timeout > 5x/hari
- Query dashboard > 3 detik konsisten
- User aktif harian > 30 orang

Karena kita gunakan **Repository Pattern** sejak awal, migrasi cukup ganti implementasi `SheetRepository` → `SqlRepository`. Service layer, controller, dan UI tidak berubah.

---

## Status

**Current Phase**: Planning (awaiting approval)

**Next**: Setelah semua 6 dokumen di-review & disetujui, mulai coding Phase 1 sesuai roadmap.
