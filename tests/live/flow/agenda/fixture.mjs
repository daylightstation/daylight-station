import {createHash,randomUUID} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {assertShadowDataRoot} from '../../../_lib/agendaShadowDataRoot.mjs';
import {addDays,localDate,WEEKDAYS} from '../../../../__app_modules/household/agenda/portable/occurrences.mjs';
import {formatMeetingLabel} from '../../../../__app_modules/household/agenda/portable/labels.mjs';
import {createFixtureCleanup} from './cleanup.mjs';

export const AGENDAS='/api/v1/admin/content/agendas';
export {formatMeetingLabel};

/** Days from today to the meeting the fixture's series is moved onto: migration refuses one within a day. */
const MEETING_IN_DAYS=3;

async function ok(response,what) {
 if (response.ok()) return response;
 throw Error(`${what}: ${response.url()} answered ${response.status()}: ${await response.text()}`);
}

/** The digest the migration's apply takes: sha256 of the dry run as the CLI saves it. */
function reviewDigestOf(result) {
 return createHash('sha256').update(`${JSON.stringify(result,null,2)}\n`).digest('hex');
}

/**
 * Owns one program series (and the guests and caller menu a test asks for) on
 * a SHADOW data tree. Before anything else it asks the server which data it
 * reads and throws unless the answer is 'shadow', so nothing is ever created
 * in the household's own tree. Launch journals remain history.
 *
 * `request` is a Playwright APIRequestContext; `fetch` is only for the guard.
 */
