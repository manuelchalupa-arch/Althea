/**
 * Escanea reglas Firestore e instrumenta cada cláusula `allow ...: if EXPR;`
 * envolviendo EXPR con `budgetPads() && (...)`, cerrando en el `;` real,
 * saltando comentarios lineales y de bloque y strings '...'; un `;` dentro
 * de comentarios no trunca la cláusula. Preserva el resto del formato.
 */
export function instrumentAllowClauses(input) {
  const headRe = /(^[ \t]*allow\b[^:\n]*:\s*if\s*)/gm
  let out = ''
  let last = 0
  let m
  while ((m = headRe.exec(input)) !== null) {
    const head = m[1]
    const headStart = m.index
    const bodyStart = headRe.lastIndex
    let i = bodyStart
    let inLine = false
    let inBlock = false
    let inString = false
    while (i < input.length) {
      const ch = input[i]
      const next = input[i + 1]
      if (inLine) { if (ch === '\n') { inLine = false } i++; continue }
      if (inBlock) { if (ch === '*' && next === '/') { inBlock = false; i += 2; continue } i++; continue }
      if (inString) {
        if (ch === '\\') { i += 2; continue }
        if (ch === "'") { inString = false }
        i++; continue
      }
      if (ch === '/' && next === '/') { inLine = true; i += 2; continue }
      if (ch === '/' && next === '*') { inBlock = true; i += 2; continue }
      if (ch === "'") { inString = true; i++; continue }
      if (ch === ';') { break }
      i++
    }
    if (i >= input.length) { break }
    const inner = input.slice(bodyStart, i).trim()
    out += input.slice(last, headStart) + head + `budgetPads() && (${inner});`
    last = i + 1
    headRe.lastIndex = i + 1
  }
  return out + input.slice(last)
}
