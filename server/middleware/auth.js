import jwt from 'jsonwebtoken'
import { config } from '../config.js'
import { getStore } from '../store/index.js'

export function signToken(admin) {
  return jwt.sign({ sub: admin.username, version: admin.version ?? 0 }, config.jwtSecret, { expiresIn: '8h' })
}

export function profile(admin) {
  return { username: admin.username, roles: admin.roles ?? ['admin'], disabled: Boolean(admin.disabled) }
}

/** Check the current account on every request, including direct document access. */
export async function requireAdmin(req, res, next) {
  let claims
  try {
    const header = req.headers.authorization || ''
    claims = jwt.verify(header.startsWith('Bearer ') ? header.slice(7) : '', config.jwtSecret, { algorithms: ['HS256'] })
  } catch {
    return res.status(401).json({ message: 'Please sign in again.' })
  }
  try {
    const admin = await (await getStore()).findAdmin(claims.sub)
    if (!admin || admin.disabled || claims.version !== (admin.version ?? 0)) return res.status(401).json({ message: 'Session expired.' })
    req.admin = { sub: admin.username, roles: profile(admin).roles }
    next()
  } catch (error) {
    next(error)
  }
}

export const allow = (...roles) => (req, res, next) => {
  if (req.admin.roles.some((role) => role === 'admin' || roles.includes(role))) return next()
  res.status(403).json({ message: 'Your account does not have access to this operation.' })
}
