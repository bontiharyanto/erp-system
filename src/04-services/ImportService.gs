/**
 * ImportService — bulk CSV import orchestrator (Phase 2h).
 *
 * User-facing behaviour:
 *
 *   metadata(resource?)   — catalogue of resources the caller may import,
 *                            each with its column definitions and notes.
 *                            Cheap enough to call on every page load.
 *
 *   template(resource)     — returns the CSV template text for a resource
 *                            (headers + one example row). Client offers
 *                            it as a "Download template" button.
 *
 *   dryRun(payload)        — parses + validates the uploaded CSV WITHOUT
 *                            touching any target service. Returns per-row
 *                            status + errors summary so the caller can
 *                            fix the file before running for real. Writes
 *                            a DryRun history row.
 *
 *   run(payload)           — parses + validates + APPLIES each row via
 *                            the target service. Writes a Running history
 *                            row first, then updates it to Completed /
 *                            CompletedWithErrors / Failed. Errors CSV is
 *                            uploaded to Drive when any row fails.
 *
 *   listJobs(payload)      — history strip. Admins see everyone's jobs;
 *                            others see only their own.
 *
 *   getJob(id)             — single job by id.
 *
 *   downloadErrors(id)     — returns the errors CSV text inline so the
 *                            browser can trigger a native download.
 *
 * Every mutation calls `AuditService.log` on module `import`.
 *
 * ------------------------------------------------------------------------
 * Payload shape (dryRun / run):
 *
 *   {
 *     resource: 'employee' | ...,        // required
 *     filename: 'employees.csv',         // optional; recorded in history
 *     csvText: '...raw CSV text...',     // required OR
 *     csvBase64: '...base64...',         // required (client base64-encodes)
 *     params: { ... }                    // optional resource-specific context
 *                                        //   (e.g. reserved for future
 *                                        //   per-batch overrides)
 *   }
 * ------------------------------------------------------------------------
 */

