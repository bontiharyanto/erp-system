/**
 * Demo / roleplay data seed.
 *
 * Populates a coherent scenario spanning employees, clients, projects,
 * milestones, and assignments so the app has something to click through
 * on day one. Everything is idempotent — running it twice is safe; it
 * skips anything that already exists by unique key (email / code /
 * number).
 *
 * Roleplay scenario:
 *   - 12 employees across Executive, Finance, PM, Ops, and Engineering
 *   - 4 clients across Construction, Banking, Healthcare, Retail
 *   - 5 projects (3 Active, 1 Draft, 1 Completed)
 *   - Multi-project PMs and OM (matches Config.MULTI_PROJECT_ROLES)
 *   - Single-project line staff (Engineers, QA, Designer)
 *   - Historical assignments on the Completed project (audit trail demo)
 *   - 1 employee left unassigned (resource pool demo)
 *   - 4 budgets covering every workflow state
 *       * Approved + over-Director-threshold (Sinar Jaya HQ Tower)
 *       * Submitted, waiting for approval (Core Banking Migration)
 *       * Draft, still being planned (MediCare Patient Portal)
 *       * Approved + Completed project (Sinar Jaya Warehouse Extension)
 *
 * Run from the Apps Script editor:
 *   Function dropdown → seedDemoData → Run
 *
 * All writes go through the repositories (not services), so audit stamps
 * and cache invalidation happen normally but the seed bypasses the
 * permission check that would otherwise require an authenticated user
 * with elevated scopes.
 */

