// Mock HealthWeb API for local frontend development. Implements docs/02-contracts.md on one port.
// Dev only: in-memory state, scripted chat. Run: npm run mock (port 8081 by default).
import { createServer } from 'node:http';
import { createHmac, pbkdf2Sync, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runChatTurn } from './chat.mjs';
import { WebSocketServer } from 'ws';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = JSON.parse(readFileSync(join(here, 'fixtures.json'), 'utf8'));

const PORT = Number(process.env.MOCK_PORT ?? 8081);
const JWT_KEY = process.env.JWT_SIGNING_KEY ?? 'mock-only-signing-key-do-not-use-in-prod-0123456789';
// Server-side flags, like the Member API's FEATURE_FLAGS_ENABLED with FEATURE_FLAGS_SOURCE=static.
const FEATURE_FLAGS = new Set((process.env.FEATURE_FLAGS_ENABLED ?? 'claims-feature').split(',').map((f) => f.trim()).filter(Boolean));
const LENIENT_AUTH = (process.env.DEMO_LENIENT_AUTH ?? 'true') !== 'false';
const ISSUER = 'healthweb-demo';
const AUDIENCE = 'healthweb-demo';
const TOKEN_TTL_SECONDS = 28800;
const PROVIDER_TYPES = ['medical', 'dentist', 'vision', 'pharmacy'];
const PROGRAM_CATEGORIES = ['Fitness', 'Nutrition', 'Mental Health', 'Preventive Care', 'Tobacco Cessation', 'Sleep'];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const plans = new Map(fixtures.plans.map((p) => [p.planId, p]));
const zipCodes = new Map(fixtures.zipCodes.map((z) => [z.zip, z]));
const programs = fixtures.programs;
const providers = fixtures.providers;

const members = fixtures.members.map((m) => ({ ...m }));
const enrollments = fixtures.enrollments.map((e) => ({ ...e }));
const chatSessions = new Map();
// Appointments live in memory, like enrollments. The demo member starts with one upcoming visit.
const appointments = [];
let nextAppointmentId = 1;
{
  const start = new Date();
  start.setUTCDate(start.getUTCDate() + 7);
  start.setUTCHours(15, 0, 0, 0);
  const dentist = providers.find((p) => p.type === 'dentist');
  if (dentist) appointments.push(newAppointment(1, dentist.providerId, start.toISOString().replace(/\.\d{3}Z$/, 'Z'), 'Cleaning and checkup'));
}
// Claims live in memory too. The demo member starts with one claim in each status, like db/seed.
const claims = [];
let nextClaimId = 1;
{
  const daysAgo = (days) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - days);
    return d.toISOString().slice(0, 10);
  };
  const first = (type) => providers.find((p) => p.type === type)?.providerId ?? null;
  const seed = [
    ['medical', 60, first('medical'), null, 'Annual physical', 245.0, 180.0, 0.0, 'paid', null],
    ['dental', 45, first('dentist'), null, 'Cleaning and X-rays', 320.0, 260.0, 52.0, 'approved', null],
    ['vision', 30, null, 'ClearSight Optical', 'Eyeglass frames', 410.0, null, null, 'denied', 'Out-of-network frames are not covered by your plan.'],
    ['pharmacy', 14, first('pharmacy'), null, 'Prescription refill', 85.5, null, null, 'in_review', 'We are reviewing this claim with the pharmacy.'],
    ['medical', 3, null, 'Lakeside Urgent Care', 'Urgent care visit for a sprained ankle', 195.0, null, null, 'submitted', null],
  ];
  for (const [claimType, days, providerId, providerName, description, billedAmount, allowedAmount, memberOwes, status, statusReason] of seed) {
    claims.push(newClaim(1, { claimType, serviceDate: daysAgo(days), providerId, providerName, description, billedAmount }, { allowedAmount, memberOwes, status, statusReason }));
  }
}
let nextEnrollmentId = enrollments.length + 1;
let nextMemberId = Math.max(...members.map((m) => m.memberId)) + 1;
let nextMemberSeq = Math.max(...members.map((m) => Number(m.memberNumber.slice(2)))) + 1;

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const badRequest = (message) => new ApiError(400, 'validation_failed', message);
const unauthorized = (message = 'Authentication required') => new ApiError(401, 'unauthorized', message);
const notFound = (message) => new ApiError(404, 'not_found', message);
const conflict = (message) => new ApiError(409, 'conflict', message);

