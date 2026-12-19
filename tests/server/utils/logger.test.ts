import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  generateRequestId,
  createWideEvent,
  determineOutcome,
  logWideEvent,
  loggedPath,
  type WideEvent,
} from '@/server/utils/logger'

const ORIGINAL_ENV = { ...process.env }

beforeEach(() => {
  process.env = { ...ORIGINAL_ENV }
})

afterEach(() => {
  vi.restoreAllMocks()
  process.env = { ...ORIGINAL_ENV }
})

describe('determineOutcome', () => {
  it('maps status codes to outcomes', () => {
    expect(determineOutcome(200)).toBe('success')
    expect(determineOutcome(204)).toBe('success')
    expect(determineOutcome(400)).toBe('client_error')
    expect(determineOutcome(404)).toBe('client_error')
    expect(determineOutcome(500)).toBe('error')
    expect(determineOutcome(503)).toBe('error')
  })
})

describe('generateRequestId', () => {
  it('uses the req_ prefix and is unique', () => {
    const a = generateRequestId()
    const b = generateRequestId()
    expect(a).toMatch(/^req_[a-z0-9]+_[a-z0-9]+$/)
    expect(a).not.toBe(b)
  })
})

describe('createWideEvent', () => {
  it('seeds required defaults', () => {
    const e = createWideEvent('req_1', 'GET', '/api/v1/event')
    expect(e.request_id).toBe('req_1')
    expect(e.method).toBe('GET')
    expect(e.path).toBe('/api/v1/event')
    expect(e.outcome).toBe('success')
    expect(e.db).toEqual({ queries: 0, reads: 0, writes: 0, operations: [] })
    expect(typeof e.timestamp).toBe('string')
  })

  it('uses SERVICE_NAME env when set', () => {
    process.env.SERVICE_NAME = 'custom-svc'
    expect(createWideEvent('r', 'GET', '/').service).toBe('custom-svc')
  })
})

// Build a minimal event and capture what logWideEvent emits as parsed JSON
function emit(event: WideEvent, level?: Parameters<typeof logWideEvent>[1]) {
  const spies = {
    debug: vi.spyOn(console, 'debug').mockImplementation(() => {}),
    info: vi.spyOn(console, 'info').mockImplementation(() => {}),
    warn: vi.spyOn(console, 'warn').mockImplementation(() => {}),
    error: vi.spyOn(console, 'error').mockImplementation(() => {}),
  }
  logWideEvent(event, level)
  for (const s of Object.values(spies)) {
    if (s.mock.calls.length > 0) {
      return JSON.parse(s.mock.calls[0][0] as string)
    }
  }
  return null
}

describe('loggedPath', () => {
  it('keeps invitation link tokens out of the log', () => {
    expect(loggedPath('/company/join/abc-DEF_123')).toBe('/company/join/:token')
    expect(loggedPath('/en/company/join/abc?x=1')).toBe(
      '/en/company/join/:token?x=1',
    )
    expect(loggedPath('/api/v1/invitation/abc')).toBe(
      '/api/v1/invitation/:token',
    )
  })

  it('leaves other paths as they are', () => {
    expect(loggedPath('/company/join')).toBe('/company/join')
    expect(loggedPath('/api/v1/company/invitations')).toBe(
      '/api/v1/company/invitations',
    )
  })
})

