import { it, expect } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PeopleDirectory } from '../application/PeopleDirectory.mjs';
import { YamlNamedGuestStore } from './YamlNamedGuestStore.mjs';

it('keeps ordered members separate from revisioned visitors and resolves archived history', async () => {
 const dir=mkdtempSync(join(tmpdir(),'people-'));
 try {
  const members=['b','a'];
  const directory=new PeopleDirectory({householdDirectory:{userIds:()=>members,userProfile:id=>({display_name:id.toUpperCase()})},guestStore:new YamlNamedGuestStore({pathForHousehold:()=>join(dir,'identity','named-guests.yml')})});
  expect((await directory.list({householdId:'h'})).map(x=>x.person.id)).toEqual(members);
  const created=await directory.createGuest({householdId:'h',input:{id:'visitor',name:'Visitor',avatar:{kind:'user-avatar',userId:'visitor'}},expectedRevision:0});
  expect(created.revision).toBe(1);
  await expect(directory.updateGuest({householdId:'h',id:'visitor',input:{name:'Renamed'},expectedRevision:0})).rejects.toThrow(/revision/i);
  await directory.updateGuest({householdId:'h',id:'visitor',input:{name:'Renamed'},expectedRevision:1});
  await directory.archiveGuest({householdId:'h',id:'visitor',expectedRevision:2});
  expect((await directory.list({householdId:'h'})).map(x=>x.person.id)).toEqual(members);
  expect(await directory.resolve({householdId:'h',person:{kind:'guest',id:'visitor'}})).toMatchObject({display:{name:'Renamed'},active:false});
  expect(await directory.resolve({householdId:'h',person:{kind:'guest',id:'missing'}})).toBeNull();
  expect(members).toEqual(['b','a']);
 } finally { rmSync(dir,{recursive:true,force:true}); }
});
it('rejects non-string guest IDs without persisting a revision', async () => {
 const dir=mkdtempSync(join(tmpdir(),'people-'));
 try {
  const store=new YamlNamedGuestStore({pathForHousehold:()=>join(dir,'named-guests.yml')});
  const directory=new PeopleDirectory({householdDirectory:{userIds:()=>[]},guestStore:store});
  await expect(directory.createGuest({householdId:'h',input:{id:42,name:'Visitor'},expectedRevision:0})).rejects.toThrow(/invalid/i);
  expect(store.read('h')).toEqual({schema:'named-guests/v1',revision:0,guests:[]});
 } finally { rmSync(dir,{recursive:true,force:true}); }
});

it('gives each household member their portrait unless the profile names another', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'people-'));
  try {
    const profiles = { 'member-1': { group_label: 'Dad' }, 'member-2': { name: 'Two', avatar: { kind: 'user-avatar', userId: 'shared' } } };
    const directory = new PeopleDirectory({
      householdDirectory: { userIds: () => Object.keys(profiles), userProfile: (id) => profiles[id] },
      guestStore: new YamlNamedGuestStore({ pathForHousehold: () => join(dir, 'identity', 'named-guests.yml') }),
    });
    const [first, second] = await directory.list({ householdId: 'h' });
    expect(first.display).toEqual({ name: 'Dad', avatar: { kind: 'user-avatar', userId: 'member-1' } });
    expect(second.display.avatar).toEqual({ kind: 'user-avatar', userId: 'shared' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