function traceId() {
  return randomBytes(8).readBigUInt64BE().toString();
}

function sendJson(res, status, body) {
  const payload = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function sendError(res, err) {
  if (err instanceof ApiError) {
    sendJson(res, err.status, { error: { code: err.code, message: err.message, traceId: traceId() } });
    return;
  }
  console.error('mock internal error', err);
  sendJson(res, 500, { error: { code: 'internal', message: 'Unexpected error', traceId: traceId() } });
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (raw.trim() === '') throw badRequest('Request body is required');
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    throw badRequest('Request body must be valid JSON');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw badRequest('Request body must be a JSON object');
  }
  return body;
}

// ---- JWT (HS256) ------------------------------------------------------------

function hmac(data) {
  return createHmac('sha256', JWT_KEY).update(data).digest();
}

function signToken(claims) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signature = hmac(`${header}.${body}`).toString('base64url');
  return `${header}.${body}.${signature}`;
}

function verifyToken(token) {
  const parts = token.split('.');
  if (parts.length !== 3) throw unauthorized('Invalid token');
  const given = Buffer.from(parts[2], 'base64url');
  const expected = hmac(`${parts[0]}.${parts[1]}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw unauthorized('Invalid token');
  const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  const now = Math.floor(Date.now() / 1000);
  if (claims.iss !== ISSUER || claims.aud !== AUDIENCE) throw unauthorized('Invalid token');
  if (typeof claims.exp !== 'number' || claims.exp <= now) throw unauthorized('Token expired');
  return claims;
}

function requireMember(req) {
  const header = req.headers.authorization ?? '';
  if (!header.startsWith('Bearer ')) throw unauthorized();
  const claims = verifyToken(header.slice('Bearer '.length).trim());
  const member = members.find((m) => m.memberId === Number(claims.sub));
  if (!member) throw unauthorized('Invalid token');
  return member;
}

// ---- Passwords (PBKDF2, contract format) -----------------------------------

function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = pbkdf2Sync(password, salt, 100000, 32, 'sha256');
  return `pbkdf2$sha256$100000$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyPassword(password, stored) {
  const [scheme, digest, iterations, saltB64, hashB64] = stored.split('$');
  if (scheme !== 'pbkdf2' || digest !== 'sha256') return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = pbkdf2Sync(password, Buffer.from(saltB64, 'base64'), Number(iterations), expected.length, 'sha256');
  return timingSafeEqual(actual, expected);
}

// ---- Auth -------------------------------------------------------------------

function requireString(body, field, label = field) {
  const value = body[field];
  if (typeof value !== 'string' || value.trim() === '') throw badRequest(`${label} is required`);
  return value.trim();
}

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function register(body) {
  const email = requireString(body, 'email', 'Email').toLowerCase();
  if (!EMAIL_PATTERN.test(email)) throw badRequest('Email is not valid');
  if (typeof body.password !== 'string' || body.password.length < 8) {
    throw badRequest('Password must be at least 8 characters');
  }
  const firstName = requireString(body, 'firstName', 'First name');
  const lastName = requireString(body, 'lastName', 'Last name');
  const dob = requireString(body, 'dob', 'Date of birth');
  if (!isValidDate(dob) || dob >= new Date().toISOString().slice(0, 10)) {
    throw badRequest('Date of birth must be a past date (YYYY-MM-DD)');
  }
  const zip = requireString(body, 'zip', 'ZIP code');
  if (!/^\d{5}$/.test(zip)) throw badRequest('ZIP code must be 5 digits');
  const planId = body.planId ?? 1;
  if (!Number.isInteger(planId) || !plans.has(planId)) throw badRequest('planId is not a known plan');
  if (members.some((m) => m.email === email)) throw conflict('An account with this email already exists');

  const now = new Date();
  const effectiveDate = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
  const member = {
    memberId: nextMemberId++,
    memberNumber: `HW${String(nextMemberSeq++).padStart(9, '0')}`,
    planId,
    firstName,
    lastName,
    dob,
    zip,
    effectiveDate,
    email,
    passwordHash: hashPassword(body.password),
  };
  members.push(member);
  return { status: 201, body: { memberId: member.memberId, memberNumber: member.memberNumber, email } };
}

function login(body) {
  const email = requireString(body, 'email', 'Email').toLowerCase();
  if (typeof body.password !== 'string' || body.password === '') throw badRequest('Password is required');
  const member = members.find((m) => m.email === email);
  if (!member) throw unauthorized('Invalid email or password');
  if (!LENIENT_AUTH && !verifyPassword(body.password, member.passwordHash)) {
    throw unauthorized('Invalid email or password');
  }
  const iat = Math.floor(Date.now() / 1000);
  const accessToken = signToken({
    sub: String(member.memberId),
    email: member.email,
    name: `${member.firstName} ${member.lastName}`,
    iat,
    exp: iat + TOKEN_TTL_SECONDS,
    iss: ISSUER,
    aud: AUDIENCE,
  });
  return {
    status: 200,
    body: {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: TOKEN_TTL_SECONDS,
      member: { memberId: member.memberId, firstName: member.firstName, lastName: member.lastName },
    },
  };
}

// ---- Member -----------------------------------------------------------------

function toMember(member) {
  const plan = plans.get(member.planId);
  return {
    memberId: member.memberId,
    memberNumber: member.memberNumber,
    firstName: member.firstName,
    lastName: member.lastName,
    email: member.email,
    dob: member.dob,
    zip: member.zip,
    phone: member.phone ?? null,
    plan: { planId: plan.planId, name: plan.name, type: plan.type },
  };
}

function updateProfile(member, body) {
  const firstName = requireString(body, 'firstName', 'First name');
  const lastName = requireString(body, 'lastName', 'Last name');
  const email = requireString(body, 'email', 'Email').toLowerCase();
  if (!EMAIL_PATTERN.test(email)) throw badRequest('Email is not valid.');
  const zip = requireString(body, 'zip', 'ZIP code');
  if (!/^\d{5}$/.test(zip)) throw badRequest('ZIP code must be 5 digits.');
  const phone = typeof body.phone === 'string' && body.phone.trim() ? body.phone.trim() : null;
  if (phone && !/^\+?[0-9 ().-]{7,20}$/.test(phone)) throw badRequest('Phone must be 7 to 15 digits, such as 763-555-0142.');
  if (members.some((m) => m.email === email && m.memberId !== member.memberId)) {
    throw conflict('That email is already used by another account.');
  }
  Object.assign(member, { firstName, lastName, email, zip, phone });
  return toMember(member);
}

function changePassword(member, body) {
  if (typeof body.currentPassword !== 'string' || !body.currentPassword) throw badRequest('Current password is required.');
  if (typeof body.newPassword !== 'string' || body.newPassword.length < 8) throw badRequest('New password must be at least 8 characters.');
  if (body.newPassword === body.currentPassword) throw badRequest('New password must be different from the current password.');
  if (!LENIENT_AUTH && !verifyPassword(body.currentPassword, member.passwordHash)) {
    throw new ApiError(403, 'forbidden', 'Current password is incorrect.');
  }
  member.passwordHash = hashPassword(body.newPassword);
}

function newAppointment(memberId, providerId, startsAt, reason) {
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  return { appointmentId: nextAppointmentId++, memberId, providerId, startsAt, reason, createdAt: now, updatedAt: now };
}

function toAppointment(a) {
  const p = providers.find((item) => item.providerId === a.providerId);
  return {
    appointmentId: a.appointmentId,
    startsAt: a.startsAt,
    durationMinutes: 30,
    reason: a.reason,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
    provider: {
      providerId: p.providerId, type: p.type, name: p.name, practiceName: p.practiceName, specialty: p.specialty,
      address: p.address, city: p.city, state: p.state, zip: p.zip, phone: p.phone,
    },
  };
}

// Same rules as Member.Api AppointmentEndpoints.ParseStartsAt.
function parseStartsAt(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,7})?)?(Z|[+-]\d{2}:\d{2})$/.test(value)) {
    throw badRequest('startsAt must be an ISO-8601 timestamp with a time zone, such as 2026-03-02T15:30:00Z.');
  }
  const when = new Date(value);
  if (when.getUTCSeconds() || when.getUTCMilliseconds() || when.getUTCMinutes() % 15) throw badRequest('startsAt must be on a 15-minute boundary.');
  if (when.getTime() <= Date.now()) throw badRequest('startsAt must be in the future.');
  if (when.getTime() > Date.now() + 365 * 86_400_000) throw badRequest('Appointments can be booked up to one year ahead.');
  return when.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function parseReason(value) {
  const reason = typeof value === 'string' ? value.trim() : '';
  if (reason.length > 500) throw badRequest('reason must be 500 characters or fewer.');
  return reason || null;
}

