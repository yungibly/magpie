// Judge each viewport on its own. An average hides a lost phone layout.
export function reveal(record,answers) {
  if(!answers||typeof answers!=='object'||Array.isArray(answers)||Object.keys(answers).length!==record.rounds.length)
    throw Error('Give one vote per shown width, keyed by width.')
  const rounds=record.rounds.map(({width,frames})=>{
    const vote=answers[width],pick=vote?.pick
    const chosen=frames.find(f=>f.letter===pick)
    if(pick!=='tie'&&!chosen) throw Error(width+'px · choose a shown letter or tie.')
    const fields=['first','because','cost']
    if(fields.some(key=>typeof vote?.[key]!=='string'||!vote[key].trim()||vote[key].length>1600))
      throw Error(width+'px · include first, because and cost, each 1–1600 characters.')
    const matches=chosen?frames.filter(f=>f.hash===chosen.hash).map(f=>f.name):[]
    const names=Object.fromEntries(frames.map(f=>[f.letter,f.name]))
    const duplicate=matches.length>1
    return {width,pick,...Object.fromEntries(fields.map(k=>[k,vote[k].trim()])),names,
      preferred:duplicate?null:matches[0]??null,...(duplicate?{indistinguishable:matches}:{})}
  })
  const count=rounds.filter(r=>r.preferred).length
  const choices=new Set(rounds.flatMap(r=>r.preferred?[r.preferred]:[]))
  const preferred=choices.size===1?[...choices][0]:null
  const concerns=record.checks.filter(r=>r.problems.length||r.warnings.length).map(({name,width,warnings,problems})=>({name,width,warnings,problems}))
  const unverified=concerns.some(r=>r.name===preferred||r.name==='baseline'&&r.warnings.length)
  const status=!count?'inconclusive':choices.size>1?'split':count!==rounds.length?'partial':
    unverified?'inspect':'consistent'
  const next={
    inconclusive:'No unique choice. Keep the simpler version or test a larger change.',
    split:'Different choices won. Isolate why, make a responsive revision and test the intermediate layout.',
    partial:'Keep the tie visible. Test whether the preferred change costs anything at that width.',
    inspect:'Look at the flagged cases first. Re-test a repair before adopting the visual choice.',
    consistent:'Check the stated cost and interaction in the actual app before porting the change.'
  }[status]
  return {format:'magpie/decision@1',id:record.id,goal:record.goal,rounds,status,preferred,concerns,next}
}

export function describeDecision(d) {
  const rows=d.rounds.map(r=>r.width+'px · '+Object.entries(r.names).map(([l,n])=>l+' '+n).join('   ')+
    '\n  '+(r.preferred|| (r.indistinguishable?'identical frames for '+r.indistinguishable.join(', '):'tie'))+' · '+r.because+'\n  Cost · '+r.cost)
  for(const c of d.concerns) rows.push(c.width+'px · '+c.name+' · '+[...c.warnings,...c.problems.slice(0,4).map(p=>[p.case,p.kind,p.el].filter(Boolean).join(' '))].join(', '))
  return [d.status+(d.preferred?' · '+d.preferred:''),...rows,d.next,d.path,d.memory].filter(Boolean).join('\n')
}
