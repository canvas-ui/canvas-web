import test from 'node:test'
import assert from 'node:assert/strict'
import { signInProviders, signUpProviders, isSocialProvider } from '../src/lib/social-login.ts'
import { legalUrls, operatorSummary } from '../src/lib/legal-pages.ts'
import { changedSections, isEmailDomain, isWebOrigin, methodState, methodSummary, normalizeDomain, problemOfServerError, redirectUriProblem, setupProblems, socialConfigured } from '../src/lib/auth-methods.ts'

const social = (extra = {}) => ({ enabled: false, defaultUserType: 'user', defaultStatus: 'active', clientId: '', clientSecretSet: false, allowedDomains: [], autoCreateUsers: true, linkExistingUsers: true, ...extra })
const config = (strategies = {}, extra = {}) => ({
  allowUserRegistrations: true,
  webOrigins: [],
  operator: { name: '', email: '' },
  strategies: {
    local: { enabled: true, requireEmailVerification: false, passwordPolicy: { minLength: 8, maxLength: 128, requireUppercase: false, requireLowercase: false, requireNumbers: true, requireSpecialChars: false } },
    imap: { enabled: false, defaultUserType: 'user', defaultStatus: 'active', domains: {} },
    ldap: { enabled: false, defaultUserType: 'user', defaultStatus: 'active', servers: {} },
    google: social(),
    facebook: social(),
    ...strategies,
  },
  ...extra,
})

test('the sign-in page offers a button per provider the server reports as enabled', () => {
  const strategies = { google: { enabled: true, signUp: false }, facebook: { enabled: true, signUp: true }, github: { enabled: true } }
  assert.deepEqual(signInProviders(strategies), ['google', 'facebook'])
  assert.deepEqual(signUpProviders(strategies), ['facebook'])
  assert.deepEqual(signInProviders({ google: { enabled: false, signUp: true } }), [])
  assert.deepEqual(signInProviders(undefined), [])
  assert.equal(isSocialProvider('facebook'), true)
  for (const value of ['constructor', 'github', '', null, undefined]) assert.equal(isSocialProvider(value), false)
})

test('a provider is active only when it is on and has both credentials', () => {
  assert.equal(methodState(config(), 'google'), 'off')
  assert.equal(methodState(config({ google: social({ enabled: true, clientId: 'id' }) }), 'google'), 'setup')
  assert.equal(methodState(config({ google: social({ enabled: true, clientId: 'id', clientSecretSet: true }) }), 'google'), 'active')
  // The secret as edited counts, not the one stored: typed, kept or cleared.
  assert.equal(socialConfigured(social({ clientId: 'id', clientSecret: 'typed' })), true)
  assert.equal(socialConfigured(social({ clientId: 'id', clientSecretSet: true, clientSecret: null })), false)
  assert.equal(socialConfigured(social({ clientId: ' ', clientSecretSet: true })), false)
  assert.equal(methodState(config(), 'local'), 'active')
  assert.equal(methodState(config({ ldap: { enabled: true, servers: {} } }), 'ldap'), 'setup')
  assert.equal(methodState(config({ imap: { enabled: true, domains: { 'a.test': {} } } }), 'imap'), 'active')
})

test('each method is summed up in one line', () => {
  assert.equal(methodSummary(config(), 'local'), 'Anyone can sign up · passwords of 8+ characters')
  assert.equal(methodSummary(config({}, { allowUserRegistrations: false }), 'local'), 'Sign-up closed · passwords of 8+ characters')
  assert.equal(methodSummary(config(), 'facebook'), 'Not set up')
  assert.equal(methodSummary(config({ facebook: social({ enabled: true, clientId: 'id' }) }), 'facebook'), 'Any Facebook account · creates accounts on first sign-in')
  assert.equal(methodSummary(config({ google: social({ clientId: 'id', allowedDomains: ['corp.test'], autoCreateUsers: false }) }), 'google'), 'corp.test · existing accounts only')
  assert.equal(methodSummary(config({ ldap: { enabled: true, servers: { primary: {}, backup: {} } } }), 'ldap'), '2 servers: primary, backup')
  assert.equal(methodSummary(config(), 'imap'), 'No mail domains yet')
})

test('what the server would refuse is found before saving, per section', () => {
  assert.deepEqual(setupProblems(config()), [])
  const problems = setupProblems(config({ facebook: social({ enabled: true }), ldap: { enabled: true, servers: {} } }))
  assert.deepEqual(problems.map((p) => p.section), ['facebook', 'ldap'])
  assert.match(problems[0].message, /App ID and app secret/)
})