function assertSlotFree(memberId, providerId, startsAt, ignoreId) {
  const others = appointments.filter((a) => a.appointmentId !== ignoreId && a.startsAt === startsAt);
  if (others.some((a) => a.memberId === memberId)) throw conflict('You already have an appointment at that time.');
  if (others.some((a) => a.providerId === providerId)) throw conflict('That time is no longer available with this provider. Pick another time.');
}

async function handleAppointments(req, res, member, method, rest) {
  const own = appointments.filter((a) => a.memberId === member.memberId);
  if (rest.length === 0 && method === 'GET') {
    return sendJson(res, 200, own.sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map(toAppointment));
  }
  if (rest.length === 0 && method === 'POST') {
    const body = await readJsonBody(req);
    if (!Number.isInteger(body.providerId) || body.providerId <= 0) throw badRequest('providerId must be a positive whole number.');
    const startsAt = parseStartsAt(body.startsAt);
    const reason = parseReason(body.reason);
    const provider = providers.find((p) => p.providerId === body.providerId);
    if (!provider) throw notFound(`Provider ${body.providerId} was not found.`);
    if (provider.type === 'pharmacy') throw badRequest('Pharmacies do not take appointments.');
    assertSlotFree(member.memberId, provider.providerId, startsAt);
    const created = newAppointment(member.memberId, provider.providerId, startsAt, reason);
    appointments.push(created);
    return sendJson(res, 201, toAppointment(created));
  }
  const found = rest.length === 1 ? own.find((a) => a.appointmentId === Number(rest[0])) : undefined;
  if (!found) throw notFound('Appointment was not found.');
  if (method === 'GET') return sendJson(res, 200, toAppointment(found));
  if (method === 'PUT') {
    if (new Date(found.startsAt).getTime() <= Date.now()) throw conflict('Past appointments cannot be changed.');
    const body = await readJsonBody(req);
    const startsAt = parseStartsAt(body.startsAt);
    assertSlotFree(member.memberId, found.providerId, startsAt, found.appointmentId);
    Object.assign(found, { startsAt, reason: parseReason(body.reason), updatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z') });
    return sendJson(res, 200, toAppointment(found));
  }
  if (method === 'DELETE') {
    appointments.splice(appointments.indexOf(found), 1);
    res.writeHead(204);
    return res.end();
  }
  throw notFound('Route not found');
}

const CLAIM_TYPES = ['medical', 'dental', 'vision', 'pharmacy'];
const CLAIM_PROVIDER_TYPE = { medical: 'medical', dental: 'dentist', vision: 'vision', pharmacy: 'pharmacy' };
function nowIso() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function newClaim(memberId, input, outcome = {}) {
  const claimId = nextClaimId++;
  return {
    claimId,
    claimNumber: `CLM-${String(claimId).padStart(7, '0')}`,
    memberId,
    allowedAmount: null,
    memberOwes: null,
    status: 'submitted',
    statusReason: null,
    submittedAt: nowIso(),
    updatedAt: nowIso(),
    ...input,
    ...outcome,
  };
}

function toClaim(c) {
  const p = c.providerId ? providers.find((item) => item.providerId === c.providerId) : null;
  return {
    claimId: c.claimId,
    claimNumber: c.claimNumber,
    claimType: c.claimType,
    serviceDate: c.serviceDate,
    description: c.description,
    billedAmount: c.billedAmount,
    allowedAmount: c.allowedAmount,
    memberOwes: c.memberOwes,
    status: c.status,
    statusReason: c.statusReason,
    submittedAt: c.submittedAt,
    updatedAt: c.updatedAt,
    provider: p
      ? { providerId: p.providerId, type: p.type, name: p.name, practiceName: p.practiceName, city: p.city, state: p.state, inNetwork: true }
      : { providerId: null, type: null, name: c.providerName, practiceName: null, city: null, state: null, inNetwork: false },
  };
}

// Same rules as Member.Api ClaimEndpoints.
function parseClaim(body) {
  const claimType = typeof body.claimType === 'string' ? body.claimType.trim().toLowerCase() : '';
  if (!CLAIM_TYPES.includes(claimType)) throw badRequest(`claimType must be one of: ${CLAIM_TYPES.join(', ')}.`);
  if (typeof body.serviceDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.serviceDate) || Number.isNaN(Date.parse(body.serviceDate))) {
    throw badRequest('serviceDate must be a date in yyyy-MM-dd format.');
  }
  const today = new Date().toISOString().slice(0, 10);
  const earliest = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10);
  if (body.serviceDate > today) throw badRequest('serviceDate cannot be in the future.');
  if (body.serviceDate < earliest) throw badRequest('Claims must be filed within 365 days of the service date.');
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  if (!description) throw badRequest('description is required.');
  if (description.length > 500) throw badRequest('description must be 500 characters or fewer.');
  const amount = body.billedAmount;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) throw badRequest('billedAmount must be greater than 0.');
  if (amount > 100_000) throw badRequest('billedAmount must be 100000 or less.');
  if (Math.round(amount * 100) !== amount * 100) throw badRequest('billedAmount can have at most 2 decimal places.');

  if (body.providerId !== undefined && body.providerId !== null) {
    if (!Number.isInteger(body.providerId) || body.providerId <= 0) throw badRequest('providerId must be a positive whole number.');
    const provider = providers.find((p) => p.providerId === body.providerId);
    if (!provider) throw notFound(`Provider ${body.providerId} was not found.`);
    if (provider.type !== CLAIM_PROVIDER_TYPE[claimType]) throw badRequest(`A ${claimType} claim needs a ${CLAIM_PROVIDER_TYPE[claimType]} provider.`);
    return { claimType, serviceDate: body.serviceDate, providerId: provider.providerId, providerName: null, description, billedAmount: amount };
  }
  const providerName = typeof body.providerName === 'string' ? body.providerName.trim() : '';
  if (!providerName) throw badRequest('providerName is required when providerId is not given.');
  if (providerName.length > 200) throw badRequest('providerName must be 200 characters or fewer.');
  return { claimType, serviceDate: body.serviceDate, providerId: null, providerName, description, billedAmount: amount };
}

