import express from 'express';
import {bodyFields,found,handler,httpError,installed,precondition,sendRecord,viewerFor} from '#api/utils/participantHttp.mjs';
import {WEEKDAYS} from '../../portable/occurrences.mjs';

/**
 * The installed household is injected by composition, never supplied by the client.
 * `dataRoot` is 'shadow' only when the server was started on a marked DAYLIGHT_DATA_PATH
 * tree (decided at boot); anything else reads as the household's own data.
 */
export function createAdminAgendasRouter({householdId,planning,program,programMigration,logger,dataRoot='household'}={}) {
  const router=express.Router();
  router.use((_req,res,next)=>{res.set("Cache-Control","no-store");next();});
  // Before every /:seriesId route, so "_environment" is never read as a series id.
  // Read-only: the live tests refuse to write unless this answers 'shadow'.
  const environment={dataRoot:dataRoot==='shadow'?'shadow':'household'};
  router.get('/_environment',handler(logger,async(req,res)=>{viewerFor(req,householdId,true);res.json(environment);}));
  installProgramRoutes({router,householdId,program,programMigration,logger});
  const route=fn=>handler(logger,async(req,res)=>{
    const viewer=viewerFor(req,householdId,true);
    await fn(req,res,installed(planning),viewer);
  });
  const scope=(req)=>({householdId,seriesId:req.params.seriesId});
  const planScope=async(req,service)=>{
    const args={...scope(req),planId:req.params.planId};
    found(await service.readPlan(args));
    return args;
  };
  const validate=(result)=>{if (!result.valid) throw httpError('invalid_agenda','Invalid document',result.errors);};
  const retired=retiredForProgram({householdId,planning,logger});
  router.get('/',route(async(_req,res,service)=>res.json({series:await service.listSeries({householdId})})));
  router.post('/',route(async(req,res,service)=>{
    const {series}=bodyFields(req.body,['series']);
    if (series?.household_id!==householdId) throw httpError('invalid_request','Invalid household',[{field:'series.household_id',message:'Must match installed household'}]);
    validate(service.validateSeriesDocument(series));
    const result=await service.saveSeries({householdId,seriesId:series.series_id,expectedEtag:null,series});
    logger?.info?.('agenda.series.created',{seriesId:series.series_id});
    sendRecord(res,result,201);
  }));
  router.get('/:seriesId',route(async(req,res,service)=>sendRecord(res,found(await service.readSeries(scope(req))))));
  router.put('/:seriesId',retired,route(async(req,res,service)=>{
    const expectedEtag=precondition(req); const {series}=bodyFields(req.body,['series']);
    if (series?.household_id!==householdId || series?.series_id!==req.params.seriesId) throw httpError('invalid_request','Invalid identity',[{field:'series',message:'Identity must match request scope'}]);
    validate(service.validateSeriesDocument(series));
    const result=await service.saveSeries({...scope(req),expectedEtag,series});
    logger?.info?.('agenda.series.saved',{seriesId:req.params.seriesId}); sendRecord(res,result);
  }));
  router.post('/:seriesId/archive',route(async(req,res,service)=>{bodyFields(req.body ?? {},[]);const expectedEtag=precondition(req);sendRecord(res,await service.archiveSeries({...scope(req),expectedEtag}));}));
  /** Purge an archived series, named by its exact title: its folder moves to `agendas/_purged/`. */
  router.delete('/:seriesId',programHandler(logger,async(req,res)=>{
    viewerFor(req,householdId,true);
    const {confirmTitle}=bodyFields(req.body,['confirmTitle']);
    if (typeof confirmTitle!=='string' || !confirmTitle) throw httpError('invalid_request','Confirmation required',[{field:'confirmTitle',message:'The series title, exactly'}]);
    res.json(await installed(planning).purgeSeries({...scope(req),confirmTitle}));
  }));
  router.post('/:seriesId/artwork/resolve',route(async(req,res,service)=>{
    const {itemUids}=bodyFields(req.body,['itemUids']);
    if (!Array.isArray(itemUids) || itemUids.length > 1000 || itemUids.some(id=>typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(id))) {
      throw httpError('invalid_request','Invalid item identities',[{field:'itemUids',message:'Valid item IDs required'}]);
    }
    found(await service.readSeries(scope(req)));
    const source={list:{sections:[{items:itemUids.map(uid=>({uid}))}]}};
    res.json({images:await service.resolveArtwork({source,householdId})});
  }));
  router.get('/:seriesId/defaults/artwork',route(async(req,res,service)=>res.json(await service.defaultsArtwork(scope(req)))));
  router.get('/:seriesId/planning-context',route(async(req,res,service)=>res.json(await service.planningContext(scope(req)))));
  router.get('/:seriesId/plans',route(async(req,res,service)=>{found(await service.readSeries(scope(req)));res.json({plans:await service.listPlans(scope(req))});}));
  router.post('/:seriesId/plans',retired,route(async(req,res,service)=>{
    const body=bodyFields(req.body,['weekOf','requestId','sourcePlanId','sourceRevision']);
    const errors=[];
    if (typeof body.weekOf!=='string' || !body.weekOf) errors.push({field:'weekOf',message:'Week required'});
    if (typeof body.requestId!=='string' || !body.requestId.trim()) errors.push({field:'requestId',message:'Request ID required'});
    if (body.sourcePlanId != null && (typeof body.sourcePlanId!=='string' || !body.sourcePlanId.trim())) errors.push({field:'sourcePlanId',message:'Source plan ID required'});
    if (!Number.isSafeInteger(body.sourceRevision) || body.sourceRevision<0) errors.push({field:'sourceRevision',message:'Source revision required'});
    if (errors.length) throw httpError('invalid_request','Invalid create request',errors);
    const result=await service.createPlan({...scope(req),...body});logger?.info?.('agenda.plan.created',{seriesId:req.params.seriesId,planId:result.document.plan_id});sendRecord(res,result,201);
  }));
  router.get('/:seriesId/plans/:planId',route(async(req,res,service)=>sendRecord(res,found(await service.readPlan({...scope(req),planId:req.params.planId})))));
  router.put('/:seriesId/plans/:planId',retired,route(async(req,res,service,viewer)=>{
    const expectedEtag=precondition(req); const {plan}=bodyFields(req.body,['plan']); const args=await planScope(req,service);
    if (plan?.household_id!==householdId || plan?.series_id!==args.seriesId || plan?.plan_id!==args.planId) throw httpError('invalid_request','Invalid identity',[{field:'plan',message:'Identity must match request scope'}]);
    validate(service.validatePlanDocument(plan));const result=await service.savePlan({...args,expectedEtag,plan,viewer}); logger?.info?.('agenda.plan.saved',{planId:args.planId});sendRecord(res,result);
  }));
  router.post('/:seriesId/plans/:planId/validate',route(async(req,res,service,viewer)=>{
    const {plan}=bodyFields(req.body,['plan']);const args=await planScope(req,service);
    if (plan?.household_id!==householdId || plan?.series_id!==args.seriesId || plan?.plan_id!==args.planId) throw httpError('invalid_request','Invalid identity',[{field:'plan',message:'Identity must match request scope'}]);
    const result=await service.validateDraft({plan,viewer});res.status(result.valid?200:422).json(result);
  }));
  const transitions={publish:'publishPlan',withdraw:'withdrawPlan',cancel:'cancelPlan',archive:'archivePlan'};
  for (const [path,method] of Object.entries(transitions)) {
    router.post(`/:seriesId/plans/:planId/${path}`,retired,route(async(req,res,service,viewer)=>{
      bodyFields(req.body ?? {},[]);
      const expectedEtag=precondition(req);
      const args=await planScope(req,service);
      const result=await service[method]({...args,expectedEtag,viewer});
      logger?.info?.('agenda.plan.transition',{planId:args.planId,state:path});
      sendRecord(res,result);
    }));
  }
  return router;
}