const SeedDemoData = (function () {
  const SYSTEM_CTX = { userId: 'system' };

  // ---------- Employees ----------

  const EMPLOYEES = [
    { firstName: 'Andi', lastName: 'Wijaya', email: 'andi.wijaya@acme.example',
      phone: '+62 811 1000 0001', deptCode: 'EXEC', posCode: 'DIRECTOR',
      joinDate: '2022-01-15', employmentStatus: 'Permanent', availabilityStatus: 'Available',
      skills: ['Strategy', 'Operations'], notes: 'Company director.' },
    { firstName: 'Budi', lastName: 'Santoso', email: 'budi.santoso@acme.example',
      phone: '+62 811 1000 0002', deptCode: 'PM', posCode: 'PM',
      joinDate: '2023-03-01', employmentStatus: 'Permanent', availabilityStatus: 'Busy',
      skills: ['Project Management', 'Construction', 'Agile'],
      certificates: ['PMP'], notes: 'Multi-project PM.' },
    { firstName: 'Citra', lastName: 'Dewi', email: 'citra.dewi@acme.example',
      phone: '+62 811 1000 0003', deptCode: 'PM', posCode: 'PM',
      joinDate: '2023-05-20', employmentStatus: 'Permanent', availabilityStatus: 'Busy',
      skills: ['Project Management', 'Healthcare IT'], certificates: ['PMP'] },
    { firstName: 'Deni', lastName: 'Kurniawan', email: 'deni.kurniawan@acme.example',
      phone: '+62 811 1000 0004', deptCode: 'OPS', posCode: 'OM',
      joinDate: '2022-11-10', employmentStatus: 'Permanent', availabilityStatus: 'Busy',
      skills: ['Operations', 'Vendor Management'], notes: 'Cross-project OM.' },
    { firstName: 'Eka', lastName: 'Pratiwi', email: 'eka.pratiwi@acme.example',
      phone: '+62 811 1000 0005', deptCode: 'FINANCE', posCode: 'FIN_MGR',
      joinDate: '2023-02-01', employmentStatus: 'Permanent', availabilityStatus: 'Available',
      skills: ['Finance', 'Budgeting'], certificates: ['CPA'] },
    { firstName: 'Fajar', lastName: 'Nugroho', email: 'fajar.nugroho@acme.example',
      phone: '+62 811 1000 0006', deptCode: 'OPS', posCode: 'SUPERVISOR',
      joinDate: '2024-01-08', employmentStatus: 'Permanent', availabilityStatus: 'Busy',
      skills: ['Site Supervision', 'HSE'] },
    { firstName: 'Gita', lastName: 'Rahayu', email: 'gita.rahayu@acme.example',
      phone: '+62 811 1000 0007', deptCode: 'ENG', posCode: 'SR_ENG',
      joinDate: '2023-06-15', employmentStatus: 'Permanent', availabilityStatus: 'Busy',
      skills: ['Java', 'Spring', 'PostgreSQL', 'AWS'],
      certificates: ['AWS-SAA'] },
    { firstName: 'Hendra', lastName: 'Lesmana', email: 'hendra.lesmana@acme.example',
      phone: '+62 811 1000 0008', deptCode: 'ENG', posCode: 'ENG',
      joinDate: '2024-03-01', employmentStatus: 'Permanent', availabilityStatus: 'Busy',
      skills: ['Civil Engineering', 'AutoCAD'] },
    { firstName: 'Ika', lastName: 'Purnamasari', email: 'ika.purnamasari@acme.example',
      phone: '+62 811 1000 0009', deptCode: 'ENG', posCode: 'ENG',
      joinDate: '2024-05-01', employmentStatus: 'Permanent', availabilityStatus: 'Busy',
      skills: ['React', 'Node.js', 'TypeScript'] },
    { firstName: 'Joko', lastName: 'Prasetyo', email: 'joko.prasetyo@acme.example',
      phone: '+62 811 1000 0010', deptCode: 'ENG', posCode: 'QA',
      joinDate: '2024-02-15', employmentStatus: 'Permanent', availabilityStatus: 'Busy',
      skills: ['Test Automation', 'Cypress', 'Playwright'] },
    { firstName: 'Kartika', lastName: 'Sari', email: 'kartika.sari@acme.example',
      phone: '+62 811 1000 0011', deptCode: 'ENG', posCode: 'DESIGNER',
      joinDate: '2024-04-01', employmentStatus: 'Contract', availabilityStatus: 'Busy',
      skills: ['Figma', 'UI Design', 'Design Systems'] },
    { firstName: 'Lestari', lastName: 'Ayu', email: 'lestari.ayu@acme.example',
      phone: '+62 811 1000 0012', deptCode: 'ENG', posCode: 'JR_ENG',
      joinDate: '2025-06-01', employmentStatus: 'Probation', availabilityStatus: 'Available',
      skills: ['JavaScript', 'HTML/CSS'], notes: 'In the resource pool — awaiting first assignment.' },
  ];

  // ---------- Clients ----------

  const CLIENTS = [
    { companyName: 'PT Sinar Jaya Konstruksi', industry: 'Construction',
      city: 'Jakarta', country: 'Indonesia',
      address: 'Jl. Sudirman Kav. 21, Jakarta Selatan',
      contactPersonName: 'Bapak Rahman', contactPersonEmail: 'rahman@sinarjaya.example',
      contactPersonPhone: '+62 21 5250 1000',
      contractInfo: 'MSA signed 2025, renewable annually.' },
    { companyName: 'Bank Nusantara Indonesia', industry: 'Financial Services',
      city: 'Jakarta', country: 'Indonesia',
      address: 'Menara BNI Lt. 30, Jl. MH Thamrin',
      contactPersonName: 'Ibu Sari Wulandari', contactPersonEmail: 'swulandari@banknusantara.example',
      contactPersonPhone: '+62 21 2500 8000',
      contractInfo: 'Enterprise agreement, NET-60.' },
    { companyName: 'MediCare Group', industry: 'Healthcare',
      city: 'Surabaya', country: 'Indonesia',
      address: 'Jl. Raya Darmo 100, Surabaya',
      contactPersonName: 'Dr. Ariawan', contactPersonEmail: 'ariawan@medicare.example',
      contactPersonPhone: '+62 31 5678 9000',
      contractInfo: 'Fixed-scope engagement.' },
    { companyName: 'RetailKu Nusantara', industry: 'Retail',
      city: 'Bandung', country: 'Indonesia',
      address: 'Jl. Asia Afrika 50, Bandung',
      contactPersonName: 'Ibu Melati', contactPersonEmail: 'melati@retailku.example',
      contactPersonPhone: '+62 22 4234 5000',
      contractInfo: 'MSA pending signature.' },
  ];

  // ---------- Projects ----------
  // Each project references clients by companyName; managers by email.
  // Dates are chosen so 3 are active RIGHT NOW, 1 is a future Draft, and
  // 1 is Completed in the recent past — good spread for filters and the
  // workload report.

  const PROJECTS = [
    { name: 'Sinar Jaya HQ Tower',
      clientCompany: 'PT Sinar Jaya Konstruksi',
      managerEmail: 'budi.santoso@acme.example',
      projectType: 'FixedPrice', priority: 'High', status: 'Active',
      location: 'Jakarta Selatan',
      startDate: '2026-06-01', endDate: '2027-12-31',
      contractValue: 15000000000, currency: 'IDR',
      description: '18-floor headquarters tower, mixed-use with 3 basement levels.',
      notes: 'Foundation work in progress.',
      milestones: [
        { name: 'Foundation & Basement', dueDate: '2026-10-31', weight: 25, order: 1, status: 'InProgress' },
        { name: 'Structural Frame', dueDate: '2027-04-30', weight: 30, order: 2, status: 'Pending' },
        { name: 'MEP Systems', dueDate: '2027-08-31', weight: 20, order: 3, status: 'Pending' },
        { name: 'Interior & Fit-out', dueDate: '2027-11-30', weight: 15, order: 4, status: 'Pending' },
        { name: 'Commissioning & Handover', dueDate: '2027-12-31', weight: 10, order: 5, status: 'Pending' },
      ] },
    { name: 'Core Banking Migration',
      clientCompany: 'Bank Nusantara Indonesia',
      managerEmail: 'budi.santoso@acme.example',
      projectType: 'FixedPrice', priority: 'Critical', status: 'Active',
      location: 'Jakarta Pusat',
      startDate: '2026-05-01', endDate: '2026-12-31',
      contractValue: 8000000000, currency: 'IDR',
      description: 'Migrate legacy core banking to modern cloud-native stack.',
      milestones: [
        { name: 'Requirements & Design', dueDate: '2026-06-30', weight: 20, order: 1, status: 'Completed' },
        { name: 'Data Migration', dueDate: '2026-09-30', weight: 40, order: 2, status: 'InProgress' },
        { name: 'UAT & Parallel Run', dueDate: '2026-11-30', weight: 25, order: 3, status: 'Pending' },
        { name: 'Go-Live & Cutover', dueDate: '2026-12-31', weight: 15, order: 4, status: 'Pending' },
      ] },
    { name: 'MediCare Patient Portal',
      clientCompany: 'MediCare Group',
      managerEmail: 'citra.dewi@acme.example',
      projectType: 'FixedPrice', priority: 'Medium', status: 'Active',
      location: 'Surabaya',
      startDate: '2026-06-01', endDate: '2026-11-30',
      contractValue: 2500000000, currency: 'IDR',
      description: 'Web + mobile patient portal with appointment booking and telemedicine.',
      milestones: [
        { name: 'UX Design & Prototype', dueDate: '2026-07-31', weight: 25, order: 1, status: 'Completed' },
        { name: 'Core Development', dueDate: '2026-10-31', weight: 50, order: 2, status: 'InProgress' },
        { name: 'Launch & Rollout', dueDate: '2026-11-30', weight: 25, order: 3, status: 'Pending' },
      ] },
    { name: 'RetailKu POS Rollout',
      clientCompany: 'RetailKu Nusantara',
      managerEmail: 'budi.santoso@acme.example',
      projectType: 'TimeAndMaterials', priority: 'Medium', status: 'Draft',
      location: 'Bandung',
      startDate: '2026-09-01', endDate: '2027-02-28',
      contractValue: 1500000000, currency: 'IDR',
      description: 'Point-of-sale rollout to 45 retail outlets, phased by region.',
      notes: 'Awaiting MSA signature before kickoff.',
      milestones: [
        { name: 'Pilot (5 stores)', dueDate: '2026-11-30', weight: 40, order: 1, status: 'Pending' },
        { name: 'Full Rollout (40 stores)', dueDate: '2027-02-28', weight: 60, order: 2, status: 'Pending' },
      ] },
    { name: 'Sinar Jaya Warehouse Extension',
      clientCompany: 'PT Sinar Jaya Konstruksi',
      managerEmail: 'citra.dewi@acme.example',
      projectType: 'FixedPrice', priority: 'Medium', status: 'Completed',
      location: 'Bekasi',
      startDate: '2026-01-01', endDate: '2026-05-31',
      contractValue: 3000000000, currency: 'IDR',
      description: 'Extension of the Bekasi distribution warehouse — completed on schedule.',
      milestones: [
        { name: 'Foundation', dueDate: '2026-02-15', weight: 30, order: 1, status: 'Completed' },
        { name: 'Structure', dueDate: '2026-04-30', weight: 50, order: 2, status: 'Completed' },
        { name: 'Handover', dueDate: '2026-05-31', weight: 20, order: 3, status: 'Completed' },
      ] },
  ];

  // ---------- Assignments ----------
  // Roles are literal strings from ASSIGNMENT_ROLE enum.
  // Each entry looks up the project by name and the employee by email.

  const ASSIGNMENTS = [
    // Multi-project PM (Budi) — allowed by MULTI_PROJECT_ROLES.
    { projectName: 'Sinar Jaya HQ Tower', employeeEmail: 'budi.santoso@acme.example',
      role: 'ProjectManager', allocationPercentage: 50,
      startDate: '2026-06-01', endDate: '2027-12-31',
      remarks: 'Overall PM, HQ Tower.' },
    { projectName: 'Core Banking Migration', employeeEmail: 'budi.santoso@acme.example',
      role: 'ProjectManager', allocationPercentage: 30,
      startDate: '2026-05-01', endDate: '2026-12-31',
      remarks: 'Delivery lead, banking migration.' },
    { projectName: 'RetailKu POS Rollout', employeeEmail: 'budi.santoso@acme.example',
      role: 'ProjectManager', allocationPercentage: 20,
      startDate: '2026-09-01', endDate: '2027-02-28',
      remarks: 'Pre-kickoff planning.' },

    // Solo PM
    { projectName: 'MediCare Patient Portal', employeeEmail: 'citra.dewi@acme.example',
      role: 'ProjectManager', allocationPercentage: 100,
      startDate: '2026-06-01', endDate: '2026-11-30',
      remarks: 'End-to-end PM.' },

    // Multi-project OM
    { projectName: 'Sinar Jaya HQ Tower', employeeEmail: 'deni.kurniawan@acme.example',
      role: 'OperationManager', allocationPercentage: 40,
      startDate: '2026-06-01', endDate: '2027-12-31' },
    { projectName: 'Core Banking Migration', employeeEmail: 'deni.kurniawan@acme.example',
      role: 'OperationManager', allocationPercentage: 30,
      startDate: '2026-05-01', endDate: '2026-12-31' },
    { projectName: 'MediCare Patient Portal', employeeEmail: 'deni.kurniawan@acme.example',
      role: 'OperationManager', allocationPercentage: 30,
      startDate: '2026-06-01', endDate: '2026-11-30' },

    // Site Supervisor — single project (line role)
    { projectName: 'Sinar Jaya HQ Tower', employeeEmail: 'fajar.nugroho@acme.example',
      role: 'SiteSupervisor', allocationPercentage: 100,
      startDate: '2026-06-01', endDate: '2027-12-31',
      remarks: 'Daily site supervision, HSE lead.' },

    // Line staff — single project each (matches SINGLE_PROJECT policy)
    { projectName: 'Core Banking Migration', employeeEmail: 'gita.rahayu@acme.example',
      role: 'TechLead', allocationPercentage: 100,
      startDate: '2026-05-01', endDate: '2026-12-31',
      remarks: 'Tech lead for migration.' },
    { projectName: 'Sinar Jaya HQ Tower', employeeEmail: 'hendra.lesmana@acme.example',
      role: 'Engineer', allocationPercentage: 100,
      startDate: '2026-06-01', endDate: '2027-12-31',
      remarks: 'Civil engineering.' },
    { projectName: 'MediCare Patient Portal', employeeEmail: 'ika.purnamasari@acme.example',
      role: 'Developer', allocationPercentage: 100,
      startDate: '2026-06-01', endDate: '2026-11-30' },
    { projectName: 'Core Banking Migration', employeeEmail: 'joko.prasetyo@acme.example',
      role: 'QA', allocationPercentage: 100,
      startDate: '2026-05-01', endDate: '2026-12-31',
      remarks: 'QA lead.' },
    { projectName: 'MediCare Patient Portal', employeeEmail: 'kartika.sari@acme.example',
      role: 'Designer', allocationPercentage: 100,
      startDate: '2026-06-01', endDate: '2026-08-31',
      remarks: 'UI + design system.' },
    // NOTE: Lestari Ayu intentionally left out → resource pool demo.

    // Historical (Completed) assignments on the completed project — audit demo
    { projectName: 'Sinar Jaya Warehouse Extension', employeeEmail: 'citra.dewi@acme.example',
      role: 'ProjectManager', allocationPercentage: 100,
      startDate: '2026-01-01', endDate: '2026-05-31',
      assignmentStatus: 'Completed', remarks: 'Delivered on schedule.' },
    { projectName: 'Sinar Jaya Warehouse Extension', employeeEmail: 'deni.kurniawan@acme.example',
      role: 'OperationManager', allocationPercentage: 100,
      startDate: '2026-01-01', endDate: '2026-05-31',
      assignmentStatus: 'Completed' },
    { projectName: 'Sinar Jaya Warehouse Extension', employeeEmail: 'gita.rahayu@acme.example',
      role: 'TechLead', allocationPercentage: 100,
      startDate: '2026-01-01', endDate: '2026-05-31',
      assignmentStatus: 'Completed', remarks: 'Overall technical lead.' },
  ];

  // ---------- Seed steps ----------

  function seedEmployees() {
    console.log('--- Seeding employees ---');
    let inserted = 0, skipped = 0;
    LockHelper.withLock(function () {
      EMPLOYEES.forEach(function (spec) {
        if (EmployeeRepository.findByEmail(spec.email)) {
          skipped++;
          return;
        }
        const dept = DepartmentRepository.findByCode(spec.deptCode);
        const pos = PositionRepository.findByCode(spec.posCode);
        if (!dept || !pos) {
          console.warn('Skipping ' + spec.email + ' — department or position not found. Run seedAll() first.');
          skipped++;
          return;
        }
        EmployeeRepository.insert(Object.assign({}, spec, {
          departmentId: dept.id,
          positionId: pos.id,
          skills: spec.skills || [],
          certificates: spec.certificates || [],
        }), SYSTEM_CTX);
        inserted++;
      });
    });
    console.log('Employees inserted=' + inserted + ' skipped=' + skipped);
  }

  function seedClients() {
    console.log('--- Seeding clients ---');
    let inserted = 0, skipped = 0;
    LockHelper.withLock(function () {
      CLIENTS.forEach(function (spec) {
        const existing = ClientRepository.findAll().find(function (c) {
          return c.companyName === spec.companyName;
        });
        if (existing) { skipped++; return; }
        ClientRepository.insert(spec, SYSTEM_CTX);
        inserted++;
      });
    });
    console.log('Clients inserted=' + inserted + ' skipped=' + skipped);
  }

  function seedProjectsAndMilestones() {
    console.log('--- Seeding projects + milestones ---');
    let projInserted = 0, projSkipped = 0, msInserted = 0;

    LockHelper.withLock(function () {
      PROJECTS.forEach(function (spec) {
        const existing = ProjectRepository.findAll().find(function (p) {
          return p.name === spec.name;
        });
        if (existing) { projSkipped++; return; }
        const client = ClientRepository.findAll().find(function (c) {
          return c.companyName === spec.clientCompany;
        });
        const manager = EmployeeRepository.findByEmail(spec.managerEmail);
        if (!client) {
          console.warn('Skipping project ' + spec.name + ' — client "' + spec.clientCompany + '" not found.');
          projSkipped++;
          return;
        }
        const proj = ProjectRepository.insert({
          name: spec.name,
          clientId: client.id,
          managerId: manager ? manager.id : '',
          projectType: spec.projectType,
          priority: spec.priority,
          status: spec.status,
          location: spec.location,
          startDate: spec.startDate,
          endDate: spec.endDate,
          contractValue: spec.contractValue,
          currency: spec.currency || 'IDR',
          description: spec.description || '',
          notes: spec.notes || '',
          progress: 0,
        }, SYSTEM_CTX);
        projInserted++;

        // Milestones for this project — inserted directly via repository so
        // we can stamp completedAt for the historical/Completed ones.
        (spec.milestones || []).forEach(function (m) {
          MilestoneRepository.insert({
            projectId: proj.id,
            name: m.name,
            description: m.description || '',
            dueDate: m.dueDate,
            weight: m.weight || 0,
            order: m.order || 0,
            status: m.status || 'Pending',
            completedAt: m.status === 'Completed' ? m.dueDate : '',
          }, SYSTEM_CTX);
          msInserted++;
        });
      });
    });
    console.log('Projects inserted=' + projInserted + ' skipped=' + projSkipped +
      '; milestones inserted=' + msInserted);
  }

  // ---------- Budgets ----------
  // One budget per (project × fiscal year). Covers every state we care about
  // in the workflow: Draft (owner still editing), Submitted (waiting for
  // Finance/Director sign-off), Approved (unlocked for expenses), and a
  // second Approved for the Completed project to keep historical coverage.
  //
  // Fiscal year 2026 matches project startDate ranges in the fixture set.

  const BUDGETS = [
    {
      projectName: 'Sinar Jaya HQ Tower',
      fiscalYear: 2026,
      status: 'Approved',
      approverEmail: 'eka.pratiwi@acme.example',
      notes: 'Year-one construction budget. Contingency sized at ~11% given foundation risk.',
      lines: [
        { code: 'SALARY',     plannedAmount: 2500000000, notes: 'Site staff, engineers, PM allocations.' },
        { code: 'TOOLS',      plannedAmount:  300000000, notes: 'Design + PM software licences.' },
        { code: 'TRAVEL',     plannedAmount:  200000000, notes: 'Site visits, supplier meetings.' },
        { code: 'EQUIPMENT',  plannedAmount:  800000000, notes: 'Cranes, formwork, safety gear.' },
        { code: 'MARKETING',  plannedAmount:   50000000, notes: 'Ground-breaking + press event.' },
        { code: 'TRAINING',   plannedAmount:  100000000, notes: 'HSE certifications, on-site drills.' },
        { code: 'CONTINGENCY',plannedAmount:  500000000, notes: 'Reserve for foundation-phase surprises.' },
        { code: 'OTHER',      plannedAmount:   50000000, notes: 'Permits, minor expenses.' },
      ],
    },
    {
      projectName: 'Core Banking Migration',
      fiscalYear: 2026,
      status: 'Submitted',
      notes: 'Awaiting Finance review. Cloud spend front-loaded for data migration phase.',
      lines: [
        { code: 'SALARY',     plannedAmount: 1800000000, notes: 'Engineering + PM allocations.' },
        { code: 'CLOUD',      plannedAmount:  300000000, notes: 'Migration cluster + parallel-run env.' },
        { code: 'TOOLS',      plannedAmount:  100000000, notes: 'Data mapping + testing tools.' },
        { code: 'TRAVEL',     plannedAmount:   50000000, notes: 'On-site cutover support.' },
        { code: 'TRAINING',   plannedAmount:  100000000, notes: 'Bank staff training sessions.' },
        { code: 'CONTINGENCY',plannedAmount:  150000000, notes: '~6% reserve for cutover risks.' },
      ],
    },
    {
      projectName: 'MediCare Patient Portal',
      fiscalYear: 2026,
      status: 'Draft',
      notes: 'PM still tuning cloud spend estimates before submitting.',
      lines: [
        { code: 'SALARY',     plannedAmount:  500000000, notes: 'Devs + QA + designer.' },
        { code: 'CLOUD',      plannedAmount:  100000000, notes: 'Hosting + HIPAA-equivalent storage.' },
        { code: 'TOOLS',      plannedAmount:   50000000, notes: 'Design + collab tools.' },
        { code: 'TRAINING',   plannedAmount:   50000000, notes: 'Clinician onboarding kit.' },
        { code: 'CONTINGENCY',plannedAmount:  100000000, notes: 'Reserve for regulator feedback.' },
      ],
    },
    {
      projectName: 'Sinar Jaya Warehouse Extension',
      fiscalYear: 2026,
      status: 'Approved',
      approverEmail: 'eka.pratiwi@acme.example',
      notes: 'Closed out — kept for historical reporting.',
      lines: [
        { code: 'SALARY',     plannedAmount:  500000000, notes: '' },
        { code: 'EQUIPMENT',  plannedAmount:  250000000, notes: 'Extension-specific gear.' },
        { code: 'TRAVEL',     plannedAmount:   50000000, notes: '' },
        { code: 'CONTINGENCY',plannedAmount:  150000000, notes: '' },
        { code: 'OTHER',      plannedAmount:   50000000, notes: '' },
      ],
    },
  ];

  function seedBudgets() {
    console.log('--- Seeding budgets ---');
    let inserted = 0, skipped = 0, linesInserted = 0;

    LockHelper.withLock(function () {
      BUDGETS.forEach(function (spec) {
        const proj = ProjectRepository.findAll().find(function (p) {
          return p.name === spec.projectName;
        });
        if (!proj) {
          console.warn('Skipping budget — project not found: ' + spec.projectName);
          skipped++;
          return;
        }

        // Idempotency: one budget per (project, fiscalYear).
        const existing = BudgetRepository.findByProjectAndYear(proj.id, spec.fiscalYear);
        if (existing) { skipped++; return; }

        const totalPlanned = spec.lines.reduce(function (s, l) {
          return s + (Number(l.plannedAmount) || 0);
        }, 0);

        let approvedBy = '';
        let approvedAt = '';
        if (spec.status === 'Approved') {
          // approvedBy stores a Users.id (matches ctx.userId at approval time).
          // Prefer the specified approver's User row; fall back to 'system'
          // for seeds where the user hasn't been provisioned yet.
          const approverUser = spec.approverEmail
            ? UserRepository.findByEmail(spec.approverEmail)
            : null;
          approvedBy = (approverUser && approverUser.id) || 'system';
          approvedAt = DateUtil.nowIso();
        }

        const budget = BudgetRepository.insert({
          projectId: proj.id,
          fiscalYear: spec.fiscalYear,
          totalPlanned: totalPlanned,
          totalRealized: 0,
          status: spec.status,
          approvedBy: approvedBy,
          approvedAt: approvedAt,
          notes: spec.notes || '',
        }, SYSTEM_CTX);
        inserted++;

        // Line items — resolved by category code against the seeded catalog.
        spec.lines.forEach(function (l) {
          const cat = BudgetCategoryRepository.findByCode(l.code);
          if (!cat) {
            console.warn('  Line skipped, category not found: ' + l.code);
            return;
          }
          BudgetDetailRepository.insert({
            budgetId: budget.id,
            categoryId: cat.id,
            plannedAmount: Number(l.plannedAmount) || 0,
            realizedAmount: 0,
            remainingAmount: Number(l.plannedAmount) || 0,
            notes: l.notes || '',
          }, SYSTEM_CTX);
          linesInserted++;
        });
      });
    });

    console.log('Budgets inserted=' + inserted + ' skipped=' + skipped +
      '; lines inserted=' + linesInserted);

    // Backfill Mata Anggaran codes on every non-cancelled line. Idempotent;
    // runs cheaply on an empty result set. Ensures seeded rows get MA
    // codes even though we bypass BudgetService.upsert.
    try {
      const result = OnInstall.migrateBudgetAddMaCode();
      console.log('MA backfill: addedColumn=' + result.addedColumn +
        ', backfilledRows=' + result.backfilledRows);
    } catch (e) {
      console.warn('MA backfill skipped: ' + String(e && e.message || e));
    }
  }

  function seedAssignments() {
    console.log('--- Seeding assignments ---');
    let inserted = 0, skipped = 0;

    LockHelper.withLock(function () {
      ASSIGNMENTS.forEach(function (spec) {
        const proj = ProjectRepository.findAll().find(function (p) {
          return p.name === spec.projectName;
        });
        const emp = EmployeeRepository.findByEmail(spec.employeeEmail);
        if (!proj || !emp) {
          console.warn('Skipping assignment — project or employee not found: ' +
            spec.projectName + ' / ' + spec.employeeEmail);
          skipped++;
          return;
        }
        // Idempotency: same employee + project + role + startDate = already
        // seeded.
        const existing = AssignmentRepository.findByEmployee(emp.id).find(function (a) {
          return a.projectId === proj.id &&
            a.role === spec.role &&
            String(a.startDate) === spec.startDate;
        });
        if (existing) { skipped++; return; }

        AssignmentRepository.insert({
          projectId: proj.id,
          employeeId: emp.id,
          role: spec.role,
          allocationPercentage: spec.allocationPercentage,
          startDate: spec.startDate,
          endDate: spec.endDate,
          assignmentStatus: spec.assignmentStatus || 'Active',
          remarks: spec.remarks || '',
        }, SYSTEM_CTX);
        inserted++;
      });
    });

    // Progress recompute for each project that had at least one milestone
    // — so the Completed project shows 100%, the in-progress ones reflect
    // their weighted totals.
    LockHelper.withLock(function () {
      const projects = ProjectRepository.findAll();
      projects.forEach(function (p) {
        try {
          ProjectService.recomputeProgress(p.id, SYSTEM_CTX);
        } catch (e) {
          // recomputeProgress is best-effort; ignore recompute failures.
        }
      });
    });

    console.log('Assignments inserted=' + inserted + ' skipped=' + skipped);
  }

  // ---------- Expenses (Phase 1e-β1) ----------
  //
  // We attach expenses to specific MAs on the seeded budgets so demo users
  // can immediately see: over-budget warnings, approval workflow buttons,
  // realized totals lighting up on Paid.
  //
  // MAs are resolved by (project name, category code) at seed time — no
  // hard-coded IDs so this stays stable when the underlying IdGenerator
  // outputs different keys.

  const EXPENSES = [
    // --- Sinar Jaya HQ Tower · Approved FY 2026 ---
    {
      projectName: 'Sinar Jaya HQ Tower',
      fiscalYear: 2026,
      categoryCode: 'TRAVEL',
      requesterEmail: Config.SUPPORT_EMAIL,
      approverEmail: 'eka.pratiwi@acme.example',
      payerEmail: 'eka.pratiwi@acme.example',
      amount: 12500000,
      expenseDate: '2026-03-05',
      description: 'Site visit — foundation kickoff meeting with client',
      vendor: 'Grab / Blue Bird',
      paymentMethod: 'Reimbursement',
      status: 'Paid',
      paymentReference: 'TR-2026-03-05-882',
    },
    {
      projectName: 'Sinar Jaya HQ Tower',
      fiscalYear: 2026,
      categoryCode: 'TOOLS',
      requesterEmail: Config.SUPPORT_EMAIL,
      approverEmail: 'eka.pratiwi@acme.example',
      amount: 4800000,
      expenseDate: '2026-03-12',
      description: 'Autodesk AEC Collection annual seats',
      vendor: 'Autodesk',
      paymentMethod: 'CorporateCard',
      status: 'Approved',
    },
    {
      projectName: 'Sinar Jaya HQ Tower',
      fiscalYear: 2026,
      categoryCode: 'EQUIPMENT',
      requesterEmail: Config.SUPPORT_EMAIL,
      amount: 85000000,
      expenseDate: '2026-04-02',
      description: 'Tower crane weekly rental',
      vendor: 'PT Wijaya Crane',
      paymentMethod: 'Transfer',
      status: 'Submitted',
    },

    // --- Core Banking Migration · Submitted FY 2026 ---
    {
      projectName: 'Core Banking Migration',
      fiscalYear: 2026,
      categoryCode: 'CLOUD',
      requesterEmail: Config.SUPPORT_EMAIL,
      amount: 45000000,
      expenseDate: '2026-05-14',
      description: 'AWS credits for parallel-run environment (May)',
      vendor: 'Amazon Web Services',
      paymentMethod: 'CorporateCard',
      status: 'Submitted',
    },

    // --- MediCare Patient Portal · Draft FY 2026 ---
    {
      projectName: 'MediCare Patient Portal',
      fiscalYear: 2026,
      categoryCode: 'TOOLS',
      requesterEmail: Config.SUPPORT_EMAIL,
      amount: 2400000,
      expenseDate: '2026-06-01',
      description: 'Figma team plan — 3 designers',
      vendor: 'Figma',
      paymentMethod: 'CorporateCard',
      status: 'Draft',
    },

    // --- Rejected sample, so the Rejected badge + reason surface in the UI ---
    {
      projectName: 'Sinar Jaya HQ Tower',
      fiscalYear: 2026,
      categoryCode: 'MARKETING',
      requesterEmail: Config.SUPPORT_EMAIL,
      approverEmail: 'eka.pratiwi@acme.example',
      amount: 65000000,
      expenseDate: '2026-03-20',
      description: 'Aerial drone footage for launch teaser',
      vendor: 'Skyframe Studio',
      paymentMethod: 'Transfer',
      status: 'Rejected',
      rejectReason: 'Overlaps with existing photography contract. Confirm scope with agency first.',
    },

    // --- Phase 1e-β2 mid-chain samples ---------------------------------
    // Large expense that has cleared PM + Finance and is waiting for
    // Director sign-off. Surfaces the "PendingDirector" state in the
    // Inbox for the demo Director user (admin plays that role).
    {
      projectName: 'Sinar Jaya HQ Tower',
      fiscalYear: 2026,
      categoryCode: 'MATERIALS',
      requesterEmail: Config.SUPPORT_EMAIL,
      approverEmail: 'eka.pratiwi@acme.example', // PM + Finance approver
      amount: 120000000,
      expenseDate: '2026-04-18',
      description: 'Rebar + structural steel delivery (Level 3 slab)',
      vendor: 'PT Krakatau Steel',
      paymentMethod: 'Transfer',
      status: 'PendingDirector',
    },
    // Medium expense waiting on the project's PM (5M ≤ amount < 50M).
    {
      projectName: 'Core Banking Migration',
      fiscalYear: 2026,
      categoryCode: 'CONSULTING',
      requesterEmail: Config.SUPPORT_EMAIL,
      approverEmail: 'eka.pratiwi@acme.example',
      amount: 18000000,
      expenseDate: '2026-05-22',
      description: 'Data-migration architect (weekly workshop)',
      vendor: 'Nusantara Consulting',
      paymentMethod: 'Transfer',
      status: 'PendingPM',
    },
    // Small expense that routed straight to Finance (< 5M).
    {
      projectName: 'MediCare Patient Portal',
      fiscalYear: 2026,
      categoryCode: 'TOOLS',
      requesterEmail: Config.SUPPORT_EMAIL,
      approverEmail: 'eka.pratiwi@acme.example',
      amount: 1800000,
      expenseDate: '2026-06-04',
      description: 'Testing devices — Android tablets (2 units)',
      vendor: 'Erafone',
      paymentMethod: 'CorporateCard',
      status: 'PendingFinance',
    },
  ];

  function seedExpenses() {
    console.log('--- Seeding expenses ---');
    // Prerequisite: the Expenses + ExpenseAttachments sheets must exist.
    // Idempotently migrate first so a mixed environment (old DB + new code)
    // still Just Works.
    try {
      OnInstall.migrateExpenseSheets();
    } catch (e) {
      console.warn('Expense sheets migration failed: ' + String(e && e.message || e));
    }

    let inserted = 0, skipped = 0, realized = 0;

    LockHelper.withLock(function () {
      EXPENSES.forEach(function (spec) {
        const proj = ProjectRepository.findAll().find(function (p) {
          return p.name === spec.projectName;
        });
        if (!proj) {
          console.warn('Skipping expense — project not found: ' + spec.projectName);
          skipped++;
          return;
        }
        const budget = BudgetRepository.findByProjectAndYear(proj.id, spec.fiscalYear);
        if (!budget) {
          console.warn('Skipping expense — budget not found: ' +
            spec.projectName + ' FY ' + spec.fiscalYear);
          skipped++;
          return;
        }
        const cat = BudgetCategoryRepository.findByCode(spec.categoryCode);
        if (!cat) {
          console.warn('Skipping expense — category not found: ' + spec.categoryCode);
          skipped++;
          return;
        }
        const details = BudgetDetailRepository.findByBudget(budget.id);
        const detail = details.find(function (d) { return d.categoryId === cat.id; });
        if (!detail) {
          console.warn('Skipping expense — MA line not found: ' +
            spec.projectName + ' / ' + spec.categoryCode);
          skipped++;
          return;
        }

        const requester = spec.requesterEmail
          ? UserRepository.findByEmail(spec.requesterEmail)
          : null;
        const requesterId = (requester && requester.id) || 'system';

        const approver = spec.approverEmail
          ? UserRepository.findByEmail(spec.approverEmail)
          : null;
        const payer = spec.payerEmail
          ? UserRepository.findByEmail(spec.payerEmail)
          : approver;

        // Idempotency: skip if we already inserted an expense with the same
        // (projectId, budgetDetailId, expenseDate, amount, description).
        const existing = ExpenseRepository.findByProject(proj.id).find(function (e) {
          return e.budgetDetailId === detail.id
            && String(e.expenseDate).slice(0, 10) === spec.expenseDate
            && Math.abs((Number(e.amount) || 0) - (Number(spec.amount) || 0)) < 0.01
            && e.description === spec.description;
        });
        if (existing) { skipped++; return; }

        const nowIso = DateUtil.nowIso();
        const record = {
          expenseNumber: IdGenerator.nextSequential('EXPENSE', 'EXP-{year}-{seq:4}'),
          projectId: proj.id,
          budgetId: budget.id,
          budgetDetailId: detail.id,
          categoryId: detail.categoryId,
          maCode: detail.maCode || '',
          requesterId: requesterId,
          amount: Number(spec.amount) || 0,
          currency: Config.DEFAULT_CURRENCY || 'IDR',
          expenseDate: spec.expenseDate,
          description: spec.description || '',
          vendor: spec.vendor || '',
          paymentMethod: spec.paymentMethod || 'Transfer',
          status: 'Draft',
          approvalChain: '',
          notes: spec.notes || '',
        };

        // For non-Draft rows we synthesize a realistic approval chain
        // and walk it forward to the desired demo state. Chain is JSON
        // in the approvalChain column and mirrors what the runtime engine
        // would produce.
        const approverId = (approver && approver.id) || 'system';
        const payerId = (payer && payer.id) || approverId;

        if (spec.status !== 'Draft') {
          record.submittedAt = nowIso;
          const chain = ApprovalService.buildExpenseChain({
            amount: record.amount,
            projectId: record.projectId,
          }, requesterId);

          // targetSteps: how many pending/skipped steps to approve
          // *before* landing on the demo state.
          let targetSteps = 0;
          switch (spec.status) {
            case 'PendingPM': targetSteps = 0; break;
            case 'PendingFinance':
              targetSteps = chain.steps.findIndex(function (s) { return s.role === 'FINANCE'; });
              if (targetSteps < 0) targetSteps = 0;
              break;
            case 'PendingDirector':
              targetSteps = chain.steps.findIndex(function (s) { return s.role === 'DIRECTOR'; });
              if (targetSteps < 0) targetSteps = 0;
              break;
            case 'Submitted':
              // No pre-approvals — leave at chain.currentIndex.
              targetSteps = chain.currentIndex;
              break;
            case 'Rejected':
              targetSteps = chain.currentIndex; // reject the active step
              break;
            case 'Approved':
            case 'Paid':
              targetSteps = chain.steps.length; // all steps approved
              break;
          }

          // Fast-forward approvals from currentIndex → targetSteps.
          while (chain.currentIndex < targetSteps && chain.currentIndex < chain.steps.length) {
            const step = chain.steps[chain.currentIndex];
            if (step.status === 'pending') {
              step.status = 'approved';
              step.actorId = approverId;
              step.actorLabel = spec.approverEmail || null;
              step.actedAt = nowIso;
              step.note = 'Seeded approval';
            }
            chain.currentIndex++;
          }
          if (chain.currentIndex >= chain.steps.length) {
            chain.terminal = true;
            chain.terminalReason = 'approved';
          }

          if (spec.status === 'Rejected') {
            const step = chain.steps[chain.currentIndex] || chain.steps[chain.steps.length - 1];
            step.status = 'rejected';
            step.actorId = approverId;
            step.actorLabel = spec.approverEmail || null;
            step.actedAt = nowIso;
            step.note = spec.rejectReason || 'No reason recorded.';
            chain.terminal = true;
            chain.terminalReason = 'rejected';
            record.rejectedBy = approverId;
            record.rejectedAt = nowIso;
            record.rejectReason = spec.rejectReason || 'No reason recorded.';
            record.notes = (record.notes ? record.notes + '\n' : '') +
              '[Rejected on ' + nowIso + '] ' + record.rejectReason;
          }

          record.approvalChain = ApprovalService.serialize(chain);
          record.status = ApprovalService.statusFor(chain);
          if (chain.terminal && chain.terminalReason === 'approved') {
            record.approvedBy = approverId;
            record.approvedAt = nowIso;
          }
          // Cache the payerId for the Paid post-processing block below.
          record._payerId = payerId;
        }

        const payerIdCached = record._payerId || (payer && payer.id) || 'system';
        delete record._payerId; // never persist the transient field
        const inserted_rec = ExpenseRepository.insert(record, SYSTEM_CTX);
        inserted++;

        // If the seed says Paid → move to Paid AFTER insert so we go through
        // the realization path (BudgetDetail.realizedAmount + totalRealized
        // roll-up).
        if (spec.status === 'Paid') {
          const realizedIso = spec.paidAt || nowIso;
          const updateResult = ExpenseRepository.update(inserted_rec.id, {
            status: 'Paid',
            paidBy: payerIdCached,
            paidAt: realizedIso,
            paymentReference: spec.paymentReference || '',
          }, SYSTEM_CTX);

          const amount = Number(inserted_rec.amount) || 0;
          const newRealized = (Number(detail.realizedAmount) || 0) + amount;
          const planned = Number(detail.plannedAmount) || 0;
          BudgetDetailRepository.update(detail.id, {
            realizedAmount: newRealized,
            remainingAmount: planned - newRealized,
          }, SYSTEM_CTX);
          const freshBudget = BudgetRepository.findById(budget.id);
          const totalRealized = (Number(freshBudget.totalRealized) || 0) + amount;
          BudgetRepository.update(budget.id, { totalRealized: totalRealized }, SYSTEM_CTX);
          realized++;
        }
      });
    });

    console.log('Expenses inserted=' + inserted + ' skipped=' + skipped +
      '; realized applied=' + realized);
  }

  // ---------- Cash advances (Phase 2b) ----------
  //
  // 5 sample cash advances covering a spread of states so the list view
  // and detail actions have real data to demo:
  //   1. Draft (owner)         — waiting to submit
  //   2. PendingFinance        — awaiting Finance approval
  //   3. Approved              — Finance can disburse
  //   4. Disbursed             — employee holding money, will settle
  //   5. Settled (clean match) — closed
  //
  // Idempotent: dedupes on (projectId, budgetDetailId, requesterId,
  // amount, expectedSettlementDate).

  const CASH_ADVANCES = [
    {
      projectName: 'Sinar Jaya HQ Tower',
      fiscalYear: 2026,
      categoryCode: 'TRAVEL',
      requesterEmail: 'gita.rahayu@acme.example',
      amount: 1500000, // below PM threshold — Finance only
      expectedDaysOut: 14,
      purpose: 'Client-side survey travel for foundation kickoff meeting.',
      status: 'Draft',
    },
    {
      projectName: 'Sinar Jaya HQ Tower',
      fiscalYear: 2026,
      categoryCode: 'TRAVEL',
      requesterEmail: 'hendra.lesmana@acme.example',
      amount: 4000000, // above PM threshold (2M) — PM → Finance
      expectedDaysOut: 10,
      purpose: 'Travel + per-diem for 3-day site survey in Bekasi.',
      status: 'PendingFinance',
    },
    {
      projectName: 'Sinar Jaya HQ Tower',
      fiscalYear: 2026,
      categoryCode: 'EQUIPMENT',
      requesterEmail: 'fajar.nugroho@acme.example',
      amount: 8000000, // PM → Finance
      expectedDaysOut: 7,
      purpose: 'Cash purchase of specialty formwork accessories from local supplier.',
      status: 'Approved',
    },
    {
      projectName: 'Sinar Jaya HQ Tower',
      fiscalYear: 2026,
      categoryCode: 'TRAVEL',
      requesterEmail: 'budi.santoso@acme.example',
      amount: 25000000, // above Director threshold — full chain
      expectedDaysOut: -3, // OVERDUE demo
      purpose: 'Regional coordination trip; multi-city itinerary.',
      status: 'Disbursed',
      paymentMethod: 'Transfer',
      paymentReference: 'CA-TRF-SEED-001',
    },
    {
      projectName: 'Sinar Jaya HQ Tower',
      fiscalYear: 2026,
      categoryCode: 'TOOLS',
      requesterEmail: 'citra.dewi@acme.example',
      amount: 2500000,
      expectedDaysOut: -14,
      purpose: 'Small-tools cash box top-up.',
      status: 'Settled',
      actualAmount: 2500000, // exact match — clean settle
      paymentMethod: 'Cash',
      paymentReference: 'CA-CASH-SEED-002',
    },
  ];

  function seedCashAdvances() {
    console.log('--- Seeding cash advances ---');
    try {
      OnInstall.migrateCashAdvance();
    } catch (e) {
      console.warn('Cash advance migration failed: ' + String(e && e.message || e));
    }

    let inserted = 0, skipped = 0, disbursedApplied = 0, settledApplied = 0;

    LockHelper.withLock(function () {
      CASH_ADVANCES.forEach(function (spec) {
        const proj = ProjectRepository.findAll().find(function (p) {
          return p.name === spec.projectName;
        });
        if (!proj) { console.warn('Skipping CA — project not found: ' + spec.projectName); skipped++; return; }
        const budget = BudgetRepository.findByProjectAndYear(proj.id, spec.fiscalYear);
        if (!budget) { console.warn('Skipping CA — budget not found'); skipped++; return; }
        const cat = BudgetCategoryRepository.findByCode(spec.categoryCode);
        if (!cat) { console.warn('Skipping CA — category not found: ' + spec.categoryCode); skipped++; return; }
        const detail = BudgetDetailRepository.findByBudget(budget.id).find(function (d) {
          return d.categoryId === cat.id;
        });
        if (!detail) { console.warn('Skipping CA — MA line not found'); skipped++; return; }

        const requester = UserRepository.findByEmail(spec.requesterEmail);
        const requesterId = (requester && requester.id) || 'system';

        // Compute expectedSettlementDate as today + expectedDaysOut.
        const now = new Date();
        const expected = new Date(now.getTime() + (Number(spec.expectedDaysOut) || 0) * 86400000);
        const expectedIso = expected.toISOString().substring(0, 10);

        // Idempotency dedupe.
        const dupe = CashAdvanceRepository.findByRequester(requesterId).find(function (a) {
          return a.projectId === proj.id
            && a.budgetDetailId === detail.id
            && Math.abs((Number(a.amount) || 0) - (Number(spec.amount) || 0)) < 0.01
            && String(a.expectedSettlementDate).slice(0, 10) === expectedIso;
        });
        if (dupe) { skipped++; return; }

        const nowIso = DateUtil.nowIso();
        const record = {
          advanceNumber: IdGenerator.nextSequential('CASH_ADVANCE', 'CA-{year}-{seq:4}'),
          projectId: proj.id,
          budgetId: budget.id,
          budgetDetailId: detail.id,
          categoryId: detail.categoryId,
          maCode: detail.maCode || '',
          requesterId: requesterId,
          amount: Number(spec.amount) || 0,
          currency: Config.DEFAULT_CURRENCY || 'IDR',
          purpose: spec.purpose || '',
          expectedSettlementDate: expectedIso,
          status: 'Draft',
          approvalChain: '',
          notes: '',
        };

        // For non-Draft rows synthesize a walked-forward chain.
        if (spec.status !== 'Draft') {
          record.submittedAt = nowIso;
          const chain = ApprovalService.buildCashAdvanceChain({
            amount: record.amount,
            projectId: record.projectId,
          }, requesterId);

          let targetIdx = 0;
          switch (spec.status) {
            case 'PendingPM': targetIdx = 0; break;
            case 'PendingFinance':
              targetIdx = chain.steps.findIndex(function (s) { return s.role === 'FINANCE'; });
              if (targetIdx < 0) targetIdx = 0;
              break;
            case 'PendingDirector':
              targetIdx = chain.steps.findIndex(function (s) { return s.role === 'DIRECTOR'; });
              if (targetIdx < 0) targetIdx = 0;
              break;
            case 'Approved':
            case 'Disbursed':
            case 'Settled':
              targetIdx = chain.steps.length;
              break;
            case 'Rejected':
              targetIdx = chain.currentIndex;
              break;
          }

          while (chain.currentIndex < targetIdx && chain.currentIndex < chain.steps.length) {
            const step = chain.steps[chain.currentIndex];
            if (step.status === 'pending') {
              step.status = 'approved';
              step.actorId = 'system';
              step.actorLabel = 'seeded';
              step.actedAt = nowIso;
              step.note = 'Seeded approval';
            }
            chain.currentIndex++;
          }
          if (chain.currentIndex >= chain.steps.length) {
            chain.terminal = true;
            chain.terminalReason = 'approved';
          }
          record.approvalChain = ApprovalService.serialize(chain);

          if (chain.terminal && chain.terminalReason === 'approved') {
            record.approvedBy = 'system';
            record.approvedAt = nowIso;
            record.status = 'Approved';
          } else {
            record.status = spec.status;
          }
        }

        const insertedRec = CashAdvanceRepository.insert(record, SYSTEM_CTX);
        inserted++;

        // For Disbursed / Settled walk further so the demo shows realistic
        // downstream state (payment method, outstanding, settlement math).
        if (spec.status === 'Disbursed' || spec.status === 'Settled') {
          CashAdvanceRepository.update(insertedRec.id, {
            status: 'Disbursed',
            disbursedBy: 'system',
            disbursedAt: nowIso,
            paymentMethod: spec.paymentMethod || 'Transfer',
            paymentReference: spec.paymentReference || '',
          }, SYSTEM_CTX);

          // Reserve outstanding.
          const freshDetail = BudgetDetailRepository.findById(detail.id);
          const outstanding = (Number(freshDetail.outstandingAdvanceAmount) || 0) + insertedRec.amount;
          BudgetDetailRepository.update(detail.id, {
            outstandingAdvanceAmount: outstanding,
          }, SYSTEM_CTX);
          disbursedApplied++;

          if (spec.status === 'Settled') {
            const actual = Number(spec.actualAmount) || insertedRec.amount;
            const excess = Math.max(0, insertedRec.amount - actual);
            const shortAmt = Math.max(0, actual - insertedRec.amount);
            CashAdvanceRepository.update(insertedRec.id, {
              status: 'Settled',
              settlementSubmittedAt: nowIso,
              settlementActualAmount: actual,
              settlementExcessAmount: excess,
              settlementShortAmount: shortAmt,
              settledBy: 'system',
              settledAt: nowIso,
            }, SYSTEM_CTX);

            // Release outstanding + apply realized (capped at advance).
            const bd2 = BudgetDetailRepository.findById(detail.id);
            const newOut = Math.max(0, (Number(bd2.outstandingAdvanceAmount) || 0) - insertedRec.amount);
            const realizedDelta = Math.min(actual, insertedRec.amount);
            const newRealized = (Number(bd2.realizedAmount) || 0) + realizedDelta;
            const planned = Number(bd2.plannedAmount) || 0;
            BudgetDetailRepository.update(detail.id, {
              outstandingAdvanceAmount: newOut,
              realizedAmount: newRealized,
              remainingAmount: planned - newRealized,
            }, SYSTEM_CTX);
            const freshBudget = BudgetRepository.findById(budget.id);
            BudgetRepository.update(budget.id, {
              totalRealized: (Number(freshBudget.totalRealized) || 0) + realizedDelta,
            }, SYSTEM_CTX);
            settledApplied++;
          }
        }
      });
    });

    console.log('Cash advances inserted=' + inserted + ' skipped=' + skipped +
      '; disbursed=' + disbursedApplied + ' settled=' + settledApplied);
  }

  // ---------- Project Issues (Phase 2c) ----------
  //
  // Eight sample issues covering every terminal + escalation combination:
  //   1. Open + unassigned + Critical (reported today; SLA 1d — will
  //      escalate on tomorrow's sweep)
  //   2. Open + assigned + High (reported 5d ago; SLA breached on the
  //      sweep — the seed leaves `escalated=false` so the first sweep
  //      run will flip it)
  //   3. InProgress + Medium
  //   4. Resolved + Low
  //   5. Closed + Bug (full lifecycle)
  //   6. Escalated Critical (already-escalated to a Director user)
  //   7. Change request + linked to a milestone
  //   8. Risk category — no assignee, medium priority
  //
  // Idempotent: skips rows whose (project, title) match an existing
  // issue.

  const ISSUES = [
    { projectName: 'Sinar Jaya HQ Tower',
      title: 'Concrete cure quality below spec on 2F slab',
      description: 'Sampling test on 2F concrete shows compressive strength ~24 MPa vs 28 MPa spec. Investigate mix ratio and curing conditions.',
      category: 'Bug', priority: 'Critical', riskLevel: 'High',
      status: 'Open', reportedDaysAgo: 0,
      reporterEmail: 'fajar.nugroho@acme.example',
      assigneeEmail: null,
    },
    { projectName: 'Sinar Jaya HQ Tower',
      title: 'Rebar delivery late by 2 weeks',
      description: 'Supplier confirmed the next rebar shipment slipped from 2026-07-15 to 2026-07-29. This will affect the structural frame milestone.',
      category: 'Blocker', priority: 'High', riskLevel: 'High',
      status: 'Open', reportedDaysAgo: 5,
      reporterEmail: 'budi.santoso@acme.example',
      assigneeEmail: 'deni.kurniawan@acme.example',
    },
    { projectName: 'Core Banking Migration',
      title: 'Data migration script fails on legacy account records',
      description: 'Batch 3 (account records with pre-2015 metadata) throws NPE on the target schema. Need mapping for two missing columns.',
      category: 'Bug', priority: 'Medium', riskLevel: 'Medium',
      status: 'InProgress', reportedDaysAgo: 3,
      reporterEmail: 'citra.dewi@acme.example',
      assigneeEmail: 'gita.rahayu@acme.example',
    },
    { projectName: 'Core Banking Migration',
      title: 'Clarify audit log retention requirements',
      description: 'Compliance mentioned indefinite retention, but BAU says 7 years. Please confirm.',
      category: 'Question', priority: 'Low', riskLevel: 'Low',
      status: 'Resolved', reportedDaysAgo: 8, resolvedDaysAgo: 2,
      resolution: 'Confirmed with compliance: 7 years is sufficient — indefinite was a misstatement in the initial requirements doc.',
      reporterEmail: 'hendra.lesmana@acme.example',
      assigneeEmail: 'citra.dewi@acme.example',
    },
    { projectName: 'Sinar Jaya HQ Tower',
      title: 'Site fencing damaged by neighboring construction',
      description: 'North fence section knocked down by adjacent contractor. Need to reinstall and coordinate a shared boundary agreement.',
      category: 'Bug', priority: 'Medium', riskLevel: 'Medium',
      status: 'Closed', reportedDaysAgo: 20, resolvedDaysAgo: 15, closedDaysAgo: 12,
      resolution: 'Fence reinstalled by our contractor at neighbor\u2019s cost. Shared boundary agreement signed on 2026-07-15.',
      rootCause: 'Adjacent site\u2019s crane operator missed the boundary flag during a lift.',
      lessonsLearned: 'Add explicit boundary flags for shared perimeters and re-flag weekly.',
      reporterEmail: 'fajar.nugroho@acme.example',
      assigneeEmail: 'deni.kurniawan@acme.example',
    },
    { projectName: 'Core Banking Migration',
      title: 'Production cutover date at risk',
      description: 'UAT defect count is trending upward instead of down; if the trend continues we\u2019ll miss the Dec 15 cutover.',
      category: 'Risk', priority: 'Critical', riskLevel: 'High',
      status: 'Open', reportedDaysAgo: 2,
      preescalated: true, escalationReason: 'Director sign-off needed on the cutover date.',
      escalatedToEmail: 'andi.wijaya@acme.example',
      reporterEmail: 'citra.dewi@acme.example',
      assigneeEmail: 'citra.dewi@acme.example',
    },
    { projectName: 'Sinar Jaya HQ Tower',
      title: 'Client requests additional loading bay on B1',
      description: 'Client wants an extra loading bay on B1. Impact on structural design + delivery date to be assessed.',
      category: 'ChangeRequest', priority: 'Medium', riskLevel: 'Medium',
      status: 'InProgress', reportedDaysAgo: 6,
      milestoneName: 'MEP Systems',
      reporterEmail: 'budi.santoso@acme.example',
      assigneeEmail: 'deni.kurniawan@acme.example',
    },
    { projectName: 'Sinar Jaya HQ Tower',
      title: 'Concrete supplier alternative sourcing plan',
      description: 'Given the recent QC issue, evaluate a second supplier we can rotate in when volumes exceed 200 m3/day.',
      category: 'Risk', priority: 'Medium', riskLevel: 'Medium',
      status: 'Open', reportedDaysAgo: 1,
      reporterEmail: 'budi.santoso@acme.example',
      assigneeEmail: null,
    },
  ];

  function seedIssues() {
    console.log('--- Seeding project issues ---');
    try {
      OnInstall.migrateProjectIssues();
    } catch (e) {
      console.warn('ProjectIssue migration failed: ' + String(e && e.message || e));
    }

    let inserted = 0, skipped = 0, escalated = 0;

    LockHelper.withLock(function () {
      ISSUES.forEach(function (spec) {
        const proj = ProjectRepository.findAll().find(function (p) {
          return p.name === spec.projectName;
        });
        if (!proj) {
          console.warn('Skipping issue — project not found: ' + spec.projectName);
          skipped++; return;
        }

        // Idempotency: skip if a same-title issue already exists on this project.
        const dupe = ProjectIssueRepository.findByProject(proj.id).find(function (i) {
          return String(i.title || '').toLowerCase() === String(spec.title || '').toLowerCase();
        });
        if (dupe) { skipped++; return; }

        const reporter = spec.reporterEmail ? UserRepository.findByEmail(spec.reporterEmail) : null;
        const assignee = spec.assigneeEmail ? UserRepository.findByEmail(spec.assigneeEmail) : null;
        const escalatedTo = spec.escalatedToEmail ? UserRepository.findByEmail(spec.escalatedToEmail) : null;
        const reporterId = (reporter && reporter.id) || 'system';
        const assigneeId = assignee ? assignee.id : '';
        const escalatedToId = escalatedTo ? escalatedTo.id : '';

        // Optional milestone linkage.
        let milestoneId = '';
        if (spec.milestoneName) {
          const ms = MilestoneRepository.findByProject(proj.id).find(function (m) {
            return m.name === spec.milestoneName;
          });
          if (ms) milestoneId = ms.id;
        }

        function iso(offsetMs) { return new Date(Date.now() + offsetMs).toISOString(); }
        const reportedAt = iso(-(Number(spec.reportedDaysAgo) || 0) * 86400000);
        const resolvedAt = spec.resolvedDaysAgo != null ? iso(-Number(spec.resolvedDaysAgo) * 86400000) : '';
        const closedAt = spec.closedDaysAgo != null ? iso(-Number(spec.closedDaysAgo) * 86400000) : '';
        const nowIso = DateUtil.nowIso();

        const record = {
          issueNumber: IdGenerator.nextSequential('ISSUE', 'ISS-{year}-{seq:4}'),
          projectId: proj.id,
          milestoneId: milestoneId,
          title: spec.title,
          description: spec.description || '',
          category: spec.category,
          priority: spec.priority,
          riskLevel: spec.riskLevel || 'Medium',
          status: spec.status || 'Open',
          reportedBy: reporterId,
          reportedAt: reportedAt,
          assignedTo: assigneeId,
          assignedAt: assigneeId ? reportedAt : '',
          assignedBy: assigneeId ? reporterId : '',
          startedAt: spec.status === 'InProgress' ? iso(-(Number(spec.reportedDaysAgo || 0) - 1) * 86400000) : '',
          dueDate: '',
          resolvedAt: resolvedAt,
          resolvedBy: resolvedAt ? (assigneeId || reporterId) : '',
          resolution: spec.resolution || '',
          closedAt: closedAt,
          closedBy: closedAt ? reporterId : '',
          reopenedAt: '', reopenedBy: '', reopenReason: '',
          rootCause: spec.rootCause || '',
          lessonsLearned: spec.lessonsLearned || '',
          escalated: !!spec.preescalated,
          escalatedAt: spec.preescalated ? nowIso : '',
          escalatedBy: spec.preescalated ? reporterId : '',
          escalatedTo: escalatedToId,
          escalationReason: spec.preescalated ? (spec.escalationReason || 'Manual escalation.') : '',
          tags: spec.tags || '',
          notes: '',
        };

        ProjectIssueRepository.insert(record, SYSTEM_CTX);
        inserted++;
        if (spec.preescalated) escalated++;
      });
    });

    console.log('Issues inserted=' + inserted + ' skipped=' + skipped + ' pre-escalated=' + escalated);
  }

  // ---------- Petty Cash (Phase 2d) ----------
  //
  // Seeds two funds — a project-linked one (Sinar Jaya HQ Tower site petty
  // cash) and an org-wide HQ float — populates each with a mix of Spend,
  // Replenishment, and Draft entries across statuses so custodians +
  // Finance see representative rows on first login. Also seeds one
  // completed monthly reconciliation to prime the Recon tab.
  //
  // Idempotent: matches by fund name + entry description.

  const PC_FUNDS = [
    { name: 'Sinar Jaya Site Petty Cash',
      projectName: 'Sinar Jaya HQ Tower',
      custodianEmail: 'fajar.nugroho@acme.example',   // Supervisor
      openingBalance: 5000000,
      replenishThreshold: 1500000,
      notes: 'Held on-site by the shift supervisor. Small logistics + safety spend.' },
    { name: 'HQ Office Petty Cash',
      projectName: null,
      custodianEmail: 'gita.rahayu@acme.example',     // Employee at HQ
      openingBalance: 3000000,
      replenishThreshold: 1000000,
      notes: 'Front-desk cash box for office consumables, courier, and taxis.' },
  ];

  const PC_ENTRIES = [
    // Sinar Jaya Site (custodian: Fajar)
    { fundName: 'Sinar Jaya Site Petty Cash',
      type: 'Spend', amount: 350000, daysAgo: 25, status: 'Posted',
      description: 'Safety helmets (3 units) for new hires',
      vendor: 'PT Safety Prima',
      submitterEmail: 'fajar.nugroho@acme.example' },
    { fundName: 'Sinar Jaya Site Petty Cash',
      type: 'Spend', amount: 180000, daysAgo: 22, status: 'Posted',
      description: 'Site drinking water 4x jerrycan',
      vendor: 'Aqua Depot',
      submitterEmail: 'fajar.nugroho@acme.example' },
    { fundName: 'Sinar Jaya Site Petty Cash',
      type: 'Spend', amount: 780000, daysAgo: 18, status: 'Posted',
      description: 'Emergency repair — concrete mixer belt replacement',
      vendor: 'Bengkel Sentosa',
      submitterEmail: 'fajar.nugroho@acme.example' },
    { fundName: 'Sinar Jaya Site Petty Cash',
      type: 'Replenishment', amount: 2000000, daysAgo: 15, status: 'Posted',
      description: 'Weekly top-up from Finance',
      submitterEmail: 'eka.pratiwi@acme.example' },
    { fundName: 'Sinar Jaya Site Petty Cash',
      type: 'Spend', amount: 420000, daysAgo: 10, status: 'Posted',
      description: 'Print outs and photocopies for permit filing',
      vendor: 'Kopi Toko',
      submitterEmail: 'fajar.nugroho@acme.example' },
    { fundName: 'Sinar Jaya Site Petty Cash',
      type: 'Spend', amount: 950000, daysAgo: 5, status: 'Submitted',
      description: 'Ojek + parking for weekend material inspections',
      submitterEmail: 'fajar.nugroho@acme.example' },
    { fundName: 'Sinar Jaya Site Petty Cash',
      type: 'Spend', amount: 250000, daysAgo: 3, status: 'Approved',
      description: 'Weekend snacks for overtime crew',
      vendor: 'Warung Ibu Sri',
      submitterEmail: 'fajar.nugroho@acme.example' },
    { fundName: 'Sinar Jaya Site Petty Cash',
      type: 'Spend', amount: 180000, daysAgo: 1, status: 'Draft',
      description: 'Reflective vests (2 units) — still awaiting receipt',
      submitterEmail: 'fajar.nugroho@acme.example' },
    // HQ Office (custodian: Gita)
    { fundName: 'HQ Office Petty Cash',
      type: 'Spend', amount: 145000, daysAgo: 20, status: 'Posted',
      description: 'Coffee + tea supplies for pantry',
      vendor: 'Superindo',
      submitterEmail: 'gita.rahayu@acme.example' },
    { fundName: 'HQ Office Petty Cash',
      type: 'Spend', amount: 90000, daysAgo: 18, status: 'Posted',
      description: 'Courier — sending contracts to client',
      vendor: 'JNE Express',
      submitterEmail: 'gita.rahayu@acme.example' },
    { fundName: 'HQ Office Petty Cash',
      type: 'Spend', amount: 210000, daysAgo: 12, status: 'Posted',
      description: 'Taxi refunds — 3 client meetings this month',
      submitterEmail: 'gita.rahayu@acme.example' },
    { fundName: 'HQ Office Petty Cash',
      type: 'Spend', amount: 78000, daysAgo: 9, status: 'Posted',
      description: 'Whiteboard markers + sticky notes',
      vendor: 'ATK Sinar',
      submitterEmail: 'gita.rahayu@acme.example' },
    { fundName: 'HQ Office Petty Cash',
      type: 'Spend', amount: 320000, daysAgo: 6, status: 'Posted',
      description: 'Client visit refreshments',
      vendor: 'Cafe Kopi',
      submitterEmail: 'gita.rahayu@acme.example' },
    { fundName: 'HQ Office Petty Cash',
      type: 'Spend', amount: 130000, daysAgo: 4, status: 'Submitted',
      description: 'Batteries for wireless keyboards + mouse (5 sets)',
      vendor: 'Ace Hardware',
      submitterEmail: 'gita.rahayu@acme.example' },
    { fundName: 'HQ Office Petty Cash',
      type: 'Spend', amount: 60000, daysAgo: 2, status: 'Rejected',
      description: 'Personal snack — rejected during Finance review',
      rejectReason: 'Not a business expense — personal snack not reimbursable via petty cash.',
      submitterEmail: 'gita.rahayu@acme.example' },
  ];

  const PC_RECONS = [
    { fundName: 'Sinar Jaya Site Petty Cash',
      periodDaysAgo: [30, 1],
      physicalDelta: 0,
      status: 'Approved',
      submitterEmail: 'fajar.nugroho@acme.example' },
  ];

  function seedPettyCash() {
    console.log('--- Seeding petty cash ---');
    try {
      OnInstall.migratePettyCash();
    } catch (e) {
      console.warn('PettyCash migration failed: ' + String(e && e.message || e));
    }

    let insertedFunds = 0, skippedFunds = 0, insertedEntries = 0, skippedEntries = 0, insertedRecons = 0;

    LockHelper.withLock(function () {
      // --- Funds ---
      const fundIdByName = {};
      PC_FUNDS.forEach(function (spec) {
        const dupe = PettyCashFundRepository.findAll().find(function (f) {
          return String(f.name || '').toLowerCase() === String(spec.name || '').toLowerCase();
        });
        if (dupe) { fundIdByName[spec.name] = dupe.id; skippedFunds++; return; }

        const custodian = UserRepository.findByEmail(spec.custodianEmail);
        if (!custodian) {
          console.warn('Skipping fund ' + spec.name + ' — custodian ' + spec.custodianEmail + ' not found.');
          return;
        }
        const project = spec.projectName
          ? ProjectRepository.findAll().find(function (p) { return p.name === spec.projectName; })
          : null;

        const fundNumber = IdGenerator.nextSequential('PETTY_CASH_FUND', 'PCF-{year}-{seq:3}');
        const now = DateUtil.nowIso();
        const rec = PettyCashFundRepository.insert({
          fundNumber: fundNumber,
          name: spec.name,
          custodianUserId: custodian.id,
          projectId: project ? project.id : '',
          openingBalance: spec.openingBalance,
          currentBalance: spec.openingBalance,
          replenishThreshold: spec.replenishThreshold,
          currency: 'IDR',
          status: PETTY_CASH_FUND_STATUS.ACTIVE,
          openedAt: now,
          openedBy: 'system',
          notes: spec.notes || '',
        }, SYSTEM_CTX);
        fundIdByName[spec.name] = rec.id;
        insertedFunds++;
      });

      // --- Entries ---
      // Sort by daysAgo desc so Posted ledger balances build in chronological order.
      const entriesSorted = PC_ENTRIES.slice().sort(function (a, b) { return b.daysAgo - a.daysAgo; });
      entriesSorted.forEach(function (spec) {
        const fundId = fundIdByName[spec.fundName];
        if (!fundId) { skippedEntries++; return; }

        const dupe = PettyCashEntryRepository.findByFund(fundId).find(function (e) {
          return String(e.description || '').toLowerCase() === String(spec.description || '').toLowerCase();
        });
        if (dupe) { skippedEntries++; return; }

        const submitter = spec.submitterEmail ? UserRepository.findByEmail(spec.submitterEmail) : null;
        const submitterId = submitter ? submitter.id : 'system';

        const entryDate = new Date(Date.now() - spec.daysAgo * 86400 * 1000).toISOString().slice(0, 10);
        const sign = spec.type === PETTY_CASH_ENTRY_TYPE.SPEND ? -1 : 1;
        const signedAmount = sign * Math.abs(spec.amount);

        const entryNumber = IdGenerator.nextSequential('PETTY_CASH_ENTRY', 'PCE-{year}-{seq:4}');
        const now = DateUtil.nowIso();
        const base = {
          entryNumber: entryNumber,
          fundId: fundId,
          type: spec.type,
          status: spec.status,
          amount: Math.abs(spec.amount),
          amountSigned: signedAmount,
          currency: 'IDR',
          entryDate: entryDate,
          description: spec.description,
          vendor: spec.vendor || '',
          submittedBy: submitterId,
          submittedAt: now,
          notes: '',
        };
        if (spec.status === PETTY_CASH_ENTRY_STATUS.APPROVED ||
            spec.status === PETTY_CASH_ENTRY_STATUS.POSTED) {
          base.approvedAt = now;
          base.approvedBy = submitterId;
        }
        if (spec.status === PETTY_CASH_ENTRY_STATUS.REJECTED) {
          base.rejectedAt = now;
          base.rejectedBy = submitterId;
          base.rejectReason = spec.rejectReason || 'Not a business expense.';
        }
        if (spec.status === PETTY_CASH_ENTRY_STATUS.POSTED) {
          base.postedAt = now;
          base.postedBy = submitterId;
          // Move the fund balance; keep balanceAfter aligned.
          const adjusted = PettyCashFundRepository.adjustBalance(fundId, signedAmount, SYSTEM_CTX);
          base.balanceAfter = adjusted.newBalance;
        }

        PettyCashEntryRepository.insert(base, SYSTEM_CTX);
        insertedEntries++;
      });

      // --- Reconciliations ---
      PC_RECONS.forEach(function (spec) {
        const fundId = fundIdByName[spec.fundName];
        if (!fundId) return;
        const dupeExists = PettyCashReconciliationRepository.findByFund(fundId).length > 0;
        if (dupeExists) return;

        const fund = PettyCashFundRepository.findById(fundId);
        const periodStart = new Date(Date.now() - spec.periodDaysAgo[0] * 86400 * 1000).toISOString().slice(0, 10);
        const periodEnd = new Date(Date.now() - spec.periodDaysAgo[1] * 86400 * 1000).toISOString().slice(0, 10);

        // Recompute ledger up to periodEnd.
        const entries = PettyCashEntryRepository.findByFund(fundId);
        let ledger = Number(fund.openingBalance) || 0;
        entries.forEach(function (e) {
          if (e.status !== PETTY_CASH_ENTRY_STATUS.POSTED) return;
          if (String(e.entryDate || '') > periodEnd) return;
          ledger += Number(e.amountSigned) || 0;
        });
        const physical = ledger + (spec.physicalDelta || 0);
        const variance = physical - ledger;

        const submitter = spec.submitterEmail ? UserRepository.findByEmail(spec.submitterEmail) : null;
        const submitterId = submitter ? submitter.id : 'system';
        const reconNumber = IdGenerator.nextSequential('PETTY_CASH_RECON', 'PCR-{year}-{seq:2}');
        const now = DateUtil.nowIso();
        PettyCashReconciliationRepository.insert({
          reconciliationNumber: reconNumber,
          fundId: fundId,
          periodStart: periodStart,
          periodEnd: periodEnd,
          openingBalance: Number(fund.openingBalance) || 0,
          ledgerBalance: ledger,
          physicalBalance: physical,
          variance: variance,
          varianceReason: variance === 0 ? '' : 'Rounding on till.',
          status: spec.status || PETTY_CASH_RECON_STATUS.APPROVED,
          submittedAt: now,
          submittedBy: submitterId,
          approvedAt: now,
          approvedBy: submitterId,
        }, SYSTEM_CTX);
        PettyCashFundRepository.update(fundId, { lastReconciledAt: now }, SYSTEM_CTX);
        insertedRecons++;
      });
    });

    console.log('PettyCash funds=' + insertedFunds + ' (skipped ' + skippedFunds + ')' +
      ' entries=' + insertedEntries + ' (skipped ' + skippedEntries + ')' +
      ' recons=' + insertedRecons);
  }

  // ---------- Budget Requests (Phase 2e) ----------
  //
  // Seeds mid-cycle budget-revision requests against the Sinar Jaya HQ
  // Tower Approved FY2026 budget, so every state in the state machine is
  // visible on first login:
  //
  //   1. Draft            — owner still editing
  //   2. PendingPM        — needs the project PM to sign off
  //   3. PendingFinance   — PM signed off, Finance next
  //   4. PendingDirector  — clears both PM + Finance, Director next
  //   5. Applied Increase — full ladder walked, mutation landed on MA
  //   6. Applied Transfer — full ladder walked; source ↓ target ↑
  //   7. Rejected         — PM rejected the request, requester can revise
  //
  // Applied rows also mutate the linked BudgetDetail(s) and roll up
  // `Budgets.totalPlanned` (Transfer is net-zero on the budget header).
  //
  // Idempotent: dedupes on (projectId, budgetDetailId, type, amount,
  // justification). Skips silently on repeated runs.

  const BUDGET_REQUESTS = [
    // 1. Draft — small Increase on TOOLS, PM does not need to see this yet
    { projectName: 'Sinar Jaya HQ Tower', fiscalYear: 2026,
      sourceCode: 'TOOLS', type: 'Increase', amount: 3500000,
      justification: 'Adding a second Bluebeam Studio seat for the coordination team.',
      requesterEmail: 'hendra.lesmana@acme.example',
      status: 'Draft' },

    // 2. PendingPM — small Increase (< PM threshold would auto-skip PM,
    //    so use > 5M to land on the PM step for the project's PM)
    { projectName: 'Sinar Jaya HQ Tower', fiscalYear: 2026,
      sourceCode: 'TRAINING', type: 'Increase', amount: 8500000,
      justification: 'Additional HSE certification cohort — 12 new site workers joined this month.',
      requesterEmail: 'fajar.nugroho@acme.example',
      status: 'PendingPM' },

    // 3. PendingFinance — PM has already signed off
    { projectName: 'Sinar Jaya HQ Tower', fiscalYear: 2026,
      sourceCode: 'EQUIPMENT', type: 'Increase', amount: 22000000,
      justification: 'Extended crane rental to cover slower-than-expected concrete cure on 2F slab.',
      requesterEmail: 'budi.santoso@acme.example',
      status: 'PendingFinance' },

    // 4. PendingDirector — ≥ Director threshold (50M) → PM → Finance → Director
    { projectName: 'Sinar Jaya HQ Tower', fiscalYear: 2026,
      sourceCode: 'CONTINGENCY', type: 'Increase', amount: 75000000,
      justification: 'Foundation contingency raised after rebar supplier slippage — buys us schedule float.',
      requesterEmail: 'budi.santoso@acme.example',
      status: 'PendingDirector' },

    // 5. Applied Increase — full ladder walked, delta already applied to
    //    the MA (updates realizedRemaining + totalPlanned rollup)
    { projectName: 'Sinar Jaya HQ Tower', fiscalYear: 2026,
      sourceCode: 'SALARY', type: 'Increase', amount: 30000000,
      justification: 'Overtime coverage for weekend concrete pours during monsoon prep.',
      requesterEmail: 'budi.santoso@acme.example',
      status: 'Applied' },

    // 6. Applied Transfer — reallocates MARKETING → TRAVEL on the same budget
    { projectName: 'Sinar Jaya HQ Tower', fiscalYear: 2026,
      sourceCode: 'MARKETING', targetCode: 'TRAVEL',
      type: 'Transfer', amount: 20000000,
      justification: 'Skipping the launch teaser drone footage — reallocating to extra site visits.',
      requesterEmail: 'budi.santoso@acme.example',
      status: 'Applied' },

    // 7. Rejected — PM turned it down; owner can revise back to Draft
    { projectName: 'Sinar Jaya HQ Tower', fiscalYear: 2026,
      sourceCode: 'OTHER', type: 'Increase', amount: 6000000,
      justification: 'Miscellaneous petty expenses buffer.',
      requesterEmail: 'hendra.lesmana@acme.example',
      rejectReason: 'Bundle these under the existing CONTINGENCY line, not OTHER. Please revise.',
      status: 'Rejected' },
  ];

  function seedBudgetRequests() {
    console.log('--- Seeding budget requests ---');
    try {
      OnInstall.migrateBudgetRequests();
    } catch (e) {
      console.warn('BudgetRequest migration failed: ' + String(e && e.message || e));
    }

    let inserted = 0, skipped = 0, applied = 0;

    LockHelper.withLock(function () {
      BUDGET_REQUESTS.forEach(function (spec) {
        const proj = ProjectRepository.findAll().find(function (p) {
          return p.name === spec.projectName;
        });
        if (!proj) { console.warn('Skipping BRQ — project not found: ' + spec.projectName); skipped++; return; }

        const budget = BudgetRepository.findByProjectAndYear(proj.id, spec.fiscalYear);
        if (!budget) { console.warn('Skipping BRQ — budget not found: ' + spec.projectName + ' FY ' + spec.fiscalYear); skipped++; return; }
        if (budget.status !== BUDGET_STATUS.APPROVED) {
          console.warn('Skipping BRQ — budget must be Approved but is ' + budget.status);
          skipped++; return;
        }

        const sourceCat = BudgetCategoryRepository.findByCode(spec.sourceCode);
        if (!sourceCat) { console.warn('Skipping BRQ — source category not found: ' + spec.sourceCode); skipped++; return; }
        const details = BudgetDetailRepository.findByBudget(budget.id);
        const sourceDetail = details.find(function (d) { return d.categoryId === sourceCat.id; });
        if (!sourceDetail) { console.warn('Skipping BRQ — source MA line missing: ' + spec.sourceCode); skipped++; return; }

        let targetDetail = null;
        let targetCat = null;
        if (spec.type === BUDGET_REQUEST_TYPE.TRANSFER) {
          targetCat = BudgetCategoryRepository.findByCode(spec.targetCode);
          if (!targetCat) { console.warn('Skipping Transfer BRQ — target category missing: ' + spec.targetCode); skipped++; return; }
          targetDetail = details.find(function (d) { return d.categoryId === targetCat.id; });
          if (!targetDetail) { console.warn('Skipping Transfer BRQ — target MA line missing: ' + spec.targetCode); skipped++; return; }
        }

        const requester = spec.requesterEmail ? UserRepository.findByEmail(spec.requesterEmail) : null;
        const requesterId = (requester && requester.id) || 'system';

        // Idempotency dedupe.
        const dupe = BudgetRequestRepository.findByBudgetDetail(sourceDetail.id).find(function (r) {
          return r.type === spec.type
            && Math.abs((Number(r.amount) || 0) - (Number(spec.amount) || 0)) < 0.01
            && String(r.justification || '') === String(spec.justification || '');
        });
        if (dupe) { skipped++; return; }

        const nowIso = DateUtil.nowIso();
        const requestNumber = IdGenerator.nextSequential('BUDGET_REQUEST', 'BRQ-{year}-{seq:4}');

        const record = {
          requestNumber: requestNumber,
          projectId: proj.id,
          budgetId: budget.id,
          budgetDetailId: sourceDetail.id,
          categoryId: sourceDetail.categoryId,
          maCode: sourceDetail.maCode || '',
          targetBudgetDetailId: targetDetail ? targetDetail.id : '',
          targetCategoryId: targetDetail ? targetDetail.categoryId : '',
          targetMaCode: targetDetail ? (targetDetail.maCode || '') : '',
          type: spec.type,
          amount: Number(spec.amount) || 0,
          currency: Config.DEFAULT_CURRENCY || 'IDR',
          justification: spec.justification || '',
          requesterId: requesterId,
          status: BUDGET_REQUEST_STATUS.DRAFT,
          approvalChain: '',
          notes: '',
        };

        // Non-Draft rows get a synthetic, walked-forward approval chain.
        if (spec.status !== BUDGET_REQUEST_STATUS.DRAFT) {
          record.submittedAt = nowIso;
          const chain = ApprovalService.buildBudgetRequestChain({
            amount: record.amount,
            projectId: record.projectId,
          }, requesterId);

          let targetIdx = 0;
          switch (spec.status) {
            case BUDGET_REQUEST_STATUS.PENDING_PM:
              targetIdx = chain.steps.findIndex(function (s) { return s.role === 'PM'; });
              if (targetIdx < 0) targetIdx = 0;
              break;
            case BUDGET_REQUEST_STATUS.PENDING_FINANCE:
              targetIdx = chain.steps.findIndex(function (s) { return s.role === 'FINANCE'; });
              if (targetIdx < 0) targetIdx = 0;
              break;
            case BUDGET_REQUEST_STATUS.PENDING_DIRECTOR:
              targetIdx = chain.steps.findIndex(function (s) { return s.role === 'DIRECTOR'; });
              if (targetIdx < 0) targetIdx = 0;
              break;
            case BUDGET_REQUEST_STATUS.APPLIED:
              targetIdx = chain.steps.length;
              break;
            case BUDGET_REQUEST_STATUS.REJECTED:
              targetIdx = chain.currentIndex;
              break;
            default:
              targetIdx = 0;
          }

          while (chain.currentIndex < targetIdx && chain.currentIndex < chain.steps.length) {
            const step = chain.steps[chain.currentIndex];
            if (step.status === 'pending') {
              step.status = 'approved';
              step.actorId = 'system';
              step.actorLabel = 'seeded';
              step.actedAt = nowIso;
              step.note = 'Seeded approval';
            }
            chain.currentIndex++;
          }
          if (chain.currentIndex >= chain.steps.length) {
            chain.terminal = true;
            chain.terminalReason = 'approved';
          }

          if (spec.status === BUDGET_REQUEST_STATUS.REJECTED) {
            const step = chain.steps[chain.currentIndex] || chain.steps[chain.steps.length - 1];
            step.status = 'rejected';
            step.actorId = 'system';
            step.actorLabel = 'seeded';
            step.actedAt = nowIso;
            step.note = spec.rejectReason || 'No reason recorded.';
            chain.terminal = true;
            chain.terminalReason = 'rejected';
            record.rejectedBy = 'system';
            record.rejectedAt = nowIso;
            record.rejectReason = spec.rejectReason || 'No reason recorded.';
            record.notes = '[Rejected on ' + nowIso + '] ' + record.rejectReason;
            record.status = BUDGET_REQUEST_STATUS.REJECTED;
          } else {
            record.approvalChain = ApprovalService.serialize(chain);
            record.status = ApprovalService.budgetRequestStatusFor(chain);
          }
          record.approvalChain = ApprovalService.serialize(chain);

          if (chain.terminal && chain.terminalReason === 'approved') {
            record.approvedBy = 'system';
            record.approvedAt = nowIso;
          }
        }

        const insertedRec = BudgetRequestRepository.insert(record, SYSTEM_CTX);
        inserted++;

        // For Applied requests, walk the mutation through
        // BudgetService.applyBudgetRequest so BudgetDetail figures move
        // exactly like they would in production.
        if (spec.status === BUDGET_REQUEST_STATUS.APPLIED) {
          try {
            const snapshot = BudgetService.applyBudgetRequest(insertedRec, SYSTEM_CTX);
            BudgetRequestRepository.update(insertedRec.id, Object.assign({
              status: BUDGET_REQUEST_STATUS.APPLIED,
              appliedAt: nowIso,
              appliedBy: 'system',
            }, snapshot), SYSTEM_CTX);
            applied++;
          } catch (e) {
            console.warn('Applied BRQ mutation failed for ' + insertedRec.requestNumber +
              ': ' + String(e && e.message || e));
          }
        }
      });
    });

    console.log('Budget requests inserted=' + inserted + ' skipped=' + skipped + ' applied=' + applied);
  }

  // ---------- Demo login accounts ----------
  //
  // Creates one User row per role code so you can log in as each
  // persona and see the role-aware Dashboard, Approval Inbox, and
  // Preferences pages behave differently. Links each User to its
  // seeded Employee so the "my assignments / my expenses" widgets
  // have data to show.
  //
  // Every account uses the same well-known password below because
  // this is demo data — safe to change once you're done exploring.
  // Idempotent: skips rows where a User with that email already
  // exists.

  const DEMO_PASSWORD = 'Demo1234!';

  const DEMO_USERS = [
    { employeeEmail: 'andi.wijaya@acme.example',   roleCode: 'DIRECTOR' },
    { employeeEmail: 'eka.pratiwi@acme.example',   roleCode: 'FINANCE'  },
    { employeeEmail: 'budi.santoso@acme.example',  roleCode: 'PM'       },
    { employeeEmail: 'citra.dewi@acme.example',    roleCode: 'PM'       },
    { employeeEmail: 'deni.kurniawan@acme.example',roleCode: 'OM'       },
    { employeeEmail: 'fajar.nugroho@acme.example', roleCode: 'SUPERVISOR' },
    { employeeEmail: 'gita.rahayu@acme.example',   roleCode: 'EMPLOYEE' },
    { employeeEmail: 'hendra.lesmana@acme.example',roleCode: 'EMPLOYEE' },
  ];

  function seedDemoUsers() {
    console.log('--- Seeding demo login accounts ---');
    let created = 0, skipped = 0;
    const summary = [];

    DEMO_USERS.forEach(function (spec) {
      // Skip if an active User for this email already exists.
      const existing = UserRepository.findByEmail(spec.employeeEmail);
      if (existing) {
        skipped++;
        summary.push('  · SKIP ' + spec.employeeEmail + ' (' + spec.roleCode + ') — already exists');
        return;
      }

      const employee = EmployeeRepository.findByEmail(spec.employeeEmail);
      if (!employee) {
        skipped++;
        summary.push('  · SKIP ' + spec.employeeEmail + ' (' + spec.roleCode +
          ') — employee record missing; run seedDemoEmployees first');
        return;
      }

      const role = RoleRepository.findByCode(spec.roleCode);
      if (!role) {
        skipped++;
        summary.push('  · SKIP ' + spec.employeeEmail + ' (' + spec.roleCode +
          ') — role not found; run seedRoles first');
        return;
      }

      // Sheet-level write so we don't hit the AuthService's "cannot
      // create user with existing employeeId" guard — this is seed
      // data and we deliberately want the mapping.
      const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
      const userSheet = ss.getSheetByName(SHEETS.USERS);
      const now = DateUtil.nowIso();
      userSheet.appendRow([
        IdGenerator.generate(ID_PREFIX.USER),
        spec.employeeEmail,
        Hasher.hash(DEMO_PASSWORD),
        role.id,
        employee.id,
        USER_STATUS.ACTIVE,
        '',    // lastLoginAt
        0,     // failedLoginCount
        '',    // passwordResetToken
        '',    // passwordResetExpiry
        now, 'system', now, 'system', false,
      ]);
      created++;
      summary.push('  · OK   ' + spec.employeeEmail + ' (' + spec.roleCode + ')');
    });

    console.log(summary.join('\n'));
    console.log('==========================================================');
    console.log('DEMO LOGINS — ' + created + ' created, ' + skipped + ' skipped');
    console.log('Password for every account below: ' + DEMO_PASSWORD);
    console.log('==========================================================');
    DEMO_USERS.forEach(function (spec) {
      console.log('  ' + spec.roleCode.padEnd(10) + ' → ' + spec.employeeEmail);
    });
    console.log('==========================================================');
    console.log('Log in with any of these to see the matching Dashboard');
    console.log('variant, Approval Inbox scope, and preferences page.');
    console.log('==========================================================');

    return { created: created, skipped: skipped };
  }

  // ---------- Notifications ----------

  /**
   * Seeds a small, representative set of notifications so the Bell has
   * content on first load. Uses whichever demo user is available:
   *   - Prefers the default admin.
   *   - Falls back to any active user if the admin isn't seeded yet.
   *
   * Idempotent: if the user already has any notifications rows, this
   * function is a no-op. Won't double-seed on repeated runs.
   */
  function seedNotifications() {
    console.log('--- Seeding notifications ---');
    try {
      OnInstall.migrateNotifications();
    } catch (e) {
      console.warn('Notifications migration failed: ' + String(e && e.message || e));
    }

    // Pick a target user. The demo notifications go to whoever most
    // resembles a "director" so all the Bell states are visible with a
    // single login (approve/reject/pay all trigger notifications to the
    // requester, whereas step-pending targets approvers — the admin
    // usually plays both roles in the demo).
    let user = UserRepository.findByEmail(Config.SUPPORT_EMAIL);
    if (!user) {
      const all = UserRepository.findAll();
      user = all.find(function (u) { return u.status === USER_STATUS.ACTIVE; });
    }
    if (!user) {
      console.warn('No user available to seed notifications for.');
      return;
    }

    const existing = NotificationRepository.findByUser(user.id);
    if (existing && existing.length) {
      console.log('  Notifications already seeded for ' + user.email + ' (' +
        existing.length + ' rows). Skipping.');
      return;
    }

    // Try to reference a real expense + budget so the deep-links work.
    const anyExpense = ExpenseRepository.findAll()[0];
    const anyBudget = BudgetRepository.findAll()[0];
    const expenseLink = anyExpense ? '#/expenses/' + anyExpense.id : '#/expenses';
    const budgetLink = anyBudget ? '#/budgets/' + anyBudget.id : '#/budgets';
    const expNumber = anyExpense ? anyExpense.expenseNumber : 'EXP-2026-0001';
    const budYear = anyBudget ? anyBudget.fiscalYear : 2026;

    const now = Date.now();
    const iso = function (offsetMs) {
      return new Date(now + offsetMs).toISOString();
    };

    const samples = [
      { minutesAgo: 8, category: NOTIFICATION_CATEGORY.APPROVAL,
        type: NOTIFICATION_TYPE.EXPENSE_STEP_PENDING,
        title: 'Expense awaiting your approval',
        body: expNumber + ' (IDR 45,000,000) needs Finance approval. Step 2 of 2.',
        link: expenseLink, relatedType: 'expense',
        relatedId: anyExpense ? anyExpense.id : '', isRead: false },
      { minutesAgo: 42, category: NOTIFICATION_CATEGORY.BUDGET,
        type: NOTIFICATION_TYPE.BUDGET_STEP_PENDING,
        title: 'Budget awaiting your approval',
        body: 'Budget FY ' + budYear + ' (IDR 2,500,000,000) needs Director approval.',
        link: budgetLink, relatedType: 'budget',
        relatedId: anyBudget ? anyBudget.id : '', isRead: false },
      { minutesAgo: 90, category: NOTIFICATION_CATEGORY.APPROVAL,
        type: NOTIFICATION_TYPE.EXPENSE_APPROVED,
        title: 'Your expense was approved',
        body: expNumber + ' is fully approved and ready for payment by Finance.',
        link: expenseLink, relatedType: 'expense',
        relatedId: anyExpense ? anyExpense.id : '', isRead: false },
      { minutesAgo: 3 * 60, category: NOTIFICATION_CATEGORY.APPROVAL,
        type: NOTIFICATION_TYPE.EXPENSE_PAID,
        title: 'Expense marked as paid',
        body: 'EXP-2026-0012 (IDR 12,500,000) was marked paid by Finance — ref: TRF-20260728-004.',
        link: '#/expenses', relatedType: 'expense', relatedId: '', isRead: true },
      { minutesAgo: 26 * 60, category: NOTIFICATION_CATEGORY.APPROVAL,
        type: NOTIFICATION_TYPE.EXPENSE_REJECTED,
        title: 'Your expense was rejected',
        body: 'EXP-2026-0007 was rejected by Finance. Reason: Missing receipt scan. You can revise and re-submit.',
        link: '#/expenses', relatedType: 'expense', relatedId: '', isRead: true },
    ];

    LockHelper.withLock(function () {
      const rows = samples.map(function (s) {
        return {
          userId: user.id,
          category: s.category,
          type: s.type,
          title: s.title,
          body: s.body,
          link: s.link,
          relatedType: s.relatedType,
          relatedId: s.relatedId,
          isRead: s.isRead,
          readAt: s.isRead ? iso(-(s.minutesAgo - 5) * 60000) : '',
          emailStatus: '',
        };
      });
      const inserted = NotificationRepository.insertMany(rows, SYSTEM_CTX);
      // Back-date createdAt so the "5m ago / 3h ago" labels look real.
      // NotificationRepository writes with the current now, so we patch
      // via a direct sheet update using base.update.
      inserted.forEach(function (r, idx) {
        const backdated = iso(-samples[idx].minutesAgo * 60000);
        NotificationRepository.update(r.id, { createdAt: backdated }, SYSTEM_CTX);
      });
      console.log('  Seeded ' + inserted.length + ' notifications for ' + user.email + '.');
    });
  }

  function seedAll() {
    console.log('==========================================================');
    console.log('DEMO DATA SEED — begin');
    console.log('==========================================================');
    seedEmployees();
    seedClients();
    seedProjectsAndMilestones();
    seedAssignments();
    seedBudgets();
    seedExpenses();
    seedCashAdvances();
    seedIssues();
    seedPettyCash();
    seedBudgetRequests();
    seedDemoUsers();
    seedNotifications();
    console.log('==========================================================');
    console.log('DEMO DATA SEED — complete.');
    console.log('Log in as ' + Config.SUPPORT_EMAIL + ' (admin) or any demo');
    console.log('user (password: ' + DEMO_PASSWORD + ') to explore the app.');
    console.log('==========================================================');
  }

  return {
    seedEmployees: seedEmployees,
    seedClients: seedClients,
    seedProjectsAndMilestones: seedProjectsAndMilestones,
    seedAssignments: seedAssignments,
    seedBudgets: seedBudgets,
    seedExpenses: seedExpenses,
    seedCashAdvances: seedCashAdvances,
    seedIssues: seedIssues,
    seedPettyCash: seedPettyCash,
    seedBudgetRequests: seedBudgetRequests,
    seedDemoUsers: seedDemoUsers,
    seedNotifications: seedNotifications,
    seedAll: seedAll,
  };
})();

// ---------------------------------------------------------------------------
// Top-level wrappers exposed to the Apps Script "Run" dropdown.
// ---------------------------------------------------------------------------

function seedDemoData() {
  return SeedDemoData.seedAll();
}

function seedDemoEmployees() {
  return SeedDemoData.seedEmployees();
}

function seedDemoClients() {
  return SeedDemoData.seedClients();
}

function seedDemoProjects() {
  return SeedDemoData.seedProjectsAndMilestones();
}

function seedDemoAssignments() {
  return SeedDemoData.seedAssignments();
}

function seedDemoBudgets() {
  return SeedDemoData.seedBudgets();
}

function seedDemoExpenses() {
  return SeedDemoData.seedExpenses();
}

function seedDemoCashAdvances() {
  return SeedDemoData.seedCashAdvances();
}

function seedDemoIssues() {
  return SeedDemoData.seedIssues();
}

function seedDemoPettyCash() {
  return SeedDemoData.seedPettyCash();
}

function seedDemoBudgetRequests() {
  return SeedDemoData.seedBudgetRequests();
}

function seedDemoUsers() {
  return SeedDemoData.seedDemoUsers();
}

function seedDemoNotifications() {
  return SeedDemoData.seedNotifications();
}