async function handleClaims(req, res, member, method, rest) {
  if (!FEATURE_FLAGS.has('claims-feature')) throw notFound('Claims are not available.');
  const own = claims.filter((c) => c.memberId === member.memberId);
  if (rest.length === 0 && method === 'GET') {
    const sorted = own.sort((a, b) => b.serviceDate.localeCompare(a.serviceDate) || b.claimId - a.claimId);
    return sendJson(res, 200, sorted.map(toClaim));
  }
  if (rest.length === 0 && method === 'POST') {
    const created = newClaim(member.memberId, parseClaim(await readJsonBody(req)));
    claims.push(created);
    return sendJson(res, 201, toClaim(created));
  }
  const found = rest.length === 1 && method === 'GET' ? own.find((c) => c.claimId === Number(rest[0])) : undefined;
  if (!found) throw notFound('Claim was not found.');
  return sendJson(res, 200, toClaim(found));
}

function toIdCard(member) {
  const plan = plans.get(member.planId);
  return {
    memberId: member.memberId,
    memberNumber: member.memberNumber,
    memberName: `${member.firstName} ${member.lastName}`,
    groupNumber: plan.groupNumber,
    planName: plan.name,
    planType: plan.type,
    effectiveDate: member.effectiveDate,
    rxBin: plan.rxBin,
    rxPcn: plan.rxPcn,
    rxGroup: plan.rxGroup,
    copays: { ...plan.copays },
    payerId: plan.payerId,
    memberServicesPhone: '1-800-555-0100',
    providerServicesPhone: '1-800-555-0101',
  };
}