const ImportService = (function () {

  function metadata(payload, ctx) {
    _assertAuth(ctx);
    const keys = ImportRegistry.keys();
    const out = [];
    keys.forEach(function (k) {
      const rc = ImportRegistry.get(k);
      if (!rc) return;
      const can = _canImport(rc, ctx);
      out.push({
        key: rc.key,
        label: rc.label,
        aggregateMode: rc.aggregateMode,
        groupBy: rc.groupBy || null,
        notes: rc.notes || [],
        canImport: can,
        columns: ImportRegistry.metadata(k).columns,
      });
    });
    return Response.ok({
      resources: out,
      limits: {
        maxRowsPerFile: Config.IMPORT.MAX_ROWS_PER_FILE,
        maxFileSizeBytes: Config.IMPORT.MAX_FILE_SIZE_BYTES,
        maxErrorsToReport: Config.IMPORT.MAX_ERRORS_TO_REPORT,
      },
    });
  }

  function template(payload, ctx) {
    const resource = payload && payload.resource;
    const rc = _requireResource(resource, ctx);
    const columns = rc.columns;
    const headers = columns.map(function (c) { return c.key; });
    const example = columns.map(function (c) { return c.example == null ? '' : String(c.example); });
    const csv = CsvParser.stringify(headers, [example]);
    return Response.ok({
      resource: resource,
      filename: resource + '-template.csv',
      csv: csv,
      headers: headers,
      notes: rc.notes || [],
    });
  }

  function dryRun(payload, ctx) {
    const resource = payload && payload.resource;
    const rc = _requireResource(resource, ctx);
    const startedAt = new Date();
    const text = _extractCsvText(payload);
    const parsed = _parseOrThrow(text, resource, ctx);

    const headerCheck = ImportValidator.validateCsvHeaders(resource, parsed.headers);
    if (!headerCheck.ok) {
      const job = _persistJob({
        resource: resource,
        filename: (payload && payload.filename) || '',
        params: payload && payload.params,
        totalRows: parsed.rowCount,
        okRows: 0,
        errorRows: 0,
        skippedRows: 0,
        status: IMPORT_STATUS.DRY_RUN,
        errorMessage: 'Header check failed: ' + headerCheck.errors.map(function (e) { return e.message; }).join(' '),
        startedAt: startedAt,
        completedAt: new Date(),
      }, ctx);
      return Response.ok({
        dryRun: true,
        job: job,
        totalRows: parsed.rowCount,
        okRows: 0,
        errorRows: 0,
        headerErrors: headerCheck.errors,
        errors: [],
        sample: [],
      });
    }

    const outcome = _validateBatch(rc, parsed.rows, ctx);
    const job = _persistJob({
      resource: resource,
      filename: (payload && payload.filename) || '',
      params: payload && payload.params,
      totalRows: parsed.rowCount,
      okRows: outcome.okRows.length,
      errorRows: outcome.errorRows.length,
      skippedRows: 0,
      status: IMPORT_STATUS.DRY_RUN,
      startedAt: startedAt,
      completedAt: new Date(),
    }, ctx);

    return Response.ok({
      dryRun: true,
      job: job,
      totalRows: parsed.rowCount,
      okRows: outcome.okRows.length,
      errorRows: outcome.errorRows.length,
      sample: _sample(outcome, 20),
      errors: outcome.errorRows.slice(0, Config.IMPORT.MAX_ERRORS_TO_REPORT).map(_shapeErrorForClient),
    });
  }

  function run(payload, ctx) {
    const resource = payload && payload.resource;
    const rc = _requireResource(resource, ctx);
    const startedAt = new Date();
    const text = _extractCsvText(payload);
    const parsed = _parseOrThrow(text, resource, ctx);

    const headerCheck = ImportValidator.validateCsvHeaders(resource, parsed.headers);
    if (!headerCheck.ok) {
      const failedJob = _persistJob({
        resource: resource,
        filename: (payload && payload.filename) || '',
        params: payload && payload.params,
        totalRows: parsed.rowCount,
        okRows: 0,
        errorRows: 0,
        skippedRows: 0,
        status: IMPORT_STATUS.FAILED,
        errorMessage: 'Header check failed: ' + headerCheck.errors.map(function (e) { return e.message; }).join(' '),
        startedAt: startedAt,
        completedAt: new Date(),
      }, ctx);
      AuditService.log({
        action: AUDIT_ACTION.CREATE,
        module: AUDIT_MODULE.IMPORT,
        entityId: failedJob.id,
        newValue: { status: IMPORT_STATUS.FAILED, reason: 'header_check' },
      }, ctx);
      return Response.ok({
        dryRun: false,
        job: failedJob,
        totalRows: parsed.rowCount,
        okRows: 0,
        errorRows: 0,
        headerErrors: headerCheck.errors,
        errors: [],
      });
    }

    const validation = _validateBatch(rc, parsed.rows, ctx);
    if (parsed.rowCount > Config.IMPORT.MAX_ROWS_PER_FILE) {
      throw ValidationError('Too many rows: ' + parsed.rowCount + '. Maximum is ' + Config.IMPORT.MAX_ROWS_PER_FILE + '.');
    }

    // Persist a Running row so the history strip reflects in-flight jobs.
    const runningJob = _persistJob({
      resource: resource,
      filename: (payload && payload.filename) || '',
      params: payload && payload.params,
      totalRows: parsed.rowCount,
      status: IMPORT_STATUS.RUNNING,
      startedAt: startedAt,
    }, ctx);
    AuditService.log({
      action: AUDIT_ACTION.CREATE,
      module: AUDIT_MODULE.IMPORT,
      entityId: runningJob.id,
      newValue: { resource: resource, totalRows: parsed.rowCount, status: IMPORT_STATUS.RUNNING },
    }, ctx);

    // -----------------------------------------------------------------
    // Apply. `applyResult` is { okCount, applied[], errors[] }.
    //   - errors[] is UNION of validation-time errors and per-row apply
    //     failures so downstream reporting is uniform.
    //   - okCount excludes rows that failed at either stage.
    // -----------------------------------------------------------------
    const applyResult = _applyBatch(rc, validation, ctx);
    const completedAt = new Date();
    const elapsedMs = completedAt.getTime() - startedAt.getTime();

    // Write the errors CSV if any row failed at either stage.
    let errorFile = null;
    const allErrors = applyResult.errors;
    if (allErrors.length) {
      try {
        errorFile = _writeErrorFile(resource, runningJob.id, allErrors, parsed.headers);
      } catch (e) {
        Log && Log.warn && Log.warn('import.error_file_failed', { error: String(e) });
      }
    }

    const finalStatus = allErrors.length
      ? (applyResult.okCount > 0 ? IMPORT_STATUS.COMPLETED_WITH_ERRORS : IMPORT_STATUS.FAILED)
      : IMPORT_STATUS.COMPLETED;

    ImportJobRepository.update(runningJob.id, {
      okRows: applyResult.okCount,
      errorRows: allErrors.length,
      skippedRows: 0,
      status: finalStatus,
      completedAt: completedAt.toISOString(),
      elapsedMs: elapsedMs,
      errorFileId: errorFile ? errorFile.fileId : '',
      errorFileUrl: errorFile ? errorFile.url : '',
      errorMessage: applyResult.fatalError || '',
    }, ctx);

    AuditService.log({
      action: AUDIT_ACTION.UPDATE,
      module: AUDIT_MODULE.IMPORT,
      entityId: runningJob.id,
      newValue: {
        status: finalStatus,
        okRows: applyResult.okCount,
        errorRows: allErrors.length,
        elapsedMs: elapsedMs,
      },
    }, ctx);

    const finalJob = ImportJobRepository.findById(runningJob.id);

    return Response.ok({
      dryRun: false,
      job: finalJob,
      totalRows: parsed.rowCount,
      okRows: applyResult.okCount,
      errorRows: allErrors.length,
      errors: allErrors.slice(0, Config.IMPORT.MAX_ERRORS_TO_REPORT).map(_shapeErrorForClient),
      errorFile: errorFile,
    });
  }

  function listJobs(payload, ctx) {
    PermissionService.require(ctx, 'import', 'history.read', 'own');
    const limit = payload && payload.limit ? Math.min(200, Math.max(1, payload.limit)) : 50;
    const includeAll = PermissionService.can(ctx, 'import', 'history.read', 'all');
    let rows = includeAll
      ? ImportJobRepository.findAllVisible()
      : ImportJobRepository.findByUser(ctx.userId);
    if (payload && payload.resource) {
      rows = rows.filter(function (r) { return r.resource === payload.resource; });
    }
    rows.sort(function (a, b) {
      return String(b.startedAt || b.createdAt).localeCompare(String(a.startedAt || a.createdAt));
    });
    return Response.ok({ jobs: rows.slice(0, limit) });
  }

  function getJob(payload, ctx) {
    PermissionService.require(ctx, 'import', 'history.read', 'own');
    const id = payload && payload.id;
    if (!id) throw ValidationError('Job id is required.');
    const rec = ImportJobRepository.findById(id);
    if (!rec) throw NotFoundError('Import job', id);
    _assertCanReadJob(rec, ctx);
    return Response.ok(rec);
  }

  function downloadErrors(payload, ctx) {
    PermissionService.require(ctx, 'import', 'history.read', 'own');
    const id = payload && payload.id;
    if (!id) throw ValidationError('Job id is required.');
    const rec = ImportJobRepository.findById(id);
    if (!rec) throw NotFoundError('Import job', id);
    _assertCanReadJob(rec, ctx);
    if (!rec.errorFileId) return Response.ok({ csv: '', filename: '' });
    const file = DriveHelper.getFile(rec.errorFileId);
    if (!file) return Response.ok({ csv: '', filename: '' });
    return Response.ok({
      csv: file.getBlob().getDataAsString(),
      filename: file.getName(),
    });
  }

  // -------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------

  function _assertAuth(ctx) {
    if (!ctx || !ctx.userId) throw AuthError('Sign-in required.');
  }

  function _requireResource(resource, ctx) {
    _assertAuth(ctx);
    const rc = ImportRegistry.get(resource);
    if (!rc) throw ValidationError('Unknown resource: ' + resource);
    if (!_canImport(rc, ctx)) {
      throw PermissionError('import', rc.permission.action);
    }
    return rc;
  }

  function _canImport(rc, ctx) {
    return PermissionService.can(ctx, rc.permission.resource, rc.permission.action, 'all')
        || PermissionService.can(ctx, rc.permission.resource, rc.permission.action, 'own');
  }

  function _assertCanReadJob(rec, ctx) {
    if (rec.userId === ctx.userId) return;
    if (PermissionService.can(ctx, 'import', 'history.read', 'all')) return;
    throw PermissionError('import', 'history.read');
  }

  function _extractCsvText(payload) {
    if (!payload) throw ValidationError('Payload is required.');
    if (payload.csvText) {
      const size = Utilities.newBlob(payload.csvText).getBytes().length;
      if (size > Config.IMPORT.MAX_FILE_SIZE_BYTES) {
        throw ValidationError('File exceeds ' + Config.IMPORT.MAX_FILE_SIZE_BYTES + ' bytes.');
      }
      return String(payload.csvText);
    }
    if (payload.csvBase64) {
      const bytes = Utilities.base64Decode(payload.csvBase64);
      if (bytes.length > Config.IMPORT.MAX_FILE_SIZE_BYTES) {
        throw ValidationError('File exceeds ' + Config.IMPORT.MAX_FILE_SIZE_BYTES + ' bytes.');
      }
      return Utilities.newBlob(bytes).getDataAsString('UTF-8');
    }
    throw ValidationError('Provide csvText or csvBase64 in the payload.');
  }

  function _parseOrThrow(text, resource, _ctx) {
    let parsed;
    try {
      parsed = CsvParser.parse(text);
    } catch (e) {
      throw ValidationError('Failed to parse CSV: ' + String(e && e.message ? e.message : e));
    }
    if (parsed.duplicateHeaders && parsed.duplicateHeaders.length) {
      throw ValidationError('CSV has duplicate headers: ' + parsed.duplicateHeaders.join(', ') + '.');
    }
    if (parsed.rowCount === 0) {
      throw ValidationError('CSV has no data rows.');
    }
    if (parsed.rowCount > Config.IMPORT.MAX_ROWS_PER_FILE * 2) {
      throw ValidationError('Too many rows: ' + parsed.rowCount + '. Split the file into batches of at most ' + Config.IMPORT.MAX_ROWS_PER_FILE + '.');
    }
    void resource;
    return parsed;
  }

  function _validateBatch(rc, rows, _ctx) {
    const okRows = [];
    const errorRows = [];
    rows.forEach(function (raw) {
      const result = ImportValidator.validateRow(rc.key, raw);
      if (result.ok) {
        okRows.push({ rowNumber: raw.__rowNumber, coerced: result.row, source: raw });
      } else {
        errorRows.push({
          rowNumber: raw.__rowNumber,
          source: raw,
          coerced: result.row,
          errors: result.errors,
          stage: 'validation',
        });
      }
    });
    return { okRows: okRows, errorRows: errorRows };
  }

  function _applyBatch(rc, validation, ctx) {
    const errors = validation.errorRows.slice();
    let okCount = 0;
    let fatalError = '';

    try {
      if (rc.aggregateMode === 'per-row') {
        validation.okRows.forEach(function (entry) {
          try {
            const payload = rc.build(entry.coerced, ctx);
            rc.apply(payload, ctx);
            okCount++;
          } catch (e) {
            errors.push({
              rowNumber: entry.rowNumber,
              source: entry.source,
              coerced: entry.coerced,
              errors: [{ column: '', message: String(e && e.message ? e.message : e) }],
              stage: 'apply',
            });
          }
        });
      } else if (rc.aggregateMode === 'per-group') {
        const groups = _groupBy(validation.okRows, rc.groupBy || []);
        Object.keys(groups).forEach(function (key) {
          const groupRows = groups[key].map(function (r) { return r.coerced; });
          const firstRowNumber = groups[key][0].rowNumber;
          try {
            const payload = rc.build(groupRows, ctx);
            rc.apply(payload, ctx);
            okCount += groupRows.length;
          } catch (e) {
            groups[key].forEach(function (entry) {
              errors.push({
                rowNumber: entry.rowNumber,
                source: entry.source,
                coerced: entry.coerced,
                errors: [{ column: '', message: 'Group "' + key + '" failed at row ' + firstRowNumber + ': ' + String(e && e.message ? e.message : e) }],
                stage: 'apply',
              });
            });
          }
        });
      } else {
        fatalError = 'Unknown aggregateMode: ' + rc.aggregateMode;
      }
    } catch (e) {
      fatalError = String(e && e.message ? e.message : e);
    }

    return { okCount: okCount, errors: errors, fatalError: fatalError };
  }

  function _groupBy(entries, keys) {
    const out = {};
    entries.forEach(function (entry) {
      const parts = keys.map(function (k) {
        const v = entry.coerced && entry.coerced[k];
        return v == null ? '' : String(v);
      });
      const compound = parts.join('|');
      if (!out[compound]) out[compound] = [];
      out[compound].push(entry);
    });
    return out;
  }

  function _writeErrorFile(resource, jobId, errorRows, headers) {
    const folder = DriveHelper.ensureImportsMonthFolder(new Date());
    const csvHeaders = (headers || []).concat(['__rowNumber', '__stage', '__errors']);
    const rows = errorRows.map(function (er) {
      const src = er.source || {};
      const out = {};
      (headers || []).forEach(function (h) { out[h] = src[h] == null ? '' : src[h]; });
      out.__rowNumber = er.rowNumber;
      out.__stage = er.stage;
      out.__errors = (er.errors || []).map(function (e) { return (e.column ? '[' + e.column + '] ' : '') + e.message; }).join(' | ');
      return out;
    });
    const csv = CsvParser.stringify(csvHeaders, rows);
    return DriveHelper.saveTextFile(folder, resource + '-errors-' + jobId + '.csv', csv, 'text/csv');
  }

  function _persistJob(data, ctx) {
    return LockHelper.withLock(function () {
      const doc = {
        userId: ctx.userId,
        resource: data.resource,
        filename: data.filename || '',
        params: data.params ? JSON.stringify(data.params) : '',
        totalRows: data.totalRows || 0,
        okRows: data.okRows || 0,
        errorRows: data.errorRows || 0,
        skippedRows: data.skippedRows || 0,
        status: data.status,
        errorFileId: data.errorFileId || '',
        errorFileUrl: data.errorFileUrl || '',
        errorMessage: data.errorMessage || '',
        startedAt: (data.startedAt || new Date()).toISOString ? (data.startedAt || new Date()).toISOString() : String(data.startedAt),
        completedAt: data.completedAt
          ? (data.completedAt.toISOString ? data.completedAt.toISOString() : String(data.completedAt))
          : '',
        elapsedMs: data.elapsedMs || 0,
      };
      return ImportJobRepository.insert(doc, ctx);
    });
  }

  function _sample(outcome, n) {
    const merged = [];
    outcome.okRows.slice(0, n).forEach(function (r) {
      merged.push({ rowNumber: r.rowNumber, status: IMPORT_ROW_STATUS.OK, source: r.source });
    });
    outcome.errorRows.slice(0, Math.max(0, n - merged.length)).forEach(function (r) {
      merged.push({
        rowNumber: r.rowNumber,
        status: IMPORT_ROW_STATUS.ERROR,
        source: r.source,
        errors: r.errors,
      });
    });
    return merged.sort(function (a, b) { return Number(a.rowNumber) - Number(b.rowNumber); });
  }

  function _shapeErrorForClient(er) {
    return {
      rowNumber: er.rowNumber,
      stage: er.stage,
      errors: er.errors,
    };
  }

  return {
    metadata: metadata,
    template: template,
    dryRun: dryRun,
    run: run,
    listJobs: listJobs,
    getJob: getJob,
    downloadErrors: downloadErrors,
  };
})();
