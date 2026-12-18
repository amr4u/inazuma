const test = require('node:test');
const assert = require('node:assert/strict');
const {MemoryProfileRepository} = require('../.test-dist/src/profile/repository.js');
const {ProfileVault} = require('../.test-dist/src/profile/vault.js');
const {ProfileService} = require('../.test-dist/src/profile/service.js');

test('vault encrypts complete document, unlocks and rejects wrong password',async()=>{
 const repository = new MemoryProfileRepository();
 const vault = new ProfileVault(repository); const service = new ProfileService(vault);
 await vault.create('long-password-abc-123',1500);
 await service.save({id:'p1',name:'密封資料',fields:[{key:'email',label:'Email',type:'text',value:'private@example.invalid'}]});
 await service.saveProvider('abc-account','very-private-token');
 assert.equal(JSON.stringify(repository.stored).includes('private@example.invalid'),false);
 assert.equal(JSON.stringify(repository.stored).includes('very-private-token'),false);
 assert.equal(service.getSchema('p1').fields[0].value,undefined);
 vault.lock();assert.equal(vault.isUnlocked(),false);
 await assert.rejects(()=>vault.unlock('wrong-password'));
 await vault.unlock('long-password-abc-123');
 assert.equal(service.get('p1').fields[0].value,'private@example.invalid');
 assert.equal(service.getProvider().token,'very-private-token');
});

test('profile selection and schema only include fields with values',async()=>{
 const vault=new ProfileVault(new MemoryProfileRepository());const service=new ProfileService(vault);
 await vault.create('some-password-that-is-long',1100);
 await service.save({id:'p1',name:'first',fields:[{key:'email',label:'Email',type:'text',value:'a@b.c'}, {key:'empty',label:'Empty',type:'text',value:''}]});
 await service.save({id:'p2',name:'second',fields:[{key:'email',label:'Email',type:'text',value:'b@c.d'}]});
 assert.deepEqual(service.getSchema('p1').fields.map(x=>x.key),['email']);
 await service.select('p2');
 assert.equal(service.getActiveProfile().name,'second');
});

test('encrypted backup imports on another repository and refuses wrong passwords',async()=>{
 const first=new ProfileVault(new MemoryProfileRepository());
 const data=new ProfileService(first);
 await first.create('the-first-passphrase-is-long',1200);
 await data.save({id:'local',name:'可攜帶資料',fields:[{key:'name',label:'姓名',type:'text',value:'tester'}]});
 const encrypted=await first.exportEncrypted();
 assert.equal(JSON.stringify(encrypted).includes('tester'),false);
 const secondRepository=new MemoryProfileRepository();
 const second=new ProfileVault(secondRepository);
 await assert.rejects(()=>second.importEncrypted(encrypted,'wrong-password'));
 assert.equal(await second.exists(),false);
 await second.importEncrypted(encrypted,'the-first-passphrase-is-long');
 assert.equal(new ProfileService(second).get('local').fields[0].value,'tester');
});

function delayedRepository(){
 const repo=new MemoryProfileRepository();
 const commit=repo.write.bind(repo);
 return {repo,pauseNextWrite(){
  let arrived, resume;
  const started=new Promise(resolve=>{arrived=resolve;});
  const release=new Promise(resolve=>{resume=resolve;});
  repo.write=async value=>{
   repo.write=commit;
   arrived();
   await release;
   await commit(value);
  };
  return {started,resume};
 }};
}

async function backupFor(password){
 const vault=new ProfileVault(new MemoryProfileRepository());
 await vault.create(password,1200);
 await new ProfileService(vault).save({id:'backup',name:'Imported',fields:[]});
 return vault.exportEncrypted();
}

test('an import cannot replace a vault while a profile save is being written',async()=>{
 const password='synthetic-passphrase-only';
 const backup=await backupFor(password);
 const {repo,pauseNextWrite}=delayedRepository();
 const vault=new ProfileVault(repo);
 const profiles=new ProfileService(vault);
 await vault.create(password,1200);
 const gate=pauseNextWrite();
 const save=profiles.save({id:'manual',name:'Edited',fields:[]});
 await gate.started;
 try {
  await assert.rejects(vault.importEncrypted(backup,password),/正在儲存其他變更/);
 } finally {gate.resume(); await save;}
 await vault.importEncrypted(backup,password);
 const reopened=new ProfileVault(repo);
 await reopened.unlock(password);
 assert.deepEqual(reopened.read().profiles.map(p=>p.id),['backup']);
});

test('an import holds the writer until the new backup is installed and readable',async()=>{
 const password='synthetic-passphrase-only';
 const backup=await backupFor(password);
 const {repo,pauseNextWrite}=delayedRepository();
 const vault=new ProfileVault(repo);
 await vault.create(password,1200);
 const gate=pauseNextWrite();
 const importing=vault.importEncrypted(backup,password);
 await gate.started;
 try {
  await assert.rejects(new ProfileService(vault).save({id:'manual',name:'Edited',fields:[]}),/正在儲存其他變更/);
 } finally {gate.resume(); await importing;}
 const reopened=new ProfileVault(repo);
 await reopened.unlock(password);
 assert.equal(vault.read().activeProfileId,'backup');
 assert.deepEqual(reopened.read().profiles.map(p=>p.id),['backup']);
});