// ---- Wellness ---------------------------------------------------------------

function enrollmentsFor(member) {
  return enrollments.filter((e) => e.memberId === member.memberId);
}

function toEnrollment(enrollment) {
  const program = programs.find((p) => p.programId === enrollment.programId);
  return {
    enrollmentId: enrollment.enrollmentId,
    programId: enrollment.programId,
    programName: program.name,
    enrolledAt: enrollment.enrolledAt,
    status: enrollment.status,
  };
}

function findProgram(id) {
  const program = programs.find((p) => p.programId === id);
  if (!program) throw notFound(`Wellness program ${id} was not found`);
  return program;
}

function listPrograms(member, query) {
  const category = query.get('category');
  if (category !== null && category !== '' && !PROGRAM_CATEGORIES.includes(category)) {
    throw badRequest(`category must be one of ${PROGRAM_CATEGORIES.join(', ')}`);
  }
  const enrolledIds = new Set(enrollmentsFor(member).map((e) => e.programId));
  return programs
    .filter((p) => !category || p.category === category)
    .map((p) => ({ ...p, enrolled: enrolledIds.has(p.programId) }));
}

function enroll(member, programId) {
  findProgram(programId);
  if (enrollments.some((e) => e.memberId === member.memberId && e.programId === programId)) {
    throw conflict('You are already enrolled in this program');
  }
  const enrollment = {
    enrollmentId: nextEnrollmentId++,
    memberId: member.memberId,
    programId,
    enrolledAt: new Date().toISOString(),
    status: 'active',
  };
  enrollments.push(enrollment);
  return toEnrollment(enrollment);
}