/**
 * Weekly-plan writes answer 410 for a series planned as one program: its
 * lists are written from the program, never edited or published one by one.
 * Reads still work. Anything this check cannot decide is left to the route.
 */
function retiredForProgram({householdId, planning, logger}) {
  return async (req, res, next) => {
    let schema = null;
    try {
      viewerFor(req, householdId, true);
      const series = await installed(planning).readSeries({householdId, seriesId: req.params.seriesId});
      schema = series?.document.schema ?? null;
    } catch {
      schema = null;
    }
    if (schema !== 'agenda-series/v2') {
      next();
      return;
    }
    logger?.info?.('agenda.http.retired', {seriesId: req.params.seriesId, method: req.method, path: req.path});
    res.status(410).json({code: 'retired', message: 'This series is planned in the table.'});
  };
}

/* ---------- program series: one program, a column per meeting date ---------- */

const DATE = /^\d{4}-\d\d-\d\d$/;
const OP_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const MAX_COLUMNS = 60;
const MAX_COMMANDS = 200;
const PROGRAM_STATUS = {
  series_not_migrated: 409,
  not_sequenceable: 422,
  held_occurrence: 422,
  unknown_row: 422,
  undo_conflict: 409,
  already_migrated: 409,
  blocked: 409,
  review_mismatch: 409,
  too_close: 409,
  backup_exists: 409,
  backup_not_found: 404,
  backup_corrupt: 500,
  verify_failed: 500,
  restore_failed: 500,
  not_archived: 409,
  title_mismatch: 422,
  alias_registered: 409,
  meeting_tonight: 409,
  meeting_not_held: 409,
  meeting_day_too_far: 409,
  same_meeting_day: 422,
  series_archived: 409,
  date_conflict: 409,
};

