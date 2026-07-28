/**
 * Drive integration for per-project subfolders and file uploads.
 *
 * All folders live under Config.DRIVE_ROOT_FOLDER_ID. Structure:
 *   <root>/
 *     projects/
 *       <PRJ-2026-0001> - Client Name/
 *         contracts/
 *         receipts/
 *         photos/
 *         reports/
 *     clients/
 *       <clientCode> - Company Name/
 *     employees/
 *       <EMP-2026-0001>/
 */

const DriveHelper = (function () {
  function getOrCreateChild(parent, name) {
    const iter = parent.getFoldersByName(name);
    if (iter.hasNext()) return iter.next();
    return parent.createFolder(name);
  }

  function ensureRootChildren() {
    const root = getDriveRoot();
    return {
      root: root,
      projects: getOrCreateChild(root, 'projects'),
      clients: getOrCreateChild(root, 'clients'),
      employees: getOrCreateChild(root, 'employees'),
    };
  }

  function createProjectFolder(projectNumber, projectName, clientName) {
    const parents = ensureRootChildren();
    const folderName = projectNumber + ' - ' + (clientName || 'Unknown') + ' - ' + projectName;
    const projectFolder = parents.projects.createFolder(folderName);
    projectFolder.createFolder('contracts');
    projectFolder.createFolder('receipts');
    projectFolder.createFolder('photos');
    projectFolder.createFolder('reports');
    return projectFolder;
  }

  function createClientFolder(clientCode, companyName) {
    const parents = ensureRootChildren();
    return parents.clients.createFolder(clientCode + ' - ' + companyName);
  }

  function createEmployeeFolder(employeeNumber) {
    const parents = ensureRootChildren();
    return parents.employees.createFolder(employeeNumber);
  }

  function getFile(fileId) {
    try {
      return DriveApp.getFileById(fileId);
    } catch (_e) {
      return null;
    }
  }

  function fileExists(fileId) {
    return getFile(fileId) !== null;
  }

  function fileUrl(fileId) {
    const f = getFile(fileId);
    return f ? f.getUrl() : null;
  }

  return {
    ensureRootChildren: ensureRootChildren,
    createProjectFolder: createProjectFolder,
    createClientFolder: createClientFolder,
    createEmployeeFolder: createEmployeeFolder,
    getFile: getFile,
    fileExists: fileExists,
    fileUrl: fileUrl,
  };
})();