function unenroll(member, programId) {
  findProgram(programId);
  const index = enrollments.findIndex((e) => e.memberId === member.memberId && e.programId === programId);
  if (index === -1) throw notFound('You are not enrolled in this program');
  enrollments.splice(index, 1);
}

// ---- Providers --------------------------------------------------------------

function parseIntParam(raw, fallback, min, max, name) {
  if (raw === null || raw === '') return fallback;
  if (!/^\d+$/.test(raw)) throw badRequest(`${name} must be an integer`);
  const value = Number(raw);
  if (value < min || value > max) throw badRequest(`${name} must be between ${min} and ${max}`);
  return value;
}

function milesBetween(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(a));
}

function searchProviders(query) {
  const type = query.get('type');
  if (!PROVIDER_TYPES.includes(type)) {
    throw badRequest(`type must be one of ${PROVIDER_TYPES.join(', ')}`);
  }
  const zip = query.get('zip');
  let origin = null;
  if (zip !== null && zip !== '') {
    if (!/^\d{5}$/.test(zip)) throw badRequest('zip must be 5 digits');
    origin = zipCodes.get(zip);
    if (!origin) throw notFound(`ZIP code ${zip} was not found`);
  }
  const radius = parseIntParam(query.get('radius'), 25, 1, 100, 'radius');
  const page = parseIntParam(query.get('page'), 1, 1, Number.MAX_SAFE_INTEGER, 'page');
  const pageSize = parseIntParam(query.get('pageSize'), 20, 1, 50, 'pageSize');
  const specialty = query.get('specialty');
  const name = query.get('name')?.trim().toLowerCase() ?? '';
  const acceptingNew = query.get('acceptingNew');
  if (acceptingNew !== null && acceptingNew !== '' && acceptingNew !== 'true' && acceptingNew !== 'false') {
    throw badRequest('acceptingNew must be true or false');
  }

  let rows = providers
    .filter((p) => p.type === type)
    .filter((p) => !specialty || p.specialty === specialty)
    .filter((p) => !name || p.name.toLowerCase().includes(name))
    .filter((p) => !acceptingNew || p.acceptingNewPatients === (acceptingNew === 'true'))
    .map((p) => ({
      ...p,
      distanceMiles: origin ? Math.round(milesBetween(origin.latitude, origin.longitude, p.latitude, p.longitude) * 10) / 10 : null,
    }));

  if (origin) {
    rows = rows.filter((p) => p.distanceMiles <= radius).sort((a, b) => a.distanceMiles - b.distanceMiles);
  } else {
    rows.sort((a, b) => a.name.localeCompare(b.name));
  }

  return {
    total: rows.length,
    page,
    pageSize,
    items: rows.slice((page - 1) * pageSize, page * pageSize),
  };
}

