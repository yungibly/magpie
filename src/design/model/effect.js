// Compare what changes when a layer is removed. Neither shot, authored
// text, CSS selectors, source addresses nor colors enter the portable brief.
export const effects='layer ink background blend shadow filter mask border before after'.split(' ')
const format='magpie/effect@1'
const vector=(xs,n)=>Array.isArray(xs)&&xs.length===n&&xs.every(x=>Number.isFinite(x)&&x>=0&&x<=1)
const round=x=>Math.round(x*10000)/10000
const measured=t=>t?.state==='observed'&&t.footprint

export function effectBrief({width,height,warnings,tests,target}){
  return {format,width,height,...(target?.role&&{role:target.role}),caution:!!warnings?.length,effects:tests.map(t=>{
    const item={effect:t.effect,state:t.state,descendant:t.index>0}
    if(measured(t)){
      const {strength,grid,center,lighter}=t.footprint
      return {...item,strength,grid,center,lighter,coverage:t.coverage}
    }
    return t.state==='observed'?{...item,state:'unresolved'}:item
  })}
}
export function validateEffect(r){
  const error=Error('Use a portable effect measured by magpie peel --out FILE.')
  if(r?.format!==format||!Number.isInteger(r.width)||r.width<320||r.width>2560||!Number.isInteger(r.height)||
    r.height<1||r.height>1800||typeof r.caution!=='boolean'||!Array.isArray(r.effects)||!r.effects.length||r.effects.length>5)throw error
  if(r.role!==undefined&&(typeof r.role!=='string'||!/^[a-z]{1,24}$/.test(r.role)))throw error
  const seen=new Set()
  for(const e of r.effects){
    if(!effects.includes(e?.effect)||seen.has(e.effect)||typeof e.descendant!=='boolean'||
      !['observed','unresolved','no-visible-effect'].includes(e.state)) throw error
    if(e.state==='observed'&&(!vector(e.grid,12)||Math.abs(e.grid.reduce((n,k)=>n+k,0)-1)>.002||
      !vector(e.center,2)||!vector([e.lighter,e.coverage],2)||!Number.isFinite(e.strength)||e.strength<0||e.strength>1.5))throw error
    seen.add(e.effect)
  }
}

export function compareEffects(source,target){
  validateEffect(source)
  validateEffect(target)
  const warnings=[]
  const changedRole=source.role&&target.role&&source.role!==target.role
  if(changedRole)warnings.push('Role changed from '+source.role+' to '+target.role+'. Verify both subjects before interpreting the difference.')
  else if(!source.role)warnings.push('The reference has no recorded role. Verify both subjects.')
  if(source.width!==target.width)warnings.push('Different viewport widths. Compare compositions separately.')
  if(source.caution||target.caution)warnings.push('At least one observation had a capture warning. Verify the frames.')
  const results=source.effects.map(a=>{
    const b=target.effects.find(t=>t.effect===a.effect)
    const base={effect:a.effect,source:a.state,target:b?.state||'missing'}
    if(!b||a.state!=='observed'||b.state!=='observed')return {...base,state:'unknown'}
    if(a.descendant||b.descendant)warnings.push(a.effect+' used a descendant. Verify the same visual role in each original.')
    return {...base,state:'measured',strength:[a.strength,b.strength],factor:a.strength?round(b.strength/a.strength):null,
      center:[a.center,b.center],shift:b.center.map((x,i)=>round(x-a.center[i])),
      redistributed:round(a.grid.reduce((n,x,i)=>n+Math.abs(x-b.grid[i]),0)/2),
      coverageChange:round(b.coverage-a.coverage),lighterChange:round(b.lighter-a.lighter)}
  })
  return {sourceWidth:source.width,width:target.width,warnings,results}
}
