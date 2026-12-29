// Optional write step after both runtime checks. The only mutating request is
// a new attachment. There is no API path here to publish or replace a release.
import assert from 'node:assert/strict';
import {readFileSync,lstatSync} from 'node:fs';
import {createHash} from 'node:crypto';

const {GH_TOKEN,DRAFT_ID,GITHUB_REPOSITORY,GITHUB_SHA,GITHUB_REF,GITHUB_EVENT_NAME,GITHUB_ACTOR}=process.env;
assert(GH_TOKEN&&GITHUB_REPOSITORY==='damaojuan/HeZhang'&&GITHUB_ACTOR==='damaojuan');
assert(GITHUB_REF==='refs/heads/main'&&GITHUB_EVENT_NAME==='workflow_dispatch');
assert(/^[1-9]\d{1,15}$/.test(DRAFT_ID));
const version=JSON.parse(readFileSync('package.json','utf8')).version;
assert(/^\d+\.\d+\.\d+$/.test(version));
const file='HeZhang-macOS-universal.dmg';
const path='work/macos/'+file;
assert(lstatSync(path).isFile());
const content=readFileSync(path);
assert(content.length>512&&content.subarray(-512,-508).toString()==='koly','Invalid image');
const endpoint='https://api.github.com/repos/'+GITHUB_REPOSITORY+'/releases/'+DRAFT_ID;
const headers={Authorization:'Bearer '+GH_TOKEN,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
const res=await fetch(endpoint,{headers,redirect:'error'});
assert(res.ok,'Cannot read the draft, HTTP '+res.status);
const draft=await res.json();
assert(draft.draft===true&&draft.tag_name==='v'+version&&draft.target_commitish===GITHUB_SHA,'Draft must target exactly the tested commit');
assert(!draft.assets.some(a=>a.name===file),'Attachment already exists');
const upload='https://uploads.github.com/repos/'+GITHUB_REPOSITORY+'/releases/'+DRAFT_ID+'/assets';
assert.equal(draft.upload_url,upload+'{?name,label}');
const result=await fetch(upload+'?name='+file,{method:'POST',headers:{...headers,'Content-Type':'application/x-apple-diskimage'},redirect:'error',body:content});
assert(result.ok,'Upload failed, HTTP '+result.status);
const asset=await result.json();
const digest='sha256:'+createHash('sha256').update(content).digest('hex');
assert(asset.state==='uploaded'&&asset.name===file&&asset.size===content.length&&asset.digest===digest);
console.log('Attached to unpublished draft:',file,content.length,digest);