function providerSpecialties(query) {
  const type = query.get('type');
  if (!PROVIDER_TYPES.includes(type)) {
    throw badRequest(`type must be one of ${PROVIDER_TYPES.join(', ')}`);
  }
  return [...new Set(providers.filter((p) => p.type === type).map((p) => p.specialty))].sort();
}

// Mirrors Provider API: an unknown ZIP has no coordinates, so "nearest" means closest by ZIP number.
function nearestZips(query) {
  const zip = query.get('zip') ?? '';
  if (!/^\d{5}$/.test(zip)) throw badRequest('zip must be a 5-digit ZIP code.');
  const limit = Math.min(Number(query.get('limit') ?? '3') || 3, 10);
  return [...zipCodes.values()]
    .filter((z) => z.zip !== zip)
    .sort((a, b) => Math.abs(Number(a.zip) - Number(zip)) - Math.abs(Number(b.zip) - Number(zip)) || a.zip.localeCompare(b.zip))
    .slice(0, limit)
    .map(({ zip: code, city, state }) => ({ zip: code, city, state }));
}

function findProvider(rawId) {
  const id = Number(rawId);
  const provider = providers.find((p) => p.providerId === id);
  if (!provider) throw notFound(`Provider ${rawId} was not found`);
  return provider;
}

// ---- Chat -------------------------------------------------------------------

function ownSession(member, sessionId) {
  const session = chatSessions.get(sessionId);
  if (!session || session.memberId !== member.memberId) throw notFound('Chat session not found');
  return session;
}

const chatTools = {
  getMemberProfile: (member) => toMember(member),
  getIdCard: (member) => toIdCard(member),
  searchProviders: (params) => {
    const query = new URLSearchParams(params);
    return searchProviders(query);
  },
  listPrograms: (member, category) => {
    const query = new URLSearchParams(category ? { category } : {});
    return listPrograms(member, query);
  },
  enroll: (member, programId) => enroll(member, programId),
};