/** Program errors whose status the shared participant handler does not know. */
function programHandler(logger, operation) {
  return handler(logger, async (req, res) => {
    try {
      await operation(req, res);
    } catch (error) {
      const status = PROGRAM_STATUS[error.code];
      if (!status) {
        throw error;
      }
      logger?.warn?.('agenda.http.refused', { code: error.code, status });
      const body = { code: error.code, message: error.message };
      if (error.code === 'undo_conflict') {
        Object.assign(body, { row: error.row, date: error.date, undoes: error.undoes });
      }
      if (error.code === 'blocked') {
        body.blockers = error.blockers;
      }
      if (error.code === 'alias_registered') {
        body.aliases = error.aliases;
      }
      res.status(status).json(body);
    }
  });
}

function queryDate(value, field) {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string' || !DATE.test(value)) {
    throw httpError('invalid_request', 'Invalid date', [{ field, message: 'YYYY-MM-DD required' }]);
  }
  return value;
}

function queryCount(value) {
  if (value === undefined) {
    return undefined;
  }
  const count = Number(value);
  if (!Number.isInteger(count) || count < 1 || count > MAX_COLUMNS) {
    throw httpError('invalid_request', 'Invalid count', [{ field: 'count', message: `1 to ${MAX_COLUMNS}` }]);
  }
  return count;
}

function commandList(body) {
  const { commands } = bodyFields(body, ['commands']);
  const valid = Array.isArray(commands)
    && commands.length > 0
    && commands.length <= MAX_COMMANDS
    && commands.every((command) => command && typeof command === 'object' && !Array.isArray(command));
  if (!valid) {
    throw httpError('invalid_request', 'Invalid commands', [{ field: 'commands', message: 'A list of commands' }]);
  }
  return commands;
}

