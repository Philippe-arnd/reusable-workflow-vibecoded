// Runs the auto-merge scripts against a fake GitHub API.
const fs=require('fs');
const L=fs.readFileSync('.github/workflows/reusable-auto-merge.yml','utf8').split('\n');
const scripts=[];
L.forEach((l,i)=>{ if(l.trim()!=='script: |')return; const ind=l.search(/\S/); const b=[];
  for(const m of L.slice(i+1)){ if(m.trim()&&m.search(/\S/)<=ind)break; b.push(m);} scripts.push(b.join('\n')); });
const AF=Object.getPrototypeOf(async()=>{}).constructor;
async function run(name,{checks=[],labels=[],draft=false,required='gate',block=''}){
  const merged=[],issues=[],out={};
  const pr={number:1,title:'t',draft,labels:labels.map(n=>({name:n})),base:{ref:'main'},head:{sha:'abc',ref:'renovate/x'},user:{login:'renovate[bot]'}};
  const github={rest:{pulls:{list:async()=>({data:[pr]}),get:async()=>({data:pr}),merge:async a=>{merged.push(a.sha);return{data:{sha:'m'}}}},
    checks:{listForRef:async()=>({data:{check_runs:checks}})},
    issues:{createComment:async()=>{},listForRepo:async()=>({data:[]}),create:async a=>issues.push(a),update:async()=>{}}}};
  Object.assign(process.env,{AM_BRANCH:'renovate/x',AM_BASE:'main',AM_BLOCK_LABEL:block,AM_REQUIRED:required,AM_LABEL:'f',AM_METHOD:'squash'});
  const core={setOutput:(k,v)=>out[k]=v};
  const exec=i=>new AF('github','context','core','console','setTimeout',scripts[i])(github,{repo:{owner:'o',repo:'r'}},core,{log(){},error(){}},f=>f());
  await exec(0);
  if(out.pr_number){ process.env.AM_PR=out.pr_number; await exec(1);
    if(out.reason==='failure'){await exec(2);} if(out.ready==='true'){process.env.AM_SHA=out.sha; await exec(3);} }
  return `${name}: merged=${merged.join()||'-'} issues=${issues.length}`;
}
const c=(conclusion,id=1,status='completed')=>({name:'gate',id,status,conclusion});
(async()=>{
  for(const [n,o,want] of [
    ['green',{checks:[c('success')]},'merged=abc issues=0'],
    ['red',{checks:[c('failure')]},'merged=- issues=1'],
    ['skipped gate',{checks:[c('skipped')]},'merged=- issues=1'],
    ['no gate check',{checks:[]},'merged=- issues=0'],
    ['gate running',{checks:[c(null,1,'in_progress')]},'merged=- issues=0'],
    ['newer run red',{checks:[c('success',1),c('failure',2)]},'merged=- issues=1'],
    ['draft',{checks:[c('success')],draft:true},'merged=- issues=0'],
    ['manual migration label',{checks:[c('success')],labels:['needs-manual-migration']},'merged=- issues=0'],
    ['block label',{checks:[c('success')],labels:['major-update'],block:'major-update'},'merged=- issues=0'],
    ['empty required list',{checks:[c('success')],required:''},'merged=- issues=0'],
  ]){ const r=await run(n,o); console.log(r.endsWith(want)?'ok  ':'FAIL',r); if(!r.endsWith(want))process.exitCode=1; }
})();
