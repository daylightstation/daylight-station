/** Attempt independent fixture-owned cleanup operations even if another fails. */
export async function attemptCleanup(steps) {
 const failures=[];
 for (const step of steps) {try {await step();} catch(error) {failures.push(error);}}
 if (failures.length) throw new AggregateError(failures,'Fixture cleanup failed');
}

/** Preserve the journey error when cleanup also fails. */
export async function withCleanup(work,cleanup) {
 let failure;
 try {return await work();} catch(error) {failure=error;throw error;}
 finally {
  try {await cleanup();} catch(error) {
   if (!failure) throw error;
   if (failure && typeof failure==='object') failure.cleanupError=error;
  }
 }
}

// Loaded when cleanup runs, so the fixture's guard can be unit-tested without Playwright.
const defaultContext=async()=>{
 const {request}=await import('@playwright/test');
 return request.newContext({baseURL:process.env.BASE_URL,timeout:15000});
};

/**
 * Put back what one fixture made on the shadow tree: delete its caller menu,
 * archive its guests and archive its series. Its own request context, so a
 * test that timed out still cleans up. Failures are recorded in the manifest.
 */
export function createFixtureCleanup({manifest,headers,seriesPath,saveManifest,createContext=defaultContext}) {
 const recorded=(label,work)=>async()=>{
  try {await work();} catch(error) {manifest.cleanupFailures.push({operation:label,message:error.message});throw error;}
 };
 const ok=async(response,what)=>{
  if (!response.ok()) throw Error(`${what} answered ${response.status()}: ${await response.text()}`);
  return response;
 };
 return async function cleanup() {
  const api=await createContext();
  const steps=[];
  if (manifest.callerMenu?.created) steps.push(recorded('caller-menu',async()=>{
   const path=`/api/v1/admin/content/lists/menus/${encodeURIComponent(manifest.callerMenu.name)}`;
   const current=await api.get(path,{headers});
   if (current.status()!==404) await ok(await api.delete(path,{headers}),'delete caller menu');
   manifest.callerMenu.cleanupVerified=(await api.get(path,{headers})).status()===404;
  }));
  for (const guestId of manifest.guestIds) steps.push(recorded(`guest:${guestId}`,async()=>{
   const directory=await ok(await api.get('/api/v1/admin/people?includeArchived=true',{headers}),'people');
   const entry=(await directory.json()).people.find(person=>person.person.kind==='guest' && person.person.id===guestId);
   if (!entry?.active) return;
   await ok(await api.post(`/api/v1/admin/people/guests/${encodeURIComponent(guestId)}/archive`,{headers:{...headers,'If-Match':directory.headers().etag},data:{}}),'archive guest');
  }));
  if (manifest.seriesCreated) steps.push(recorded('series',async()=>{
   const current=await ok(await api.get(seriesPath,{headers}),'read series');
   if ((await current.json()).status!=='archived') await ok(await api.post(`${seriesPath}/archive`,{headers:{...headers,'If-Match':current.headers().etag},data:{}}),'archive series');
  }));
  try {await attemptCleanup(steps);} finally {try {await saveManifest();} finally {await api.dispose();}}
 };
}