test('a domain or origin the server would refuse is found before saving', () => {
  assert.equal(normalizeDomain(' @Example.ORG '), 'example.org')
  for (const domain of ['example.org', 'mail.corp.example.co.uk']) assert.equal(isEmailDomain(domain), true)
  for (const domain of ['not', 'a b.com', 'example', '-x.com', 'x@example.com', '']) assert.equal(isEmailDomain(domain), false)
  for (const origin of ['http://localhost:5173', 'https://app.example.com']) assert.equal(isWebOrigin(origin), true)
  for (const origin of ['app.example.com', 'https://app.example.com/', 'https://app.example.com/path', 'ftp://example.com', '']) assert.equal(isWebOrigin(origin), false)
  const problems = setupProblems(config({ google: social({ allowedDomains: ['example.org', 'nope'] }) }, { webOrigins: ['https://app.example.com/x'] }))
  assert.deepEqual(problems.map((p) => p.section), ['google', 'advanced'])
  assert.match(problems[0].message, /"nope" is not an e-mail domain/)
})

test('the operator named on the privacy policy and terms pages', () => {
  assert.deepEqual(legalUrls('https://canvas.example.com/admin/auth'), {
    privacy: 'https://canvas.example.com/privacy',
    terms: 'https://canvas.example.com/terms',
    dataDeletion: 'https://canvas.example.com/privacy#deleting-your-data',
  })
  assert.equal(operatorSummary({ name: '', email: ' ' }), 'Operator not named yet')
  assert.equal(operatorSummary({ name: 'Example s.r.o.', email: '' }), 'Example s.r.o. · no contact e-mail yet')
  assert.equal(operatorSummary({ name: 'Example s.r.o.', email: 'privacy@example.com' }), 'Example s.r.o. · privacy@example.com')
  assert.deepEqual(setupProblems(config({}, { operator: { name: 'Example s.r.o.', email: 'privacy@example.com' } })), [])
  assert.deepEqual(setupProblems(config({}, { operator: { name: '', email: 'nobody' } })), [{ section: 'legal', message: '"nobody" is not an e-mail address.' }])
  assert.deepEqual(changedSections(config(), config({}, { operator: { name: 'Example s.r.o.', email: '' } })), ['legal'])
  assert.deepEqual(problemOfServerError('operator: "nobody" is not an e-mail address'), { section: 'legal', message: '"nobody" is not an e-mail address' })
})

test('server validation messages land on the section they are about', () => {
  assert.deepEqual(problemOfServerError('google: client id and client secret are required before enabling Google sign-in'),
    { section: 'google', message: 'Client id and client secret are required before enabling Google sign-in' })
  assert.deepEqual(problemOfServerError('ldap.primary: url must start with ldap:// or ldaps://'), { section: 'ldap', message: 'primary: url must start with ldap:// or ldaps://' })
  assert.deepEqual(problemOfServerError('imap: "x" is not a valid e-mail domain'), { section: 'imap', message: '"x" is not a valid e-mail domain' })
  assert.equal(problemOfServerError('webOrigins: "x" is not an origin (scheme://host[:port], no path)').section, 'advanced')
  assert.equal(problemOfServerError('local.passwordPolicy.minLength cannot exceed maxLength').section, 'local')
  assert.deepEqual(problemOfServerError('Failed to save auth configuration: EACCES'), { section: null, message: 'Failed to save auth configuration: EACCES' })
})

test('only the sections that were edited count as changed', () => {
  const saved = config()
  assert.deepEqual(changedSections(saved, config()), [])
  assert.deepEqual(changedSections(saved, config({ facebook: social({ enabled: true }) }, { allowUserRegistrations: false, webOrigins: ['http://localhost:5173'] })), ['local', 'facebook', 'advanced'])
})

test('a redirect URI the providers refuse is called out', () => {
  assert.equal(redirectUriProblem('https://canvas.example.com/rest/v2/oauth/google/callback'), null)
  assert.equal(redirectUriProblem('http://localhost:8001/rest/v2/oauth/google/callback'), null)
  assert.equal(redirectUriProblem('http://127.0.0.1:8001/rest/v2/oauth/facebook/callback'), null)
  assert.match(redirectUriProblem('http://canvas.lan/rest/v2/oauth/google/callback'), /plain http for localhost only/)
  assert.match(redirectUriProblem('https://192.168.1.20/rest/v2/oauth/google/callback'), /IP address/)
  assert.match(redirectUriProblem('nonsense'), /not a valid URL/)
})