async function handleChat(req, res, member) {
  const body = await readJsonBody(req);
  const message = requireString(body, 'message', 'Message');
  if (message.length > 4000) throw badRequest('Message must be 4000 characters or fewer');
  let sessionId = body.sessionId;
  let session;
  if (sessionId === undefined || sessionId === null || sessionId === '') {
    sessionId = randomUUID();
    session = { memberId: member.memberId, messages: [], pendingProgramId: null };
    chatSessions.set(sessionId, session);
  } else {
    if (typeof sessionId !== 'string') throw badRequest('sessionId must be a string');
    session = ownSession(member, sessionId);
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  await runChatTurn({ req, res, sessionId, session, member, message, tools: chatTools });
}

// ---- Routing ----------------------------------------------------------------

async function route(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const { pathname, searchParams: query } = url;
  const method = req.method;
  const seg = pathname.split('/').filter(Boolean);

  if (method === 'GET' && pathname === '/healthz') return sendJson(res, 200, { status: 'ok' });
  if (method === 'GET' && pathname === '/readyz') return sendJson(res, 200, { status: 'ready' });

  if (seg[0] !== 'api' || seg[1] !== 'v1') return sendError(res, notFound('Route not found'));
  const path = seg.slice(2);

  if (method === 'POST' && path.join('/') === 'auth/register') {
    const { status, body } = register(await readJsonBody(req));
    return sendJson(res, status, body);
  }
  if (method === 'POST' && path.join('/') === 'auth/login') {
    const { status, body } = login(await readJsonBody(req));
    return sendJson(res, status, body);
  }

  if (path[0] === 'providers') {
    if (method === 'GET' && path.length === 1) return sendJson(res, 200, searchProviders(query));
    if (method === 'GET' && path[1] === 'nearest-zips' && path.length === 2) {
      return sendJson(res, 200, nearestZips(query));
    }
    if (method === 'GET' && path[1] === 'specialties' && path.length === 2) {
      return sendJson(res, 200, providerSpecialties(query));
    }
    if (method === 'GET' && path.length === 2) return sendJson(res, 200, findProvider(path[1]));
    return sendError(res, notFound('Route not found'));
  }

  const member = requireMember(req);

  if (method === 'POST' && path.join('/') === 'auth/password') {
    changePassword(member, await readJsonBody(req));
    res.writeHead(204);
    return res.end();
  }

  if (path[0] === 'members') {
    if (path[1] === 'me' && path[2] === 'appointments') return handleAppointments(req, res, member, method, path.slice(3));
    if (path[1] === 'me' && path[2] === 'claims') return handleClaims(req, res, member, method, path.slice(3));
    if (method === 'GET' && path.join('/') === 'members/me') return sendJson(res, 200, toMember(member));
    if (method === 'PUT' && path.join('/') === 'members/me') return sendJson(res, 200, updateProfile(member, await readJsonBody(req)));
    if (method === 'GET' && path.join('/') === 'members/me/id-card') return sendJson(res, 200, toIdCard(member));
  }

  if (path[0] === 'wellness') {
    if (method === 'GET' && path.join('/') === 'wellness/programs') {
      return sendJson(res, 200, listPrograms(member, query));
    }
    if (method === 'GET' && path.join('/') === 'wellness/enrollments') {
      return sendJson(res, 200, enrollmentsFor(member).map(toEnrollment));
    }
    if (path[1] === 'programs' && path.length === 3 && method === 'GET') {
      return sendJson(res, 200, findProgram(Number(path[2])));
    }
    if (path[1] === 'programs' && path.length === 4 && path[3] === 'enroll') {
      const programId = Number(path[2]);
      if (method === 'POST') return sendJson(res, 201, enroll(member, programId));
      if (method === 'DELETE') {
        unenroll(member, programId);
        return sendJson(res, 204);
      }
    }
  }

  if (path[0] === 'chat') {
    if (method === 'POST' && path.length === 1) return handleChat(req, res, member);
    if (path[1] === 'sessions' && path.length === 3) {
      const session = ownSession(member, path[2]);
      if (method === 'GET') {
        return sendJson(res, 200, { sessionId: path[2], messages: session.messages });
      }
      if (method === 'DELETE') {
        chatSessions.delete(path[2]);
        return sendJson(res, 204);
      }
    }
  }

  return sendError(res, notFound('Route not found'));
}

const server = createServer((req, res) => {
  route(req, res).catch((err) => {
    if (res.headersSent) {
      res.end();
      return;
    }
    sendError(res, err);
  });
});

// Member API WebSocket, like Member.Api/MemberSocket.cs: each request frame is replayed against this
// server's own HTTP routes and answered with {type:"response", id, status, body}.
const MEMBER_SOCKET_PATH = '/api/v1/members/ws';
const memberSocketPaths = /^\/api\/v1\/(members\/me(\/.*)?|wellness\/.*)$/;
const sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

server.on('upgrade', (req, socket, head) => {
  if (new URL(req.url, 'http://localhost').pathname !== MEMBER_SOCKET_PATH) {
    socket.destroy();
    return;
  }
  sockets.handleUpgrade(req, socket, head, (ws) => {
    ws.on('message', async (data) => {
      let frame;
      try {
        frame = JSON.parse(String(data));
      } catch {
        ws.send(JSON.stringify({ type: 'response', id: '', status: 400, body: { error: { code: 'validation_failed', message: 'Frame is not valid JSON.' } } }));
        return;
      }
      const reply = (status, body) => ws.send(JSON.stringify({ type: 'response', id: frame.id, status, body }));
      const path = String(frame.path ?? '');
      if (!memberSocketPaths.test(path.split('?')[0]) || path.includes('..')) {
        reply(404, { error: { code: 'not_found', message: 'Only Member API paths are available over this socket.' } });
        return;
      }
      const headers = { Accept: 'application/json' };
      if (frame.token) headers.Authorization = `Bearer ${frame.token}`;
      if (frame.body !== undefined) headers['Content-Type'] = 'application/json';
      try {
        const response = await fetch(`http://127.0.0.1:${PORT}${path}`, {
          method: frame.method ?? 'GET',
          headers,
          body: frame.body === undefined ? undefined : JSON.stringify(frame.body),
        });
        const text = await response.text();
        reply(response.status, text ? JSON.parse(text) : undefined);
      } catch {
        reply(502, { error: { code: 'upstream_error', message: 'Mock API loopback failed.' } });
      }
    });
  });
});

server.listen(PORT, () => {
  console.log(`HealthWeb mock API listening on http://localhost:${PORT} (lenient auth: ${LENIENT_AUTH})`);
});