export async function createAgendaFixture({page,request,createCleanupContext,fetch=globalThis.fetch},testInfo) {
 const baseURL=process.env.BASE_URL,token=process.env.AGENDA_TEST_TOKEN,household=process.env.AGENDA_TEST_HOUSEHOLD;
 await assertShadowDataRoot({baseURL,token,fetch});
 if (!household) throw Error('AGENDA_TEST_HOUSEHOLD is required for the Agenda live tests');
 const timezone=process.env.AGENDA_TEST_TIMEZONE || 'UTC';
 const id=`live-${randomUUID()}`,title=`Live ${id.slice(5,13)}`,headers={Authorization:`Bearer ${token}`};
 const seriesPath=`${AGENDAS}/${id}`;
 const manifest={seriesId:id,seriesCreateAttempted:false,seriesCreated:false,guestIds:[],sessionIds:[],callerMenu:null,cleanupFailures:[]};
 const saveManifest=()=>writeFile(testInfo.outputPath('agenda-fixture-private.json'),JSON.stringify(manifest,null,2));
 const cleanup=createFixtureCleanup({manifest,headers,seriesPath,saveManifest,createContext:createCleanupContext});

 const opId=()=>`live-${randomUUID()}`;
 /** Apply program commands as one batch; any refusal fails the test. */
 async function commands(list,{device='live-test'}={}) {
  const batch=list.map(command=>({op_id:opId(),...command}));
  const response=await ok(await request.post(`${seriesPath}/commands`,{headers:{...headers,'X-Daylight-Client':device},data:{commands:batch}}),'commands');
  const result=await response.json();
  if (result.rejected?.length) throw Error(`Commands refused: ${JSON.stringify(result.rejected)}`);
  return result;
 }
 async function table(query={}) {
  const search=new URLSearchParams(query).toString();
  const response=await ok(await request.get(`${seriesPath}/table${search ? `?${search}` : ''}`,{headers}),'table');
  return response.json();
 }
 /** A screen's menu for `agenda:<id>/<address>`, as a launch-aware screen asks for it. */
 async function readMenu(address='current',{version='1'}={}) {
  const versionHeader=version ? {'X-Daylight-Participant-Launch-Version':version} : {};
  const response=await ok(await request.get(`/api/v1/list/agenda/${id}/${address}`,{headers:{...headers,...versionHeader}}),'menu');
  return {response,menu:await response.json()};
 }

 /**
  * Create the series on weekly plans, move it onto one program through the
  * migration routes (dry run, then apply with its digest), then add `rows`
  * from the current meeting on. `participants` are agenda-series/v1
  * participants: {id, person:{kind,id}} or {id, anonymous:true, display:{name, avatar:null}}.
  * Rows: {id, title, label?, item, rule?, setup?}.
  */
 async function createSeries({participants=[],rows=[]}={}) {
  const meetingDate=addDays(localDate({now:new Date(),timezone}),MEETING_IN_DAYS);
  const meetingDay=WEEKDAYS[new Date(`${meetingDate}T00:00:00Z`).getUTCDay()];
  const series={schema:'agenda-series/v1',series_id:id,household_id:household,revision:0,title,
   calendar:{frequency:'weekly',timezone,week_starts_on:'monday',default_day:'monday'},status:'active',
   defaults:{participants,list:{sections:[{uid:'main',items:[]}]},activity_settings:{}}};
  manifest.seriesCreateAttempted=true;await saveManifest();
  const created=await request.post(AGENDAS,{headers,data:{series}});
  manifest.seriesCreated=created.status()===201;await saveManifest();await ok(created,'create series');
  const dryRun=await (await ok(await request.post(`${seriesPath}/program-migration/dry-run`,{headers,data:{meetingDay}}),'dry run')).json();
  if (dryRun.report.blockers.length) throw Error(`Migration blocked: ${JSON.stringify(dryRun.report.blockers)}`);
  await ok(await request.post(`${seriesPath}/program-migration/apply`,{headers,data:{meetingDay,reviewDigest:reviewDigestOf(dryRun)}}),'apply');
  const first=await table();
  if (first.current.date!==meetingDate) throw Error(`Expected the current meeting on ${meetingDate}, got ${first.current.date}`);
  if (rows.length) {
   await commands(rows.map(({id:rowId,...row})=>({type:'add-row',date:meetingDate,rowId,section:'main',row})));
  }
  return {meetingDay,current:meetingDate,dates:openDates(first),table:await table()};
 }

 /** A named guest in the shadow tree's people directory, archived at cleanup. */
 async function createGuest(name) {
  const directory=await ok(await request.get('/api/v1/admin/people?includeArchived=true',{headers}),'people');
  const guestId=`guest-${randomUUID()}`;
  manifest.guestIds.push(guestId);await saveManifest();
  const created=await ok(await request.post('/api/v1/admin/people/guests',{headers:{...headers,'If-Match':directory.headers().etag},data:{id:guestId,name,avatar:null}}),'create guest');
  return (await created.json()).person;
 }

 /** A household menu whose one item opens `contentId`, deleted at cleanup. */
 async function createCallerMenu(contentId) {
  if (contentId!==`agenda:${id}/current`) throw Error('Caller menu must reference its own current series');
  const name=`agenda-caller-${randomUUID()}`,path=`/api/v1/admin/content/lists/menus/${name}`;
  const before=await request.get(path,{headers});
  if (before.status()!==404) throw Error(`Caller menu ${name} already exists`);
  manifest.callerMenu={name,created:false};await saveManifest();
  const created=await request.post('/api/v1/admin/content/lists/menus',{headers,data:{name}});
  if (created.status()!==201) throw Error(`Caller menu create answered ${created.status()}`);
  manifest.callerMenu.created=true;await saveManifest();
  await ok(await request.put(path,{headers,data:{items:[{title:'Open week',list:{contentId}}]}}),'caller menu');
  return name;
 }

 /** Sign a page (or another context's page) in as the test's host. */
 const signIn=target=>target.addInitScript(value=>localStorage.setItem('ds_token',value),token);

 // Nothing is created yet: each test calls createSeries; the caller always runs cleanup.
 await saveManifest();
 await signIn(page);
 return {id,title,headers,base:AGENDAS,seriesPath,manifest,saveManifest,cleanup,commands,table,readMenu,createSeries,createGuest,createCallerMenu,signIn,opId};
}

/** The dates of a table read that can still be planned, oldest first. */
export function openDates(document) {
 return document.columns.filter(column=>!column.held).map(column=>column.date);
}
