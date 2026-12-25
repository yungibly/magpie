import {UserError} from '../core/util.js'

// Keep discovery light. Only the chosen command imports the measurement code.
export function design(name,summary,usage,flags={}) {
  return {name,summary,usage,flags,group:'design',async run(ctx) {
    try {
      const {execute} = await import('./run.js')
      await execute(name,ctx)
    } catch (e) {
      throw new UserError(clean(e.message))
    }
  }}
}

export const clean = s => String(s).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,'')
