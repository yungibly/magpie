// Recompute the reported pairwise votes and paired percentage changes.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const text=file=>readFileSync(new URL(file,import.meta.url),'utf8').trim()
const lines=file=>text(file).split('\n').map(line=>JSON.parse(line))
const {conditions,ballot,qualified,cases,editions,ideas,mobile,prints,paper,storage}=JSON.parse(text('craft.json'))
const selected=cases.filter(row=>qualified.includes(row.id))
assert.equal(selected.length,4)
const votes=cases=>cases.flatMap(c=>c.ranks.filter(([valid])=>valid))
const pairs=[[2,0],[2,1],[1,0]]
const comparison=pair=>pair.map(i=>conditions[i]).join(' vs ')
console.log('Wins/losses/ties for craft, restraint, overall')
console.log('Columns',pairs.map(comparison).join(' | '))
function compare(rows,[first,other],column){
  const count=[0,0,0]
  for(const vote of votes(rows)){
    const values=vote[column]
    const a=values[first],b=values[other]
    count[a<b?0:a>b?1:2]++
  }
  return count
}
for(const row of cases){
  assert.equal(votes([row]).length,3)
  for(const site of Object.values(row.sites))assert.equal(site.visits,17)
  if(row.conditions)console.log(row.brief,'inputs',row.conditions)
  console.log(row.brief,...pairs.map(pair=>ballot.slice(1)
    .map((_,i)=>compare([row],pair,i+1).join('/')).join('  ')))
}
if(editions){
  assert.equal(votes([editions]).length,3)
  for(const site of Object.values(editions.sites))assert.equal(site.visits,17)
}
if(editions)for(const pair of pairs){
  console.log('Nib',pair.map(i=>editions.conditions[i]),...ballot.slice(1).map((_,i)=>compare([editions],pair,i+1)))
}
if(prints)for(const pair of pairs)console.log('Prints',comparison(pair),compare([prints],pair,1))
assert.equal(votes([paper]).length,3)
for(const pair of pairs){
  console.log('Endpaper',pair.map(i=>paper.conditions[i]),...ballot.slice(1).map((_,i)=>compare([paper],pair,i+1)))
}
const sites=cases.flatMap(c=>Object.values(c.sites))
if(editions)sites.push(editions.sites.chosen,editions.sites.revived)
console.log('Sites',sites.length,'first pass',sites.filter(s=>s.first).length,'final checks',sites.reduce((n,s)=>n+s.visits,0))
console.log('Sketch and blind frame RGB matches',mobile.filter(v=>!v.pixels).length,'of',mobile.length)
for(const row of ideas){
  const tally=(k)=>[0,1,null].map(w=>row.votes.filter(v=>v[k]&&v[k+1]===w).length)
  console.log(row.id,'sketches',row.conditions,'execution',tally(0),'develop',tally(2))
  const k=row.axes.indexOf('responsive usability')
  assert.ok(k>=0)
  console.log('Responsive usability',row.ratings.map(([first,second])=>[first[k],second[k]]))
}
const main=(pair,k)=>compare(selected,pair,k)
for(const pair of pairs)for(const [i,axis] of ballot.slice(1).entries()){
  const briefs=selected.filter(row=>compare([row],pair,i+1)[0]>=2).length
  console.log(comparison(pair),axis,main(pair,i+1),'briefs won',briefs)
}
const pass=main([2,0],3)[0]>=9&&selected.filter(row=>compare([row],[2,0],3)[0]>=2).length>=3&&
  pairs.slice(0,2).every(pair=>[1,2].every(col=>main(pair,col)[0]>6))
console.log('Preference gates met',pass)
for(const name of ['prior','current']){
  const records=storage.filter(row=>qualified.includes(row.id)&&row.condition===name)
  assert.equal(records.length,4)
  const sum=field=>records.reduce((n,row)=>n+row[field],0)
  console.log(name,'review directories',sum('runs'),'review and analysis bytes',sum('bytes'))
}

const median=values=>{
  const ordered=[...values].sort((a,b)=>a-b)
  return (ordered[Math.floor((ordered.length-1)/2)]+ordered[Math.floor(ordered.length/2)])/2
}
function savings(label,rows,old,current,key){
  const before=rows.map(v=>v[old][key])
  const after=rows.map(v=>v[current][key])
  const changes=before.map((n,i)=>100*(1-after[i]/n))
  console.log(label,key,rows.length,'pairs',changes.filter(n=>n>0).length,'wins',
    +median(before).toFixed(2),'→',+median(after).toFixed(2),median(changes).toFixed(1)+'% saved')
}
function grouped(items){
  const groups=new Map()
  for(const row of items){
    const key=[row.key||row.label,row.round].join('/')
    if(!groups.has(key))groups.set(key,{})
    groups.get(key)[row.name]=row
  }
  return [...groups.values()]
}
for(const build of ['0805d58','dc32b07']){
  const batch=grouped(lines('craft-runs.jsonl').filter(v=>v.build===build&&v.round>=0))
  assert.equal(batch.length,24)
  for(const key of ['ms','cpu','bytes'])savings(build+' local',batch,'prior','candidate',key)
}
for(const build of ['a237b3a','c3eeb07']){
  const cli=lines('craft-cli.jsonl').filter(v=>v.build===build&&v.round>0)
  assert.equal(cli.length,54)
  for(const name of new Set(cli.map(row=>row.label)))
    savings(build+' '+name,grouped(cli.filter(v=>v.label===name)),'prior','release','ms')
}
const panels=lines('craft-panel.jsonl')
for(const key of ['ms','size'])savings('panel',panels,'separate','live',key)
console.log('Panel mismatches',panels.flatMap(p=>p.mismatch).length,'of',panels.reduce((n,p)=>n+p.images,0))
const tiles=grouped(lines('craft-tiles.jsonl'))
assert.equal(tiles.length,12)
for(const key of ['ms','cpu','bytes'])savings('tiles',tiles,'before','after',key)
const boards=lines('craft-boards.jsonl')
for(const side of ['before','after'])
  console.log('Overview',side,'median absolute RGB error averaged over each board',median(boards.filter(b=>b.name===side).map(b=>b.mae)))
const output=lines('craft-text.jsonl')
assert.equal(output.length,61)
for(const group of ['proof','tour','all']){
  const rows=output.filter(v=>group==='all'||v.type===group)
  const sum=key=>rows.reduce((n,v)=>n+v[key],0)
  const change=rows.map(v=>100*(1-v.after/v.before))
  console.log('Terminal output',group,rows.length,'reports',sum('before'),'→',sum('after'),'bytes',
    change.filter(x=>x>0).length,'shorter',median(change).toFixed(1)+'% median reduction',sum('warnings'),'frame warnings')
}