describe('logWideEvent', () => {
  it('strips internal _importance from output', () => {
    process.env.NODE_ENV = 'development'
    const e = createWideEvent('r', 'GET', '/')
    e._importance = 'info'
    const out = emit(e, 'info')
    expect(out).not.toBeNull()
    expect(out._importance).toBeUndefined()
  })

  it('masks email in production', () => {
    process.env.NODE_ENV = 'production'
    process.env.LOG_LEVEL = 'info'
    process.env.LOG_SAMPLE_RATE = '1.0'
    const e = createWideEvent('r', 'POST', '/')
    e.user = { uid: 'u1', email: 'alice@example.com' }
    const out = emit(e, 'info')
    expect(out.user.email).toBe('a***@example.com')
  })

  it('keeps full email in development', () => {
    process.env.NODE_ENV = 'development'
    const e = createWideEvent('r', 'POST', '/')
    e.user = { uid: 'u1', email: 'alice@example.com' }
    const out = emit(e, 'info')
    expect(out.user.email).toBe('alice@example.com')
  })

  it('always keeps errors even when sampling would drop them', () => {
    process.env.NODE_ENV = 'production'
    process.env.LOG_LEVEL = 'error'
    process.env.LOG_SAMPLE_RATE = '0'
    const e = createWideEvent('r', 'GET', '/')
    e.status_code = 500
    e.outcome = 'error'
    const out = emit(e, 'error')
    expect(out).not.toBeNull()
    expect(out.status_code).toBe(500)
  })

  it('samples out successful non-admin requests at rate 0 in production', () => {
    process.env.NODE_ENV = 'production'
    process.env.LOG_LEVEL = 'info'
    process.env.LOG_SAMPLE_RATE = '0'
    const e = createWideEvent('r', 'GET', '/')
    e._importance = 'info'
    e.status_code = 200
    e.outcome = 'success'
    const out = emit(e, 'info')
    expect(out).toBeNull()
  })

  it('never samples warnings, even at rate 0', () => {
    process.env.NODE_ENV = 'production'
    process.env.LOG_LEVEL = 'warn'
    process.env.LOG_SAMPLE_RATE = '0'
    const e = createWideEvent('r', 'GET', '/')
    e.status_code = 400
    e.outcome = 'client_error'
    const out = emit(e, 'warn')
    expect(out).not.toBeNull()
    expect(out.sample_rate).toBeUndefined()
  })

  it('defaults to sampling 10% of successful requests in production', () => {
    process.env.NODE_ENV = 'production'
    process.env.LOG_LEVEL = 'info'
    delete process.env.LOG_SAMPLE_RATE
    const e = createWideEvent('r', 'GET', '/')
    e._importance = 'info'
    e.status_code = 200

    vi.spyOn(Math, 'random').mockReturnValue(0.05)
    expect(emit(e, 'info')?.sample_rate).toBe(0.1)

    vi.restoreAllMocks()
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    expect(emit(e, 'info')).toBeNull()
  })

  it('keeps every successful request when the rate is 1', () => {
    process.env.NODE_ENV = 'production'
    process.env.LOG_LEVEL = 'info'
    process.env.LOG_SAMPLE_RATE = '1'
    const e = createWideEvent('r', 'GET', '/')
    e._importance = 'info'
    e.status_code = 200
    vi.spyOn(Math, 'random').mockReturnValue(0.99)
    const out = emit(e, 'info')
    expect(out).not.toBeNull()
    expect(out.sample_rate).toBeUndefined()
  })

  it('falls back to the default rate when the value is unparseable', () => {
    process.env.NODE_ENV = 'production'
    process.env.LOG_LEVEL = 'info'
    process.env.LOG_SAMPLE_RATE = 'not-a-number'
    const e = createWideEvent('r', 'GET', '/')
    e._importance = 'info'
    e.status_code = 200
    vi.spyOn(Math, 'random').mockReturnValue(0.05)
    expect(emit(e, 'info')?.sample_rate).toBe(0.1)
  })

  it('keeps everything outside production when the rate is unset', () => {
    process.env.NODE_ENV = 'test'
    process.env.LOG_LEVEL = 'info'
    delete process.env.LOG_SAMPLE_RATE
    const e = createWideEvent('r', 'GET', '/')
    e._importance = 'info'
    e.status_code = 200
    vi.spyOn(Math, 'random').mockReturnValue(0.99)
    expect(emit(e, 'info')).not.toBeNull()
  })

  it('always keeps slow successful requests', () => {
    process.env.NODE_ENV = 'production'
    process.env.LOG_LEVEL = 'info'
    process.env.LOG_SAMPLE_RATE = '0'
    const e = createWideEvent('r', 'GET', '/')
    e._importance = 'info'
    e.status_code = 200
    e.duration_ms = 2500
    expect(emit(e, 'info')).not.toBeNull()
  })

  it('keeps every change, whoever made it, for the audit trail', () => {
    process.env.NODE_ENV = 'production'
    process.env.LOG_LEVEL = 'info'
    process.env.LOG_SAMPLE_RATE = '0'
    const e = createWideEvent('r', 'POST', '/api/v1/event/register')
    e.status_code = 201
    expect(emit(e, 'info')).not.toBeNull()
  })

  it('drops routine successful reads in production, admins included', () => {
    process.env.NODE_ENV = 'production'
    delete process.env.LOG_LEVEL
    const e = createWideEvent('r', 'GET', '/api/v1/company')
    e.status_code = 200
    e.user = { uid: 'admin1', roles: 'admin' }
    expect(emit(e, 'info')).toBeNull()
  })

  it('still logs a routine read that fails or is slow', () => {
    process.env.NODE_ENV = 'production'
    process.env.LOG_LEVEL = 'info'
    const failed = createWideEvent('r', 'GET', '/api/v1/company')
    failed.status_code = 500
    expect(emit(failed, 'error')).not.toBeNull()

    const slow = createWideEvent('r', 'GET', '/api/v1/company')
    slow.status_code = 200
    slow.duration_ms = 2500
    expect(emit(slow, 'info')).not.toBeNull()
  })

  it('logs only changes, errors and slow requests in development by default', () => {
    process.env.NODE_ENV = 'development'
    delete process.env.LOG_LEVEL
    const read = createWideEvent('r', 'GET', '/')
    read.status_code = 200
    expect(emit(read, 'info')).toBeNull()

    process.env.LOG_LEVEL = 'debug'
    expect(emit(read, 'info')).not.toBeNull()
  })

  it('suppresses debug-importance events when LOG_LEVEL is info', () => {
    process.env.NODE_ENV = 'production'
    process.env.LOG_LEVEL = 'info'
    const e = createWideEvent('r', 'GET', '/')
    e._importance = 'debug'
    e.status_code = 200
    const out = emit(e, 'info')
    expect(out).toBeNull()
  })

  it('removes stack traces for client errors in production', () => {
    process.env.NODE_ENV = 'production'
    process.env.LOG_LEVEL = 'warn'
    const e = createWideEvent('r', 'GET', '/')
    e.status_code = 400
    e.error = { type: 'Error', code: 'bad', message: 'bad', stack: 'trace' }
    const out = emit(e, 'warn')
    expect(out.error.stack).toBeUndefined()
  })

  it('keeps stack traces for server errors in production', () => {
    process.env.NODE_ENV = 'production'
    process.env.LOG_LEVEL = 'error'
    const e = createWideEvent('r', 'GET', '/')
    e.status_code = 500
    e.outcome = 'error'
    e.error = { type: 'Error', code: 'boom', message: 'boom', stack: 'trace' }
    const out = emit(e, 'error')
    expect(out.error.stack).toBe('trace')
  })
})

