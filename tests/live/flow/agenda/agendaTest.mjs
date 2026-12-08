/*
 * Agenda live tests: they run ONLY against a shadow data tree.
 *
 * The fixture asks GET /api/v1/admin/content/agendas/_environment first and
 * throws unless the server answers {dataRoot: 'shadow'}. A server answers
 * that only when it was started with DAYLIGHT_DATA_PATH set and
 * DAYLIGHT_BASE_PATH unset, so these tests can never create series, guests or
 * menus in the household's own tree.
 *
 * How to run:
 *   1. Stop the dev server. A backend is a live household controller (it calls
 *      Home Assistant, opens sockets, drives screens); never run a second one
 *      beside it, on any port.
 *   2. Make a shadow tree: a copy of a data directory that is not the
 *      household's (system/config, the household's config, people and any
 *      content the tests name).
 *   3. Start ONE backend from this branch on it, with DAYLIGHT_BASE_PATH unset.
 *      The backend also loads the repo-root .env, which may set
 *      DAYLIGHT_BASE_PATH; set it empty in the shell so that file cannot fill it:
 *        DAYLIGHT_BASE_PATH= DAYLIGHT_DATA_PATH=/path/to/shadow/data node __backend/index.js
 *      Its boot line reads "dataRoot: shadow".
 *   4. Run the suite against it:
 *        BASE_URL=http://localhost:<port> AGENDA_TEST_TOKEN=<host token> \
 *        AGENDA_TEST_HOUSEHOLD=<household id> AGENDA_TEST_TIMEZONE=<household timezone> \
 *        npx playwright test --config tests/_infrastructure/config/playwright.config.mjs tests/live/flow/agenda
 *      The participant tests also need AGENDA_TEST_CHARADES_DEFINITION, and the
 *      ordinary-content test AGENDA_TEST_ORDINARY_DISPLAY and AGENDA_TEST_ORDINARY_QUEUE,
 *      all naming content in the shadow tree.
 *   5. Stop that backend, then start the dev server again if you need it.
 */
import {test as base,expect} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
import {createAgendaFixture} from './fixture.mjs';

// Playwright grants fixture teardown a separate lifetime even after a test timeout.
export const test=base.extend({agendaFixture:async({page,request},use,testInfo)=>{
 const events=[];
 page.on('console',message=>{
  const match=message.text().match(/\b(menu\.tap-select|menu\.navigation\.error|agenda-menu\.(?:request|error)|agenda\.editor\.\w+|participant-launch\.(?:request|response|operation|result|error|cancel))\b/);
  if (match) events.push({event:match[1]});
 });
 page.on('pageerror',error=>events.push({event:'pageerror',name:error.name}));
 page.on('response',response=>{const path=new URL(response.url()).pathname;if (/\/participant-launches\/(inspect|begin|resume)$/.test(path)) events.push({event:'launch-http',operation:path.split('/').pop(),status:response.status()});});
 const fixture=await createAgendaFixture({page,request},testInfo);
 try {await use(fixture);} finally {
  testInfo.setTimeout(testInfo.timeout+30000);
  try {await writeFile(testInfo.outputPath('agenda-events-private.json'),JSON.stringify(events,null,2));} finally {await fixture.cleanup();}
 }
}});
export {expect};