test('lock wins over an unfinished unlock and no second writer can reopen an old snapshot',async()=>{
 const {repo,pauseNextWrite}=delayedRepository();
 const pw='only-a-synthetic-test';
 const v=new ProfileVault(repo);
 await v.create(pw,1200);
 const gate=pauseNextWrite();
 const saving=new ProfileService(v).save({id:'one',name:'Latest',fields:[]});
 await gate.started;
 try {
  await assert.rejects(v.unlock(pw),/正在儲存/);
  await assert.rejects(v.exportEncrypted(),/正在儲存/);
 } finally {gate.resume();await saving;}
 v.lock();
 const reopening=v.unlock(pw);
 v.lock();
 await assert.rejects(reopening,/鎖定/);
 assert.equal(v.isUnlocked(),false);
 await v.unlock(pw);
 assert.equal(v.read().activeProfileId,'one');
});

test('lock during backup commit leaves the installed backup locked and reopenable',async()=>{
 const pw='only-a-synthetic-test';
 const {repo,pauseNextWrite}=delayedRepository();
 const v=new ProfileVault(repo);
 await v.create(pw,1200);
 const gate=pauseNextWrite();
 const importing=v.importEncrypted(await backupFor(pw),pw);
 await gate.started;
 v.lock();
 gate.resume();
 await importing;
 assert.equal(v.isUnlocked(),false);
 const next=new ProfileVault(repo);
 await next.unlock(pw);
 assert.equal(next.read().activeProfileId,'backup');
});

test('verified backup remains usable if storage cannot be read again after commit',async()=>{
 const pw='only-a-synthetic-test';
 const repo=new MemoryProfileRepository();
 const v=new ProfileVault(repo);
 await v.create(pw,1200);
 const backup=await backupFor(pw);
 const original=repo.write.bind(repo);
 repo.write=async data=>{await original(data);repo.read=async()=>{throw Error('read unavailable')}};
 await v.importEncrypted(backup,pw);
 assert.equal(v.read().activeProfileId,'backup');
});

test('locking a pending unlock cancels it even when its password was correct',async()=>{
 const v=new ProfileVault(new MemoryProfileRepository());
 const pw='synthetic-user-only';
 await v.create(pw,1200);
 v.lock();
 const pending=v.unlock(pw);
 v.lock();
 await assert.rejects(pending,/鎖定/);
 assert.equal(v.isUnlocked(),false);
});

test('a failed replacement preserves the active document, old backup and ability to save',async()=>{
 const pw='synthetic-repository-only';
 const repo=new MemoryProfileRepository();
 const v=new ProfileVault(repo);
 const profiles=new ProfileService(v);
 await v.create(pw,1200);
 await profiles.save({id:'original',name:'Original',fields:[]});
 const before=await v.exportEncrypted();
 const store=repo.write.bind(repo);
 repo.write=async()=>{throw Error('storage full');};
 await assert.rejects(v.importEncrypted(await backupFor(pw),pw),/storage full/);
 assert.equal(v.read().activeProfileId,'original');
 assert.deepEqual(await v.exportEncrypted(),before);
 repo.write=store;
 await profiles.save({id:'original',name:'Edited',fields:[]});
 const reopened=new ProfileVault(repo);
 await reopened.unlock(pw);
 assert.equal(new ProfileService(reopened).get('original').name,'Edited');
});

test('an unlock excludes replacement and a lock before import verification prevents commit',async()=>{
 const pw='synthetic-verification-only';
 const v=new ProfileVault(new MemoryProfileRepository());
 await v.create(pw,1200);
 const original=await v.exportEncrypted();
 const backup=await backupFor(pw);
 v.lock();
 const unlock=v.unlock(pw);
 await assert.rejects(v.importEncrypted(backup,pw),/正在儲存/);
 await unlock;
 const pending=v.importEncrypted(backup,pw);
 v.lock();
 await assert.rejects(pending,/鎖定/);
 assert.equal(v.isUnlocked(),false);
 assert.deepEqual(await v.exportEncrypted(),original);
 await v.importEncrypted(backup,pw);
 assert.equal(v.read().activeProfileId,'backup');
});

test('a save that crossed the storage boundary finishes locked and reopens with the new data',async()=>{
 const pw='synthetic-save-only';
 const {repo,pauseNextWrite}=delayedRepository();
 const v=new ProfileVault(repo);
 await v.create(pw,1200);
 const gate=pauseNextWrite();
 const saving=new ProfileService(v).save({id:'changed',name:'Saved',fields:[]});
 await gate.started;
 v.lock();
 gate.resume();
 await saving;
 assert.equal(v.isUnlocked(),false);
 await v.unlock(pw);
 assert.equal(v.read().activeProfileId,'changed');
});