// Capture the raw string written to console (not parsed) to inspect colouring
function emitRaw(event: WideEvent, level: Parameters<typeof logWideEvent>[1]) {
  const spy = vi.spyOn(console, level ?? 'info').mockImplementation(() => {})
  logWideEvent(event, level)
  return spy.mock.calls.length > 0 ? (spy.mock.calls[0][0] as string) : null
}

describe('log colouring', () => {
  it('wraps the line in ANSI colour when LOG_COLOR=always', () => {
    process.env.NODE_ENV = 'development'
    process.env.LOG_COLOR = 'always'
    const e = createWideEvent('r', 'GET', '/')
    e.status_code = 500
    e.outcome = 'error'
    const raw = emitRaw(e, 'error')
    expect(raw).not.toBeNull()
    expect(raw!.startsWith('\x1B[31m')).toBe(true) // red for error
    expect(raw!.endsWith('\x1B[0m')).toBe(true)
    // payload between the codes is still valid JSON
    const json = raw!.slice(5, -4)
    expect(() => JSON.parse(json)).not.toThrow()
  })

  it('emits plain JSON when LOG_COLOR=never', () => {
    process.env.NODE_ENV = 'development'
    process.env.LOG_COLOR = 'never'
    const e = createWideEvent('r', 'GET', '/')
    e.status_code = 500
    e.outcome = 'error'
    const raw = emitRaw(e, 'error')
    expect(raw).not.toBeNull()
    expect(raw!.includes('\x1B[')).toBe(false)
    expect(() => JSON.parse(raw!)).not.toThrow()
  })
})