function installProgramRoutes({ router, householdId, program, programMigration, logger }) {
  const route = (fn) => programHandler(logger, async (req, res) => {
    const viewer = viewerFor(req, householdId, true);
    const scope = { householdId, seriesId: req.params.seriesId };
    await fn({ req, res, service: installed(program), viewer, scope });
  });

  /*
   * GET, but it writes: under the series write lane it holds the lists of
   * meetings that have passed, writes meetings that passed unopened, and sets
   * aside skipped or broken lists. It waits on the lane like a command does,
   * so screens must not poll it aggressively; load it when the planner opens.
   */
  router.get('/:seriesId/table', route(async ({ req, res, service, scope }) => {
    const from = queryDate(req.query.from, 'from');
    const count = queryCount(req.query.count);
    res.json(await service.table({ ...scope, from, count }));
  }));

  router.post('/:seriesId/commands', route(async ({ req, res, service, viewer, scope }) => {
    const commands = commandList(req.body);
    const device = req.get('X-Daylight-Client') || null;
    const result = await service.applyCommands({ ...scope, commands, actor: viewer.participant_id, device });
    res.json(result);
  }));

  router.post('/:seriesId/commands/:opId/undo', route(async ({ req, res, service, viewer, scope }) => {
    if (!OP_ID.test(req.params.opId)) {
      throw httpError('invalid_request', 'Invalid op id', [{ field: 'opId', message: 'Invalid value' }]);
    }
    // The undo is an op of its own, named by the client, so undo, redo and undo again each apply.
    const { op_id: undoOpId } = bodyFields(req.body, ['op_id']);
    if (typeof undoOpId !== 'string' || !OP_ID.test(undoOpId)) {
      const details = [{ field: 'op_id', message: 'Invalid value' }];
      throw httpError('invalid_request', 'The undo needs its own op id', details);
    }
    const device = req.get('X-Daylight-Client') || null;
    const actor = viewer.participant_id;
    const result = await service.undo({ ...scope, opId: req.params.opId, undoOpId, actor, device });
    res.json(result);
  }));

  /**
   * Move the series to another meeting day, with every date from the current
   * meeting on. `If-Match` is the series ETag; the answer carries the new one.
   */
  router.put('/:seriesId/calendar', route(async ({ req, res, service, viewer, scope }) => {
    const expectedEtag = precondition(req);
    const { meeting_day: meetingDay } = bodyFields(req.body, ['meeting_day']);
    if (!WEEKDAYS.includes(meetingDay)) {
      const details = [{ field: 'meeting_day', message: 'A day of the week' }];
      throw httpError('invalid_request', 'Invalid meeting day', details);
    }
    const result = await service.changeMeetingDay({ ...scope, meetingDay, expectedEtag, actor: viewer.participant_id });
    res.set('ETag', result.series.etag);
    res.json({
      series: result.series.document,
      revision: result.revision,
      shift: result.shift,
      dates: result.dates,
    });
  }));

  router.get('/:seriesId/journal', route(async ({ req, res, service, scope }) => {
    const date = queryDate(req.query.date, 'date');
    res.json({ entries: await service.readJournal({ ...scope, date, limit: 100 }) });
  }));

  router.post('/:seriesId/rules/check', route(async ({ req, res, service, scope }) => {
    const { within } = bodyFields(req.body, ['within']);
    if (typeof within !== 'string' || !within.trim()) {
      throw httpError('invalid_request', 'Invalid source', [{ field: 'within', message: 'Content id required' }]);
    }
    res.json(await service.checkSequence({ ...scope, within }));
  }));

  /** What moving a weekly-plan series to one program would do. Writes nothing. */
  router.post('/:seriesId/program-migration/dry-run', programHandler(logger, async (req, res) => {
    viewerFor(req, householdId, true);
    const { meetingDay } = bodyFields(req.body, ['meetingDay']);
    const migration = installed(programMigration);
    const result = await migration.plan({ householdId, seriesId: req.params.seriesId, meetingDay });
    logger?.info?.('agenda.program_migration.dry_run', {
      seriesId: req.params.seriesId,
      blockers: result.report.blockers.length,
    });
    res.json(result);
  }));

  /** Make the move the operator reviewed: `reviewDigest` is the sha256 of the saved dry run. */
  router.post('/:seriesId/program-migration/apply', programHandler(logger, async (req, res) => {
    viewerFor(req, householdId, true);
    const { meetingDay, reviewDigest } = bodyFields(req.body, ['meetingDay', 'reviewDigest']);
    if (typeof reviewDigest !== 'string' || !/^[a-f0-9]{64}$/.test(reviewDigest)) {
      const details = [{ field: 'reviewDigest', message: 'sha256 of the reviewed dry run' }];
      throw httpError('invalid_request', 'The reviewed dry run is required', details);
    }
    const migration = installed(programMigration);
    const result = await migration.apply({ householdId, seriesId: req.params.seriesId, meetingDay, reviewDigest });
    res.json(result);
  }));

  /** Put the series back as a named backup recorded it. */
  router.post('/:seriesId/program-migration/rollback', programHandler(logger, async (req, res) => {
    viewerFor(req, householdId, true);
    const { backup, force = false } = bodyFields(req.body, ['backup', 'force']);
    if (typeof backup !== 'string' || !backup) {
      throw httpError('invalid_request', 'Backup required', [{ field: 'backup', message: 'A backup name' }]);
    }
    if (typeof force !== 'boolean') {
      throw httpError('invalid_request', 'Invalid force', [{ field: 'force', message: 'true or false' }]);
    }
    const migration = installed(programMigration);
    res.json(await migration.rollback({ householdId, seriesId: req.params.seriesId, backup, force }));
  }));
}
